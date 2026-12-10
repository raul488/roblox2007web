/* HUD draw math mined from Roblox.exe: ScoreHud/Player List (FUN_0060c210),
 * name palette (FUN_00606840 indexed by FUN_006184d0 RSHash & 7) and the
 * viewport-scaled HealthHud (FUN_0060d5f0). */
"use strict";
const fs=require('fs'), vm=require('vm'), path=require('path'), assert=require('assert');

const els={};
function el(id){
  return els[id]||(els[id]={ id, style:{}, children:[], textContent:'',
    appendChild(c){ this.children.push(c); return c; }, setAttribute(){} });
}
global.document={
  getElementById:id=>{ const e=el(id); return e; },
  createElement:()=>({ style:{}, textContent:'' }),
  querySelectorAll:()=>[],
};
global.window={ innerWidth:1024, innerHeight:800 };
global.TextEncoder=require('util').TextEncoder;
vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../web/js/ui.js'),'utf8'));
const UI=window.RBLXui;

/* RSHash reference values (python) and the exe palette */
assert.strictEqual(UI.nameHash('Player1'), 1318012906);
assert.strictEqual(UI.nameHash('Builderman'), 562364963);
const ui=Object.create(UI.prototype);
assert.strictEqual(ui.playerColor('Player1'), '#1d6914');   /* index 2 */
assert.strictEqual(ui.playerColor('Telamon'), '#ff9233');   /* index 4 */

/* Player List at 1024 wide: line 14, one column -> 0.33*1024/2 wide */
const box=el('playerList');
box.textContent='';
const reset=()=>{ box.children=[]; };
Object.defineProperty(box,'textContent',{ set(){ reset(); }, get(){ return ''; } });
window.RBLXenv={ state:{ playersInst:{ children:[] } } };
ui.setPlayers([{name:'Player1'}]);
assert.strictEqual(box.style.width, (1024*0.33*0.5)+'px');
assert.strictEqual(box.style.fontSize, '14px');
assert.strictEqual(box.style.height, (3.5*14)+'px');
assert.deepStrictEqual(box.children.map(c=>[c.textContent,c.style.top,c.style.color]),
  [['Player List','0px','#ffffff'], ['Player1','28px','#1d6914']]);

/* leaderstats add a column: full 0.33 width, values white at W/2 */
const P=(n,k,v)=>({ cls:'Player', props:{Name:n}, children:[
  { props:{Name:'leaderstats'}, children:[ { props:{Name:k, Value:v} } ] } ] });
window.RBLXenv.state.playersInst.children=[P('Player1','Wipeouts',3)];
ui.renderPlayerList(true);
const W=1024*0.33;
assert.strictEqual(box.style.width, W+'px');
const cell=box.children.find(c=>c.textContent==='3');
assert.ok(cell && cell.style.left===(W/2)+'px' && cell.style.color==='#ffffff', 'stat value column');
assert.ok(box.children.find(c=>c.textContent==='Wipeouts' && c.style.top==='0px'), 'stat header');

/* HealthHud: h = viewH/8, w = h/10, caption round(h*0.18) */
window.innerHeight=960;
ui.$healthHud=el('healthHud'); ui.$healthFill=el('healthFill');
ui.health(0.5);
assert.strictEqual(el('healthBar').style.height, '120px');
assert.strictEqual(el('healthBar').style.width, '12px');
assert.strictEqual(el('healthLabel').style.fontSize, '22px');
assert.strictEqual(el('healthFill').style.height, '50%');

console.log('ALL HUD TESTS PASSED');
