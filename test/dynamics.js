/* Model:MakeJoints() character-weld guard.
 *
 * The shipped Crossroads beacons (every 30 s), HHH crane regen, and the
 * regen scripts all call MakeJoints().  A flood crosses AABB contact onto
 * the anchored map; the character used to be welded to the floor through
 * its feet, and _make() then marked the whole static assembly
 * __charIgnore, which every collision probe skips.  Run with:
 *   node test/dynamics.js
 */
"use strict";

const fs=require('fs');
const vm=require('vm');
const assert=require('assert');
const path=require('path');

global.window={};
global.performance={ now:()=>0 };
vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../web/js/dynamics.js'),'utf8'));
const D=window.RBLXdyn;

function mkLook(name, pos, size, anchored){
  const h={x:size.x/2, y:size.y/2, z:size.z/2};
  return {
    part:{cls:'Part', props:{Name:name}, children:[]},
    size,
    cf:{pos, rot:[1,0,0, 0,1,0, 0,0,1]},
    aabb:{min:{x:pos.x-h.x, y:pos.y-h.y, z:pos.z-h.z},
          max:{x:pos.x+h.x, y:pos.y+h.y, z:pos.z+h.z}},
    anchored:!!anchored, canCollide:true, destroyed:false,
    surf:[0,0,0,0,0,0], entry:{rgb:[128,128,128], id:194}, obj:{}
  };
}
function mkWorld(looks){
  return { partLook:new Map(looks.map(l=>[l.part,l])),
           colliders:looks.filter(l=>l.canCollide) };
}
function mkChar(px, pz){
  px=px||0; pz=pz||0;
  const partY={Torso:3, Head:4.5, 'Left Arm':3, 'Right Arm':3,
               'Left Leg':1, 'Right Leg':1};
  const partX={'Left Arm':-1.5, 'Right Arm':1.5, 'Left Leg':-0.5, 'Right Leg':0.5};
  return {
    parts:{
      'Torso':{size:{x:2,y:2,z:1}},
      'Head':{size:{x:2,y:1,z:1}},
      'Left Arm':{size:{x:1,y:2,z:1}},
      'Right Arm':{size:{x:1,y:2,z:1}},
      'Left Leg':{size:{x:1,y:2,z:1}},
      'Right Leg':{size:{x:1,y:2,z:1}}
    },
    group:{position:{x:px, y:3, z:pz}},
    groundLook:null,
    partWorldCF(nm){
      return { pos:{x:px+(partX[nm]||0), y:partY[nm], z:pz},
               rot:[1,0,0, 0,1,0, 0,0,1] };
    }
  };
}

/* 1) The reported bug: an unanchored model touches the anchored floor and
 * the character stands on that same floor far from the model.  The floor
 * must stay collidable and the assembly must not be character-carried. */
{
  const floor=mkLook('Baseplate',{x:0,y:-5,z:0},{x:200,y:10,z:200},true);
  const model=mkLook('Restored',{x:8,y:1,z:0},{x:2,y:2,z:2},false);
  D.init(mkWorld([floor,model]));
  D.setCharacter(mkChar(0,0));

  const boxes=D._characterPartBoxes();
  assert.ok(boxes.some(b=>b.parts==='Torso'), 'torso box missing');
  assert.ok(!boxes.some(b=>b.parts==='Left Leg'||b.parts==='Right Leg'),
    'leg boxes must not weld a character to the ground');

  floor.__charWeld=true;                    /* stale flag from an older call */
  D.makeJoints(model.part);
  assert.notStrictEqual(floor.__charWeld, true, 'floor kept a character weld');
  assert.notStrictEqual(floor.__charIgnore, true, 'floor became __charIgnore');
  assert.notStrictEqual(model.__charIgnore, true, 'model became __charIgnore');
  const asm=D.asmMap.get(floor);
  assert.ok(asm && asm.static, 'floor assembly should stay static');
  assert.strictEqual(asm.charAttach, false, 'static assembly was character-attached');
}

/* 2) A JetPack-style model that actually overlaps the torso still welds. */
{
  const pack=mkLook('JetPack',{x:0,y:4,z:1},{x:2,y:2,z:1},false);
  D.init(mkWorld([pack]));
  D.setCharacter(mkChar(0,0));
  D.makeJoints(pack.part);
  const asm=D.asmMap.get(pack);
  assert.ok(asm && !asm.static, 'pack should stay a free assembly');
  assert.strictEqual(asm.charAttach, true, 'torso-overlapping pack did not weld');
  assert.strictEqual(pack.__charIgnore, true, 'welded pack must be ignored by its carrier');
}

/* 3) Standing on a loose crate is not a weld (legs-only contact). */
{
  const crate=mkLook('Crate',{x:0,y:-1,z:0},{x:4,y:2,z:4},false);
  D.init(mkWorld([crate]));
  D.setCharacter(mkChar(0,0));
  D.makeJoints(crate.part);
  assert.notStrictEqual(crate.__charWeld, true, 'feet welded the crate to the character');
  assert.notStrictEqual(crate.__charIgnore, true, 'crate was ignored by the character');
}

/* 4) The static guard alone clears a flagged anchored part on reflood. */
{
  const floor=mkLook('Floor',{x:0,y:-5,z:0},{x:50,y:10,z:50},true);
  D.init(mkWorld([floor]));
  D.setCharacter(mkChar(0,0));
  floor.__charWeld=true;
  D._reflood();
  const asm=D.asmMap.get(floor);
  assert.ok(asm && asm.static);
  assert.strictEqual(asm.charAttach, false, 'static charAttach survived reflood');
  assert.strictEqual(floor.__charIgnore, false, 'static floor stayed ignored');
  assert.ok(floor.__charWeld===undefined, 'static floor kept its weld flag');
}

/* ---- assembly + force-solver behaviour (Build 123 test pass) ---- */
const STUDS=3, INLET=4, WELD=2;
/* the solver commits poses through RBLXenv.placePart; mirror it onto the looks */
function hookPlace(looks){
  const by=new Map(looks.map(l=>[l.part,l]));
  window.RBLXenv={ placePart(part,cf){
    const l=by.get(part); l.cf=cf;
    const R=cf.rot, h=[l.size.x/2,l.size.y/2,l.size.z/2], p=cf.pos;
    const e=[0,1,2].map(i=>Math.abs(R[i*3])*h[0]+Math.abs(R[i*3+1])*h[1]+Math.abs(R[i*3+2])*h[2]);
    l.aabb={min:{x:p.x-e[0],y:p.y-e[1],z:p.z-e[2]}, max:{x:p.x+e[0],y:p.y+e[1],z:p.z+e[2]}};
  }};
}
const sameAsm=(a,b)=>D.asmMap.get(a)===D.asmMap.get(b);
const brick=(n,y,surf,anchored)=>{ const l=mkLook(n,{x:0,y,z:0},{x:4,y:1,z:2},anchored); if (surf) l.surf=surf; return l; };
/* surf order: Right,Top,Back,Left,Bottom,Front */

/* 5) AutoJoin by surface type: Studs on Inlet snaps, Smooth on Smooth does not */
{
  const a=brick('A',0.5,[0,STUDS,0,0,INLET,0]), b=brick('B',1.5,[0,STUDS,0,0,INLET,0]);
  D.init(mkWorld([a,b])); D.step(0);
  assert.ok(sameAsm(a,b), 'stud/inlet stack did not snap');
  const c=brick('C',0.5), d=brick('D',1.5);
  D.init(mkWorld([c,d])); D.step(0);
  assert.ok(!sameAsm(c,d), 'smooth faces must not join');
  const e=brick('E',0.5,[0,STUDS,0,0,STUDS,0]), f=brick('F',1.5,[0,STUDS,0,0,STUDS,0]);
  D.init(mkWorld([e,f])); D.step(0);
  assert.ok(!sameAsm(e,f), 'Studs on Studs is not a snap pair');
}
/* 6) a Weld face bonds across a gap (up to 1.2), an anchored member makes the cluster static */
{
  const base=brick('Base',0.5,null,true), w=brick('W',2.0,[0,0,0,0,WELD,0]);   /* 1.0 stud gap */
  D.init(mkWorld([base,w])); D.step(0);
  assert.ok(sameAsm(base,w), 'weld face did not bond across 1 stud');
  assert.ok(D.asmMap.get(w).static, 'cluster with an anchored member must be static');
  const far=brick('Far',3.0,[0,0,0,0,WELD,0]);                                /* 2 stud gap */
  D.init(mkWorld([base,far])); D.step(0);
  assert.ok(!sameAsm(base,far), 'weld bonded beyond its range');
}
/* 7) a free brick dropped on an anchored floor lands on the top face and sleeps */
{
  const floor=mkLook('F',{x:0,y:-1,z:0},{x:100,y:2,z:100},true);
  const b=brick('B',6);
  hookPlace([floor,b]); D.init(mkWorld([floor,b]));
  for (let i=0;i<600;i++) D.step(1/60);
  assert.ok(Math.abs(b.aabb.min.y-0)<0.1, 'resting height '+b.aabb.min.y);
  assert.ok(Math.abs(b.cf.pos.x)<0.5 && Math.abs(b.cf.pos.z)<0.5, 'drifted '+JSON.stringify(b.cf.pos));
  assert.ok(D.asmMap.get(b).asleep, 'brick never went to sleep');
}
/* 8) Friction: a sliding brick stops, sooner on a rougher floor */
{
  const slide=(mu)=>{
    const floor=mkLook('F',{x:0,y:-1,z:0},{x:400,y:2,z:100},true);
    const b=brick('B',0.55); floor.friction=mu; b.friction=mu;
    hookPlace([floor,b]); D.init(mkWorld([floor,b]));
    D.asmMap.get(b).vel.x=20;
    for (let i=0;i<300;i++) D.step(1/60);
    return b.cf.pos.x;
  };
  const rough=slide(0.6), smooth=slide(0.05);
  assert.ok(rough>0.5 && rough<12, 'rough slide '+rough);
  assert.ok(smooth>rough*1.5, 'low friction should slide farther: '+smooth+' vs '+rough);
}
/* 9) Explosion cuts joints and kicks the pieces apart (FUN_005ad770) */
{
  const floor=mkLook('F',{x:0,y:-1,z:0},{x:100,y:2,z:100},true);
  const a=brick('A',0.5,[0,STUDS,0,0,INLET,0]), b=brick('B',1.5,[0,STUDS,0,0,INLET,0]);
  hookPlace([floor,a,b]); D.init(mkWorld([floor,a,b])); D.step(0);
  assert.ok(sameAsm(a,b));
  D.blastPart(b,{x:0,y:0.5,z:3},4,500000);
  D.step(1/60);
  assert.ok(!sameAsm(a,b), 'blast did not cut the snap joint');
}

console.log('ALL DYNAMICS TESTS PASSED');
