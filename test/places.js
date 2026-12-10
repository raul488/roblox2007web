/* Run every bundled place's Workspace Scripts on the real Lua VM through
 * the rbxenv bridge (no renderer/physics world) and report script errors.
 * Run with: node test/places.js [--report] */
"use strict";
const fs=require('fs'), vm=require('vm'), path=require('path'), assert=require('assert');
global.window={}; global.performance={ now:()=>0 };
global.DOMParser=require('./domshim.js').DOMParser;
const js=f=>vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../web/',f),'utf8'),{filename:f});
for (const f of ['js/brickcolors.js','js/xmlplace.js','js/lua51.wasm.js','js/luavm.js','js/api2007.js','js/rbxenv.js','places/index.js']) js(f);
const L=window.RBLXlua, E=window.RBLXenv;
L.logSink=()=>{};

/* known failures: places authored for a later client than 0.3.368 */
const EXPECTED=require('./places.expected.json');
const report=process.argv.includes('--report');
let bad=0;
for (const name of window.PLACE_REGISTRY){
  const file=(window.PLACE_FILES[name]||name);
  js('places/'+file+'.rbxl.js');
  const parsed=window.RBLXxml.parseRbx(window.PLACE_XML[file]||window.PLACE_XML[name]);
  const errs=[];
  L.sched.onUnhandled=m=>errs.push(m);
  const ce=console.error; console.error=(...a)=>errs.push(a.join(' '));
  try {
    E.forPlace(parsed,null,null,null);
    const n=E.launchPlaceScripts?E.launchPlaceScripts():0;
    for (let t=0;t<30*60;t++){ E.fireStepped(1/60); L.sched.tick(1/60); }
    const uniq=[...new Set(errs)];
    console.log=console.log;
    process.stdout.write(`${name}: ${n} scripts, ${uniq.length} distinct errors\n`);
    if (report) for (const e of uniq) process.stdout.write('   '+e+'\n');
    const exp=EXPECTED[name]||[];
    for (const e of uniq) if (!exp.some(x=>e.includes(x))){ bad++; process.stdout.write('   UNEXPECTED: '+e+'\n'); }
  } finally { console.error=ce; }
}
assert.strictEqual(bad,0,'unexpected script errors');
console.log('ALL PLACES TESTS PASSED');
