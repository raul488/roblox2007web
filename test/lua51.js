/* Lua 5.1 semantics through web/js/luavm.js (the real Lua 5.1.1 VM in
 * WASM, as embedded by Roblox 0.3.368).
 * Run with: node test/lua51.js */
"use strict";

const fs=require('fs');
const vm=require('vm');
const assert=require('assert');
const path=require('path');

global.window={};
global.performance={ now:()=>0 };
for (const f of ['lua51.wasm.js','luavm.js']) vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../web/js/',f),'utf8'));
const L=window.RBLXlua;

function run(src){
  L.makeEnv();
  let out=null;
  L.run(L.parse(src), r=>{ out=r; });
  L.sched.tick(0);
  assert(Array.isArray(out), 'chunk return values must be an array');
  return out;
}
function one(src){ return run(src)[0]; }

/* precedence: or is lower than and */
assert.strictEqual(one('return true or false and false'), true);
assert.strictEqual(one('return false and true or true'), true);

/* metatables written in Lua must be callable */
assert.strictEqual(one('local t=setmetatable({},{__index=function(t,k) return k.."!" end}) return t.foo'), 'foo!');
assert.strictEqual(one('local t=setmetatable({x=1},{__newindex=function(t,k,v) rawset(t,k,v*2) end}) t.y=5 return t.y'), 10);
assert.strictEqual(one('local t=setmetatable({x=1},{__newindex={x=9}}) t.x=5 return t.x'), 5);
assert.strictEqual(one('local t=setmetatable({x=1},{__index={y=9}}) return t.y'), 9);

/* iteration must cross array holes */
assert.strictEqual(one('local t={1,2,3} t[1]=nil local n=0 for k,v in pairs(t) do n=n+v end return n'), 5);

/* lexer details: decimal escapes and the long-string first newline */
assert.strictEqual(one('return "\\65"'), 'A');
assert.strictEqual(one('return [[\nX]]'), 'X');

/* the format conversions 2007 scripts use */
assert.strictEqual(one('return string.format("%i",5)'), '5');
assert.strictEqual(one('return string.format("%u",5)'), '5');
assert.strictEqual(one('return string.format("%o",8)'), '10');
assert.strictEqual(one('return string.format("%q","a\\nb")'), '"a\\\nb"');   /* 5.1 escapes newline as backslash-newline */

/* gsub table keys use the first capture, not the whole match */
assert.strictEqual(one('return (string.gsub("ab","(a)(b)",{a="X",ab="Y"}))'), 'X');

/* unpack's upper bound of 0 returns nothing */
assert.strictEqual(one('local t={1,2,3} return select("#",unpack(t,1,0))'), 0);

/* coroutine.wrap exists and propagates return values */
assert.strictEqual(one('local f=coroutine.wrap(function(a) return a+1 end) return f(4)'), 5);

/* an empty gmatch pattern terminates after one match per position */
assert.strictEqual(one('local n=0 for w in string.gmatch("ab","") do n=n+1 end return n'), 3);

/* conformance points the old JS interpreter got wrong */
assert.strictEqual(one('return tostring(1e15)'), '1e+15');
assert.strictEqual(one('return tostring(1e-5)'), '1e-05');
assert.strictEqual(one('return tostring(10/3)'), '3.3333333333333');
assert.deepStrictEqual(run('return string.gsub("abc","%w*","X")'), ['XX',2]);   /* 5.1 rule */
assert.deepStrictEqual(run('return ("THE (quick) fox"):find("%f[%a]%a+%f[%A]",5)'), [6,10]);
assert.strictEqual(one('local a={x=1} local b=setmetatable({},{__index=a}) return setmetatable({},{__index=b}).x'), 1);
assert.deepStrictEqual(run('local f={} local i=1 repeat local j=i f[i]=function() return j end i=i+1 until i>3 return f[1](),f[3]()'), [1,3]);
assert.strictEqual(one('local t={} t[3]="x" t[1]="a" t[2]="b" t[3]="y" return t[3]'), 'y');
assert.strictEqual(one('local t={a=1,b=2,c=3,d=4} local n=0 for k in pairs(t) do t[k]=nil n=n+1 end return n'), 4);
assert.strictEqual(one('return #setmetatable({},{__len=function() return 9 end})'), 0);  /* tables ignore __len */
assert.strictEqual(one('return string.format("%d",3.7)'), '3');
assert.strictEqual(one('return select(2, xpcall(function() error("e",0) end, function(m) return "h:"..m end))'), 'h:e');
assert.strictEqual(one('return loadstring("return 7")()'), 7);
assert.strictEqual(one('return math.modf(3.5)'), 3);

/* errors carry chunk:line like the client's output */
assert.strictEqual(one('local ok,e=pcall(function()\n local x\n return x.y end) return e'),
  "Script:3: attempt to index local 'x' (a nil value)");

/* only the libraries Roblox.exe registers */
assert.strictEqual(one('return (os or io or debug or require or dofile or loadfile or spawn or delay) == nil'), true);
assert.strictEqual(one('return type(coroutine.create)'), 'function');

/* wait() parks the thread and returns elapsed, game time */
L.makeEnv();
let w=null;
L.run(L.parse('local a,b=wait(0.25) return a,b'), r=>{ w=r; });
for (let i=0;i<10;i++) L.sched.tick(0.05);
assert(w&&w[0]>=0.25&&w[1]>=0.25, 'wait did not resume');

/* wait() inside a script coroutine parks that coroutine, not the caller */
L.makeEnv();
let co=null;
L.run(L.parse('local log={} local c=coroutine.create(function() wait(0.1) log[#log+1]="co" end) coroutine.resume(c) log[#log+1]="main" wait(0.2) return table.concat(log,",")'), r=>{ co=r; });
for (let i=0;i<10;i++) L.sched.tick(0.05);
assert.deepStrictEqual(co, ['main,co']);

/* runaway loop errors instead of hanging the tab */
L.makeEnv();
const errs=[]; L.sched.onUnhandled=m=>errs.push(m);
L.run(L.parse('while true do end'), ()=>{});
L.sched.tick(0);
assert(/run-time budget/.test(errs[0]||''), 'budget guard did not fire');
L.sched.onUnhandled=null;

console.log('ALL LUA51 TESTS PASSED');
