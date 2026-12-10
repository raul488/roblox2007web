#!/bin/sh
# Rebuild web/js/lua51.wasm.js from the vendored Lua 5.1.1 sources.
# Needs emsdk (https://emscripten.org); the output is committed so the
# page and tests never need this step.
set -e
cd "$(dirname "$0")/../web/lua51"
EMCC="${EMCC:-$HOME/emsdk/upstream/emscripten/emcc}"
# emcc needs python >= 3.10
export EMSDK_PYTHON="${EMSDK_PYTHON:-$(uv python find 3.12 2>/dev/null || command -v python3)}"
SRC=$(ls src/*.c | grep -v -e loadlib.c -e liolib.c -e loslib.c -e ldblib.c -e linit.c)
FNS='lua_gettop lua_settop lua_type lua_toboolean lua_tonumber lua_tolstring lua_pushnil lua_pushnumber lua_pushboolean lua_pushlstring lua_pushvalue lua_rawget lua_rawset lua_rawgeti lua_rawseti lua_createtable lua_newthread lua_pushthread lua_tothread lua_xmove lua_next lua_insert lua_remove lua_objlen lua_topointer lua_setmetatable lua_gc g_init g_pushhandle g_tohandle g_resume g_load g_pop g_newtable g_ref g_unref g_getref g_pushglobals g_setfenv g_threadstatus malloc free'
EXP=$(for f in $FNS; do printf '"_%s",' $f; done)
"$EMCC" -O2 -DLUA_USE_POSIX=0 $SRC glue.c -Isrc -o ../js/lua51.wasm.js \
  -sSINGLE_FILE=1 -sMODULARIZE=1 -sEXPORT_NAME=RBLXlua51 -sWASM_ASYNC_COMPILATION=0 \
  -sALLOW_MEMORY_GROWTH=1 -sSUPPORT_LONGJMP=wasm -fwasm-exceptions -sWASM_LEGACY_EXCEPTIONS=1 -sSINGLE_FILE_BINARY_ENCODE=0 \
  -sENVIRONMENT=web -sEXPORTED_FUNCTIONS="[${EXP%,}]" \
  -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAP32","HEAPF64"]' -sFILESYSTEM=0
echo "built web/js/lua51.wasm.js ($(wc -c < ../js/lua51.wasm.js) bytes)"
