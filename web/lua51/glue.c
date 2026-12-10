/* glue.c - bridge between the stock Lua 5.1.1 VM and web/js/luavm.js.
 *
 * JS values that Lua must hold (bridge objects with an [MT] handler map,
 * and JS functions) are represented by integer handles owned by luavm.js.
 *   object   -> full userdata {int handle} with metatable OBJMT
 *   function -> C closure jsfn_call with one upvalue: userdata {int handle}
 *               carrying HANDLEMT (__gc releases the handle)
 * A weak-valued registry table maps handle -> Lua value, so the same JS
 * object always surfaces as the same userdata (== is identity, as in the
 * 2007 client's memoised instance wrappers).
 *
 * Every JS callout returns a status instead of throwing, so lua_error /
 * lua_yield always run from C and never unwind through a JS frame:
 *   n >= 0  return n values (pushed by JS)
 *   -1      raise the value on top of the stack
 *   -2      yield the current thread (JS already scheduled its wake-up)
 */
#include <emscripten.h>
#include "lua.h"
#include "lauxlib.h"
#include "lualib.h"

EM_JS(int, js_call, (lua_State *L, int h), { return Module.vm.call(L, h); });
EM_JS(int, js_meta, (lua_State *L, int h, int op), { return Module.vm.meta(L, h, op); });
EM_JS(void, js_release, (int h), { Module.vm.release(h); });
EM_JS(int, js_hook, (lua_State *L), { return Module.vm.hook(L); });

static const char OBJMT[] = "rblx.obj";
static const char HANDLEMT[] = "rblx.handle";
static int CACHE_REF = LUA_NOREF;

static int finish(lua_State *L, int r) {
  if (r >= 0) return r;
  if (r == -2) return lua_yield(L, 0);
  /* bridge errors carry the caller position, like luaL_error */
  if (lua_type(L, -1) == LUA_TSTRING) {
    luaL_where(L, 1);
    lua_insert(L, -2);
    lua_concat(L, 2);
  }
  return lua_error(L);
}

static int jsfn_call(lua_State *L) {
  int h = *(int *)lua_touserdata(L, lua_upvalueindex(1));
  return finish(L, js_call(L, h));
}

static int handle_gc(lua_State *L) {
  js_release(*(int *)lua_touserdata(L, 1));
  return 0;
}

/* metamethod op codes shared with luavm.js META_OPS */
/* JS picks the operand that owns the handler, as Lua 5.1 does */
#define MM(name, op) static int mm_##name(lua_State *L) { \
  return finish(L, js_meta(L, 0, op)); }
MM(index, 0) MM(newindex, 1) MM(call, 2) MM(add, 3) MM(sub, 4) MM(mul, 5)
MM(div, 6) MM(mod, 7) MM(pow, 8) MM(unm, 9) MM(concat, 10) MM(eq, 11)
MM(lt, 12) MM(le, 13) MM(tostring, 14) MM(len, 15)

static void setmm(lua_State *L, const char *name, lua_CFunction f) {
  lua_pushcfunction(L, f);
  lua_setfield(L, -2, name);
}

static void hook(lua_State *L, lua_Debug *ar) {
  (void)ar;
  if (js_hook(L)) luaL_error(L, "script exceeded its run-time budget");
}

EMSCRIPTEN_KEEPALIVE lua_State *g_init(void) {
  lua_State *L = luaL_newstate();
  /* the libraries Roblox 0.3.368 registers: base (+coroutine), table,
   * string, math.  No os/io/debug/package. */
  lua_pushcfunction(L, luaopen_base); lua_call(L, 0, 0);
  lua_pushcfunction(L, luaopen_table); lua_call(L, 0, 0);
  lua_pushcfunction(L, luaopen_string); lua_call(L, 0, 0);
  lua_pushcfunction(L, luaopen_math); lua_call(L, 0, 0);
  /* the client replaces these with its own trusted-only versions */
  lua_pushnil(L); lua_setglobal(L, "dofile");
  lua_pushnil(L); lua_setglobal(L, "loadfile");

  luaL_newmetatable(L, HANDLEMT);
  lua_pushcfunction(L, handle_gc); lua_setfield(L, -2, "__gc");
  lua_pop(L, 1);

  luaL_newmetatable(L, OBJMT);
  setmm(L, "__index", mm_index);       setmm(L, "__newindex", mm_newindex);
  setmm(L, "__call", mm_call);         setmm(L, "__add", mm_add);
  setmm(L, "__sub", mm_sub);           setmm(L, "__mul", mm_mul);
  setmm(L, "__div", mm_div);           setmm(L, "__mod", mm_mod);
  setmm(L, "__pow", mm_pow);           setmm(L, "__unm", mm_unm);
  setmm(L, "__concat", mm_concat);     setmm(L, "__eq", mm_eq);
  setmm(L, "__lt", mm_lt);             setmm(L, "__le", mm_le);
  setmm(L, "__tostring", mm_tostring); setmm(L, "__len", mm_len);
  lua_pushcfunction(L, handle_gc); lua_setfield(L, -2, "__gc");
  lua_pop(L, 1);

  lua_newtable(L);
  lua_newtable(L);
  lua_pushliteral(L, "v"); lua_setfield(L, -2, "__mode");
  lua_setmetatable(L, -2);
  CACHE_REF = luaL_ref(L, LUA_REGISTRYINDEX);

  lua_sethook(L, hook, LUA_MASKCOUNT, 100000);
  return L;
}

/* push the Lua value for handle h; kind 0 = object, 1 = function.
 * returns 1 when a new Lua value was created (JS takes a retain). */
EMSCRIPTEN_KEEPALIVE int g_pushhandle(lua_State *L, int h, int kind) {
  lua_rawgeti(L, LUA_REGISTRYINDEX, CACHE_REF);
  lua_rawgeti(L, -1, h);
  if (!lua_isnil(L, -1)) { lua_remove(L, -2); return 0; }
  lua_pop(L, 1);
  int *p = (int *)lua_newuserdata(L, sizeof(int));
  *p = h;
  if (kind == 0) {
    luaL_getmetatable(L, OBJMT);
    lua_setmetatable(L, -2);
  } else {
    luaL_getmetatable(L, HANDLEMT);
    lua_setmetatable(L, -2);
    lua_pushcclosure(L, jsfn_call, 1);
  }
  lua_pushvalue(L, -1);
  lua_rawseti(L, -3, h);
  lua_remove(L, -2);
  return 1;
}

/* handle behind stack slot idx: >0 object, <0 function, 0 = not ours */
EMSCRIPTEN_KEEPALIVE int g_tohandle(lua_State *L, int idx) {
  if (lua_type(L, idx) == LUA_TUSERDATA) {
    if (!lua_getmetatable(L, idx)) return 0;
    luaL_getmetatable(L, OBJMT);
    int ours = lua_rawequal(L, -1, -2);
    lua_pop(L, 2);
    return ours ? *(int *)lua_touserdata(L, idx) : 0;
  }
  if (lua_tocfunction(L, idx) == jsfn_call) {
    lua_getupvalue(L, idx, 1);
    int h = *(int *)lua_touserdata(L, -1);
    lua_pop(L, 1);
    return -h;
  }
  return 0;
}

/* run a chunk/function on thread co with nargs args already pushed */
EMSCRIPTEN_KEEPALIVE int g_resume(lua_State *co, int nargs) { return lua_resume(co, nargs); }

EMSCRIPTEN_KEEPALIVE int g_load(lua_State *L, const char *src, int len, const char *name) {
  return luaL_loadbuffer(L, src, len, name);
}

EMSCRIPTEN_KEEPALIVE void g_pop(lua_State *L, int n) { lua_pop(L, n); }
EMSCRIPTEN_KEEPALIVE void g_newtable(lua_State *L) { lua_newtable(L); }
EMSCRIPTEN_KEEPALIVE int g_ref(lua_State *L) { return luaL_ref(L, LUA_REGISTRYINDEX); }
EMSCRIPTEN_KEEPALIVE void g_unref(lua_State *L, int r) { luaL_unref(L, LUA_REGISTRYINDEX, r); }
EMSCRIPTEN_KEEPALIVE void g_getref(lua_State *L, int r) { lua_rawgeti(L, LUA_REGISTRYINDEX, r); }
EMSCRIPTEN_KEEPALIVE void g_pushglobals(lua_State *L) { lua_pushvalue(L, LUA_GLOBALSINDEX); }
EMSCRIPTEN_KEEPALIVE int g_setfenv(lua_State *L, int idx) { return lua_setfenv(L, idx); }
EMSCRIPTEN_KEEPALIVE int g_threadstatus(lua_State *co) { return lua_status(co); }
