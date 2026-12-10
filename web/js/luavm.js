/* luavm.js - the genuine Lua 5.1.1 VM (web/js/lua51.wasm.js, built by
 * tools/build-lua.sh from web/lua51/) driven for the rbxenv bridge.
 *
 * Roblox 0.3.368 embeds stock Lua 5.1 ("Lua 5.1", "%.14g" in Roblox.exe's
 * string table) with the base/coroutine/table/string/math libraries.  This
 * file only marshals values and schedules threads; every language rule is
 * the real interpreter's.
 *
 * Bridge contract (unchanged from the old JS interpreter):
 *  - a JS object with an [MT] handler map ({__index(args), __newindex(args),
 *    __call, __add, __eq, __tostring, ...}) becomes a Lua userdata;
 *  - a JS function f(args) -> array|value is a Lua function; returning
 *    RBLXlua.suspend(cb) or {t:'wait',d} yields the calling thread;
 *  - Lua functions reach JS as LuaFn ({lua:true}), tables as LuaTable;
 *  - throw new LuaThrow(v) raises v in Lua (strings get "chunk:line:").
 */
(function(){
'use strict';

const MT = Symbol('mt');
class Unsupported extends Error{ constructor(msg){ super(msg); this.unsupported = true; } }
class LuaThrow extends Error{ constructor(v){ super(typeof v==='string'? v : 'runtime error'); this.value = v; } }

/* ---------------------------- boot ---------------------------- */
const LT={NIL:0, BOOLEAN:1, LIGHTUSERDATA:2, NUMBER:3, STRING:4, TABLE:5, FUNCTION:6, USERDATA:7, THREAD:8};
const LUA_YIELD=1;
const BUDGET_MS=5000;    /* browser guard: the 2007 client would simply hang */

const hooks={ call:null, meta:null, release:null, hook:null };
const M={ vm:hooks,
  print:s=>logLine(s),
  printErr:s=>console.error('[lua]',s) };
(typeof RBLXlua51!=="undefined"? RBLXlua51 : window.RBLXlua51)(M).catch(e=>console.error("[luavm] boot",e));
const L0=M._g_init();
const LENP=M._malloc(8);
const enc=new TextEncoder(), dec=new TextDecoder();

function logLine(line){
  if (window.RBLXlua&&window.RBLXlua.logSink) window.RBLXlua.logSink(line);
  else console.log(line);
}

/* --------------------------- strings --------------------------- */
let scratch=0, scratchLen=0;
function cstr(bytes){           /* scratch copy, valid until the next call */
  if (bytes.length+1>scratchLen){
    if (scratch) M._free(scratch);
    scratchLen=Math.max(256,(bytes.length+1)*2);
    scratch=M._malloc(scratchLen);
  }
  M.HEAPU8.set(bytes,scratch); M.HEAPU8[scratch+bytes.length]=0;
  return scratch;
}
/* shortcut: JS strings cross as UTF-8; byte strings >127 from string.char
 * decode lossily on the JS side only (Lua keeps the bytes). */
function pushStr(L,s){ const b=enc.encode(s); M._lua_pushlstring(L,cstr(b),b.length); }
function toStr(L,i){
  const p=M._lua_tolstring(L,i,LENP);
  const n=M.HEAP32[LENP>>2];
  return dec.decode(M.HEAPU8.subarray(p,p+n));
}

/* ---------------------------- handles -------------------------- */
const H=[null];                 /* handle -> {v, n}; n = live Lua values */
const HFREE=[];
const handleOfVal=new Map();
function handleOf(v){
  let h=handleOfVal.get(v);
  if (h) return h;
  h=HFREE.length? HFREE.pop() : H.length;
  H[h]={v, n:0};
  handleOfVal.set(v,h);
  return h;
}
hooks.release=function(h){
  const e=H[h];
  if (!e||--e.n>0) return;
  handleOfVal.delete(e.v);
  H[h]=null; HFREE.push(h);
};
function pushHandle(L,v,kind){
  const h=handleOf(v);
  if (M._g_pushhandle(L,h,kind)) H[h].n++;
}

/* --------------------------- references ------------------------ */
const refGC=(typeof FinalizationRegistry==='function')
  ? new FinalizationRegistry(r=>M._g_unref(L0,r)) : null;
class LuaRef{
  constructor(L,i){           /* anchors the value at stack slot i */
    M._lua_pushvalue(L,i);
    this.ref=M._g_ref(L);
    if (refGC) refGC.register(this,this.ref);
  }
}
class LuaFn extends LuaRef{ get lua(){ return true; } }
class LuaTable extends LuaRef{
  constructor(L,i){
    if (L===undefined){ M._g_newtable(L0); super(L0,-1); M._g_pop(L0,1); }
    else super(L,i);
  }
  get(k){
    M._g_getref(L0,this.ref); push(L0,k); M._lua_rawget(L0,-2);
    const v=read(L0,-1); M._g_pop(L0,2);
    return v;
  }
  set(k,v){
    if (k===undefined||k===null) throw new LuaThrow('table index is nil');
    M._g_getref(L0,this.ref); push(L0,k); push(L0,v); M._lua_rawset(L0,-3);
    M._g_pop(L0,1);
  }
  get length(){ M._g_getref(L0,this.ref); const n=M._lua_objlen(L0,-1); M._g_pop(L0,1); return n; }
}

function push(L,v){
  switch (typeof v){
    case 'undefined': M._lua_pushnil(L); return;
    case 'boolean': M._lua_pushboolean(L,v?1:0); return;
    case 'number': M._lua_pushnumber(L,v); return;
    case 'string': pushStr(L,v); return;
    case 'function': pushHandle(L,v,1); return;
    case 'object':
      if (v===null){ M._lua_pushnil(L); return; }
      if (v instanceof LuaRef){ M._g_getref(L,v.ref); return; }
      if (Array.isArray(v)){     /* JS arrays become fresh Lua arrays */
        M._lua_createtable(L,v.length,0);
        for (let i=0;i<v.length;i++){ push(L,v[i]); M._lua_rawseti(L,-2,i+1); }
        return;
      }
      pushHandle(L,v,0); return;
  }
  M._lua_pushnil(L);
}
function read(L,i){
  switch (M._lua_type(L,i)){
    case LT.NIL: return undefined;
    case LT.BOOLEAN: return !!M._lua_toboolean(L,i);
    case LT.NUMBER: return M._lua_tonumber(L,i);
    case LT.STRING: return toStr(L,i);
    case LT.TABLE: return new LuaTable(L,i);
    case LT.FUNCTION: {
      const h=M._g_tohandle(L,i);
      return h<0? H[-h].v : new LuaFn(L,i);
    }
    case LT.USERDATA: {
      const h=M._g_tohandle(L,i);
      return h>0? H[h].v : new LuaRef(L,i);
    }
    default: return new LuaRef(L,i);
  }
}
function readArgs(L){
  const n=M._lua_gettop(L), a=new Array(n);
  for (let i=0;i<n;i++) a[i]=read(L,i+1);
  return a;
}
function pushResults(L,out){
  if (out===undefined) return 0;
  if (Array.isArray(out)){ for (const v of out) push(L,v); return out.length; }
  push(L,out); return 1;
}
function raise(L,e){
  if (e instanceof LuaThrow) push(L,e.value);
  else if (e&&e.unsupported) pushStr(L,e.message);
  else {
    console.error('[luavm] bridge exception',e);
    pushStr(L,String(e&&e.message||e));
  }
  return -1;
}

/* ---------------------------- yields --------------------------- */
class Suspend{ constructor(fn){ this.fn=fn; } }
function suspend(fn){ return new Suspend(fn); }
let CUR_FIBER=null, RESUME_START=0, PARKED=0;

function yieldRequest(L,out){
  const fiber=CUR_FIBER;
  M._lua_pushthread(L);
  const ref=M._g_ref(L);           /* keeps a coroutine alive while parked */
  PARKED=L;
  let woke=false;
  const wake=vals=>{
    if (woke) return; woke=true;
    SCHED.ready.push({th:L, ref, fiber, vals:vals||[]});
  };
  if (out instanceof Suspend) out.fn(wake);
  else SCHED.sleep(Math.max(0,+out.d||0), wake);
  return -2;
}
function isYield(o){ return o instanceof Suspend||(o&&o.t==='wait'&&!Array.isArray(o)); }

/* ---------------------------- dispatch ------------------------- */
hooks.call=function(L,h){
  const fn=H[h].v;
  let out;
  try { out=fn(readArgs(L)); }
  catch (e){ return raise(L,e); }
  if (isYield(out)) return yieldRequest(L,out);
  return pushResults(L,out);
};

const META_OPS=['__index','__newindex','__call','__add','__sub','__mul','__div',
  '__mod','__pow','__unm','__concat','__eq','__lt','__le','__tostring','__len'];
function bridgeMT(v){ return (v&&typeof v==='object'&&!(v instanceof LuaRef))? v[MT] : null; }
hooks.meta=function(L,_h,op){
  const name=META_OPS[op];
  const args=readArgs(L);
  /* Lua 5.1 takes the first operand's handler, else the second's */
  let mt=bridgeMT(args[0]);
  if ((!mt||!mt[name])&&op>=3&&op<=13) mt=bridgeMT(args[1])||mt;
  const fn=mt&&mt[name];
  if (op===2&&!fn) return raise(L,new LuaThrow('attempt to call a userdata value'));
  if (op===14&&!fn){ pushStr(L,'userdata'); return 1; }
  if (op===11&&!fn){ M._lua_pushboolean(L,0); return 1; }
  if (op===1&&fn===null) return 0;   /* bridge forbids writes: ignore */
  if (typeof fn!=='function'){
    const what=op===0||op===1? 'index' : op===15? 'get length of' : op===10? 'concatenate' : 'perform arithmetic on';
    return raise(L,new LuaThrow('attempt to '+what+' a userdata value'));
  }
  let out;
  try { out=fn(op===2? args : args); }
  catch (e){ return raise(L,e); }
  if (isYield(out)) return raise(L,new LuaThrow('attempt to yield across metamethod/C-call boundary'));
  const r=Array.isArray(out)? out : (out===undefined? [] : [out]);
  if (op===11||op===12||op===13){ M._lua_pushboolean(L,r[0]?1:0); return 1; }
  if (op===1) return 0;
  if (op===0||op===14||op===15||(op>=3&&op<=10)){ push(L,r[0]); return 1; }
  return pushResults(L,r);
};
hooks.hook=function(){ return (Date.now()-RESUME_START>BUDGET_MS)? 1 : 0; };

/* ---------------------------- scheduler ------------------------ */
class Fiber{
  constructor(env,onDone,onUnsupported){
    this.env=env; this.onDone=onDone||null; this.onUnsupported=onUnsupported||null;
    this.th=0; this.tref=0; this.jsfn=null; this.args=null; this._state='ready';
  }
  get state(){ return this._state; }
  set state(s){
    this._state=s;
    if (s==='dead'&&this.tref){ M._g_unref(L0,this.tref); this.tref=0; }
  }
}
class Scheduler{
  constructor(){
    this.time=0; this.lastDt=0; this.interp=null; this.onUnhandled=null;
    this.ready=[]; this.later=[]; this.heap=[]; this.seq=0; this.steps=0;
  }
  /* min-heap of {at, seq, wake} */
  sleep(d,wake){
    const start=this.time;
    const e={at:this.time+d, seq:this.seq++, wake:()=>wake([this.time-start, this.time])};
    const h=this.heap; h.push(e);
    let i=h.length-1;
    while (i>0){
      const p=(i-1)>>1;
      if (cmp(h[p],h[i])<=0) break;
      [h[p],h[i]]=[h[i],h[p]]; i=p;
    }
  }
  _popDue(){
    const h=this.heap;
    if (!h.length||h[0].at>this.time) return null;
    const top=h[0], last=h.pop();
    if (h.length){
      h[0]=last; let i=0;
      for (;;){
        const l=2*i+1, r=l+1; let m=i;
        if (l<h.length&&cmp(h[l],h[m])<0) m=l;
        if (r<h.length&&cmp(h[r],h[m])<0) m=r;
        if (m===i) break;
        [h[m],h[i]]=[h[i],h[m]]; i=m;
      }
    }
    return top;
  }
  /* new thread running Lua function / JS function f(args) */
  launchFiber(f,args,onDone,onUnsupported,ipCtx){
    const env=ipCtx||this.interp;
    const fiber=new Fiber(env,onDone,onUnsupported);
    if (typeof f==='function'){ fiber.jsfn=f; fiber.args=args||[]; }
    else {
      newThread(fiber);
      push(fiber.th,f);
      for (const a of (args||[])) push(fiber.th,a);
      fiber.nargs=(args||[]).length;
    }
    this.ready.push({fiber});
    return fiber;
  }
  /* compile src as a chunk named "=name" with env as its environment */
  launchChunk(src,name,env,onDone,onUnsupported){
    const fiber=new Fiber(env||this.interp,onDone,onUnsupported);
    newThread(fiber);
    loadChunk(fiber.th,src,name);       /* throws LuaThrow on syntax error */
    if (fiber.env&&fiber.env.G){
      M._g_getref(fiber.th,fiber.env.G.ref);
      M._g_setfenv(fiber.th,-2);
    }
    fiber.nargs=0;
    this.ready.push({fiber});
    return fiber;
  }
  tick(dt){
    this.time+=dt; this.lastDt=dt;
    let e;
    while ((e=this._popDue())) e.wake();
    this.steps=0;
    const later=[];
    while (this.ready.length){
      const q=this.ready; this.ready=[];
      for (const item of q){
        if (++this.steps>8000){ later.push(item); continue; }   /* next tick */
        this._run(item);
      }
    }
    this.ready=later.concat(this.later); this.later=[];
  }
  _run(item){
    const fiber=item.fiber;
    if (item.th){                                    /* wake a parked thread */
      if (!fiber||fiber.state==='dead'||M._g_threadstatus(item.th)!==LUA_YIELD){
        M._g_unref(L0,item.ref); return;
      }
      for (const v of item.vals) push(item.th,v);
      this._resume(fiber,item.th,item.vals.length);
      M._g_unref(L0,item.ref);
      return;
    }
    if (fiber.state==='dead') return;
    if (fiber.jsfn){
      fiber.state='dead';
      const prev=CUR_FIBER; CUR_FIBER=fiber;
      try { const r=fiber.jsfn(fiber.args); if (fiber.onDone) fiber.onDone(Array.isArray(r)? r : []); }
      catch (err){ this._report(fiber,err instanceof LuaThrow? String(err.value) : String(err&&err.message||err),err); }
      finally { CUR_FIBER=prev; }
      return;
    }
    fiber.state='running';
    this._resume(fiber,fiber.th,fiber.nargs);
  }
  _resume(fiber,th,nargs){
    const prev=CUR_FIBER; CUR_FIBER=fiber;
    RESUME_START=Date.now();
    let st;
    PARKED=0;
    try { st=M._g_resume(th,nargs); }
    finally { CUR_FIBER=prev; }
    if (st===LUA_YIELD){
      if (th===fiber.th&&fiber.state==='running') fiber.state='wait';
      if (PARKED!==th){          /* bare coroutine.yield: continue next tick */
        M._lua_settop(th,0);
        M._lua_pushthread(th);
        this.later.push({th, ref:M._g_ref(th), fiber, vals:[]});
      }
      return;
    }
    if (st===0){
      if (th===fiber.th){
        const out=readArgs(th);
        M._lua_settop(th,0);
        fiber.state='dead';
        if (fiber.onDone) fiber.onDone(out);
      } else M._lua_settop(th,0);
      return;
    }
    const msg=M._lua_type(th,-1)===LT.STRING? toStr(th,-1) : tostring(read(th,-1));
    M._lua_settop(th,0);
    if (th===fiber.th) fiber.state='dead';
    this._report(fiber,msg,null);
  }
  _report(fiber,msg,err){
    if (fiber&&fiber.onUnsupported&&err&&err.unsupported){ fiber.onUnsupported(err); return; }
    console.error(msg);
    if (this.onUnhandled) this.onUnhandled(msg,fiber,err);
  }
}
function cmp(a,b){ return a.at-b.at||a.seq-b.seq; }
function newThread(fiber){
  fiber.th=M._lua_newthread(L0);
  fiber.tref=M._g_ref(L0);
}
function loadChunk(L,src,name){
  const b=enc.encode(src);
  const sp=M._malloc(b.length+1); M.HEAPU8.set(b,sp);
  const nb=enc.encode('='+(name||'Script'));
  const np=M._malloc(nb.length+1); M.HEAPU8.set(nb,np); M.HEAPU8[np+nb.length]=0;
  const st=M._g_load(L,sp,b.length,np);
  M._free(sp); M._free(np);
  if (st!==0){
    const msg=toStr(L,-1); M._g_pop(L,1);
    throw new LuaThrow(msg);
  }
}

/* ------------------------- environments ------------------------ */
const SCHED=new Scheduler();
/* one environment table per script whose __index is the shared globals;
 * `script` and the bridge globals are set on it by rbxenv */
function makeEnv(extra){
  const G=new LuaTable();
  M._g_getref(L0,G.ref);
  M._g_newtable(L0);
  pushStr(L0,'__index'); M._g_pushglobals(L0); M._lua_rawset(L0,-3);
  M._lua_setmetatable(L0,-2);
  M._g_pop(L0,1);
  const env={G, sched:SCHED};
  SCHED.interp=env;
  if (extra) for (const k of Object.keys(extra)) G.set(k,extra[k]);
  return env;
}
/* the shipped globals every script sees (Roblox.exe ScriptContext init) */
function setGlobal(k,v){ M._g_pushglobals(L0); pushStr(L0,k); push(L0,v); M._lua_rawset(L0,-3); M._g_pop(L0,1); }
setGlobal('wait',function(args){ return {t:'wait', d:Math.max(0,+args[0]||0)}; });
setGlobal('tick',function(){ return [Date.now()/1000]; });

function compile(src){
  if (typeof src!=='string') src=String(src);
  const th=M._lua_newthread(L0);
  try { loadChunk(th,src,'Script'); }
  finally { M._g_pop(L0,1); }
  return {src};
}
function run(prog,onDone,onUnsupported){
  return SCHED.launchChunk(prog.src,'Script',SCHED.interp,onDone,onUnsupported);
}

/* --------------------------- helpers --------------------------- */
function fmtNum(x){       /* the VM's own "%.14g" */
  M._lua_pushnumber(L0,x);
  const s=toStr(L0,-1); M._g_pop(L0,1);
  return s;
}
function typeName(v){
  if (v===undefined||v===null) return 'nil';
  if (typeof v==='boolean'||typeof v==='number'||typeof v==='string') return typeof v;
  if (v instanceof LuaTable) return 'table';
  if (v instanceof LuaFn||typeof v==='function') return 'function';
  return 'userdata';
}
function tostring(v){
  if (v===undefined||v===null) return 'nil';
  if (typeof v==='number') return fmtNum(v);
  if (typeof v==='string') return v;
  if (typeof v==='boolean') return v?'true':'false';
  const mt=bridgeMT(v);
  if (mt&&typeof mt.__tostring==='function'){
    const r=mt.__tostring([v]);
    const s=Array.isArray(r)? r[0] : r;
    if (typeof s==='string') return s;
  }
  return typeName(v);
}
function tonumber(v){
  if (typeof v==='number') return v;
  if (typeof v!=='string') return null;
  const s=v.trim();
  if (/^[-+]?0[xX][0-9a-fA-F]+$/.test(s)) return parseInt(s,16);
  if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s)) return Number(s);
  return null;
}
function truthy(v){ return !(v===undefined||v===null||v===false); }
function mkNative(fn,gen){
  if (gen) throw new Error('luavm: generator natives are gone; return RBLXlua.suspend()');
  return fn;
}

window.RBLXlua={
  MT, LuaTable, LuaFn, LuaRef, Unsupported, LuaThrow,
  compile, parse:compile, run, makeEnv, setGlobal,
  mkNative, suspend, tostring, tonumber, truthy, typeName, fmtNum,
  currentIp:()=>CUR_FIBER? CUR_FIBER.env : null,
  sched:SCHED,
  logSink:null,
  _M:M, _L0:L0,
};
})();
