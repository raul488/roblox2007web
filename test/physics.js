/* Humanoid.WalkSpeed/JumpPower bridge sync.
 * Run with: node test/physics.js */
"use strict";

const fs=require('fs');
const vm=require('vm');
const assert=require('assert');
const path=require('path');

global.window={};
global.THREE={Vector3:class{
  constructor(x=0,y=0,z=0){ this.x=x; this.y=y; this.z=z; }
  lengthSq(){ return this.x*this.x+this.y*this.y+this.z*this.z; }
  normalize(){
    const l=Math.sqrt(this.lengthSq())||1;
    this.x/=l; this.y/=l; this.z/=l; return this;
  }
  multiplyScalar(s){ this.x*=s; this.y*=s; this.z*=s; return this; }
}};

vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../web/js/physics.js'),'utf8'));
const Humanoid=window.RBLXphysics.Humanoid;

const c={
  alive:true,
  velocity:{x:0,y:0,z:0},
  group:{position:{x:0,y:0,z:0},rotation:{y:0}},
  walkSpeed:30, jumpVelocity:70,
  onGround:true, groundLook:null,
  takeDamage(){},
};
const h=new Humanoid(c,{colliders:[]});
h.onGround=true;
h._sweep=()=>{};
h._vertical=()=>false;
h._groundProbe=()=>null;
h._pushOutDynamic=()=>{};

/* a script-set WalkSpeed reaches the movement solver */
h.step(1/60,{moveDir:{x:1,y:0,z:0},jump:false});
assert.strictEqual(h.walkSpeed,30);
assert.strictEqual(c.velocity.x,30);

/* a script-set JumpPower reaches the jump solver */
c.onGround=true; h.onGround=true;
h.step(1/60,{moveDir:{x:0,y:0,z:0},jump:true});
assert.strictEqual(h.jumpPower,70);
assert.strictEqual(c.velocity.y,70);

/* Running-state ray boost (FUN_005e96b0 / FUN_005e9b90): a downward ray
 * 1 stud ahead at the torso bottom, 1.6 long; a hit below the origin sets
 * vx,vz *= 0.7 and vy = |v|*0.7 (= 11.2 at WalkSpeed 16). */
{
  const rays=[]; let hit=null;
  const c2={ alive:true, velocity:{x:0,y:0,z:0}, group:{position:{x:0,y:3,z:0},rotation:{y:0}},
             walkSpeed:16, jumpVelocity:50, onGround:true, groundLook:null, takeDamage(){} };
  const w={ colliders:[], rayHit(o,d,max){ rays.push({o:{...o},d:{...d},max}); return hit; } };
  const h2=new Humanoid(c2,w);
  h2.onGround=true; h2._sweep=()=>{}; h2._vertical=()=>false; h2._groundProbe=()=>({});
  h2._pushOutDynamic=()=>{};
  h2.step(1/60,{moveDir:{x:1,y:0,z:0},jump:false});
  assert.deepStrictEqual(rays[0].o,{x:1,y:2,z:0});          /* torso bottom, 1 stud ahead */
  assert.deepStrictEqual(rays[0].d,{x:0,y:-1,z:0});
  assert.ok(Math.abs(rays[0].max-1.6)<1e-9);                /* 0.8 * leg height */
  assert.strictEqual(c2.climbing,false);
  assert.strictEqual(c2.velocity.x,16);
  hit={distance:0};                                         /* start inside geometry: no boost */
  h2.step(1/60,{moveDir:{x:1,y:0,z:0},jump:false});
  assert.strictEqual(c2.climbing,false);
  hit={distance:0.7};
  c2.velocity.y=0;
  h2.step(1/60,{moveDir:{x:0,y:0,z:1},jump:false});
  assert.strictEqual(c2.climbing,true);
  assert.ok(Math.abs(c2.velocity.z-11.2)<1e-9, 'vz '+c2.velocity.z);
  assert.ok(Math.abs(c2.velocity.y-(11.2-196.2/60))<1e-6, 'vy '+c2.velocity.y);  /* 11.2 then one gravity tick */
  rays.length=0;
  h2.step(1/60,{moveDir:{x:0,y:0,z:0},jump:false});          /* no input: no ray (FUN_005e9160) */
  assert.strictEqual(rays.length,0);
}

console.log('ALL PHYSICS TESTS PASSED');
