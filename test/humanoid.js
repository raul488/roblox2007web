/* Humanoid body ported from the exe state classes (Build 123): hip spring,
 * walk servo, Friction scaling, jump force, step climb by the ray boost.
 * Run with: node test/humanoid.js */
"use strict";
const fs=require('fs'), vm=require('vm'), path=require('path'), assert=require('assert');
global.window={};
global.THREE={Vector3:class{
  constructor(x=0,y=0,z=0){ this.x=x; this.y=y; this.z=z; }
  lengthSq(){ return this.x*this.x+this.y*this.y+this.z*this.z; }
  normalize(){ const l=Math.sqrt(this.lengthSq())||1; this.x/=l; this.y/=l; this.z/=l; return this; }
  multiplyScalar(s){ this.x*=s; this.y*=s; this.z*=s; return this; }
}};
vm.runInThisContext(fs.readFileSync(path.join(__dirname,'../web/js/physics.js'),'utf8'));
const Humanoid=window.RBLXphysics.Humanoid;

/* axis-aligned box world with an exact ray test */
function world(boxes){
  const colliders=boxes.map(b=>({ aabb:{min:b.min,max:b.max}, friction:b.friction, canCollide:true }));
  return { colliders, rayHit(o,d,max){
    let best=null;
    for (const c of colliders){
      let t0=0, t1=max;
      for (const ax of ['x','y','z']){
        if (Math.abs(d[ax])<1e-12){ if (o[ax]<c.aabb.min[ax]||o[ax]>c.aabb.max[ax]){ t0=1; t1=0; } continue; }
        let a=(c.aabb.min[ax]-o[ax])/d[ax], b=(c.aabb.max[ax]-o[ax])/d[ax];
        if (a>b) [a,b]=[b,a];
        t0=Math.max(t0,a); t1=Math.min(t1,b);
      }
      if (t0<=t1 && (!best||t0<best.distance))
        best={ look:c, distance:t0, hit:{x:o.x+d.x*t0, y:o.y+d.y*t0, z:o.z+d.z*t0} };
    }
    return best;
  }};
}
function rig(w, x, y, z){
  const c={ alive:true, velocity:{x:0,y:0,z:0}, group:{position:{x,y,z},rotation:{y:0}},
            walkSpeed:16, jumpVelocity:50, takeDamage(){} };
  return { c, h:new Humanoid(c,w) };
}
const run=(h,n,inp)=>{ for (let i=0;i<n;i++) h.step(1/60, Object.assign({moveDir:{x:0,y:0,z:0},jump:false}, inp)); };
const floor=(f)=>({min:{x:-500,y:-1,z:-500},max:{x:500,y:0,z:500},friction:f});

/* 1. drop onto the floor: the hip spring settles the feet on the top face */
{
  const w=world([floor(0.3)]), {c,h}=rig(w,0,10,0);
  run(h,120);
  const feet=c.group.position.y-3;
  assert.ok(Math.abs(feet)<0.05, 'feet '+feet);
  assert.strictEqual(h.state,'Running');
  assert.ok(Math.abs(c.velocity.y)<0.5, 'vy '+c.velocity.y);
}
/* 2. walking reaches WalkSpeed on both axes (x clamp 1000, z clamp 200) */
{
  const w=world([floor(0.3)]), {c,h}=rig(w,0,3,0);
  run(h,10);
  run(h,30,{moveDir:{x:1,y:0,z:0}});
  assert.ok(Math.abs(c.velocity.x-16)<0.2, 'vx '+c.velocity.x);
  run(h,30,{moveDir:{x:0,y:0,z:1}});
  assert.ok(Math.abs(c.velocity.z-16)<0.2, 'vz '+c.velocity.z);
  run(h,30);                                     /* release: servo brakes to 0 */
  assert.ok(Math.hypot(c.velocity.x,c.velocity.z)<0.2);
}
/* 3. Friction below 0.3 scales the walk force by Friction^2 (ice) */
{
  const w=world([floor(0.05)]), {c,h}=rig(w,0,3,0);
  run(h,10);
  run(h,60,{moveDir:{x:0,y:0,z:1}});
  assert.ok(c.velocity.z>0.3 && c.velocity.z<1.0, 'ice vz '+c.velocity.z);  /* 200*0.0025 = 0.5/s^2 */
}
/* 4. jump: (50-vy)*5000 off the floor, ballistic after */
{
  const w=world([floor(0.3)]), {c,h}=rig(w,0,3,0);
  run(h,10);
  let peak=0;
  h.step(1/60,{moveDir:{x:0,y:0,z:0},jump:true});
  for (let i=0;i<60;i++){ h.step(1/60,{moveDir:{x:0,y:0,z:0},jump:true}); peak=Math.max(peak,c.group.position.y-3); }
  assert.ok(peak>6.3 && peak<8, 'peak '+peak);   /* 50^2/392 + the push-off rise */
  run(h,90);
  assert.strictEqual(h.state,'Running');
}
/* 5. a 1-stud step is climbed by the Running ray boost; a 3-stud wall is not */
{
  const w=world([floor(0.3), {min:{x:3,y:0,z:-10},max:{x:20,y:1,z:10}}]), {c,h}=rig(w,0,3,0);
  run(h,10);
  run(h,40,{moveDir:{x:1,y:0,z:0}});   /* ~10 studs: stays on the 17-stud step */
  assert.ok(c.group.position.x>4 && Math.abs(c.group.position.y-3-1)<0.1, 'step '+JSON.stringify(c.group.position));
}
{
  const w=world([floor(0.3), {min:{x:3,y:0,z:-10},max:{x:20,y:3,z:10}}]), {c,h}=rig(w,0,3,0);
  run(h,10);
  run(h,90,{moveDir:{x:1,y:0,z:0}});
  assert.ok(c.group.position.x<3 && c.group.position.y-3<0.1, 'wall '+JSON.stringify(c.group.position));
}
/* 6. walking off a ledge falls (Freefall has no walk force) */
{
  const w=world([{min:{x:-5,y:-1,z:-5},max:{x:5,y:0,z:5}}]), {c,h}=rig(w,0,3,0);
  run(h,10);
  run(h,60,{moveDir:{x:1,y:0,z:0}});
  assert.ok(c.group.position.y<0, 'fell '+c.group.position.y);
  assert.strictEqual(h.state,'Freefall');
}
/* 7. script-set WalkSpeed/JumpPower (c.walkSpeed / c.jumpVelocity) reach the solver */
{
  const w=world([floor(0.3)]), {c,h}=rig(w,0,3,0);
  c.walkSpeed=30; c.jumpVelocity=70;
  run(h,10);
  run(h,60,{moveDir:{x:1,y:0,z:0}});
  assert.ok(Math.abs(c.velocity.x-30)<0.5, 'vx '+c.velocity.x);
  run(h,60);
  let peak=0;
  for (let i=0;i<90;i++){ h.step(1/60,{moveDir:{x:0,y:0,z:0},jump:true}); peak=Math.max(peak,c.group.position.y-3); }
  assert.ok(peak>12 && peak<16, 'peak '+peak);   /* 70^2/392 = 12.5 + push-off rise */
}
/* 8. Running-state ray boost (FUN_005e96b0 / FUN_005e9b90): a downward ray 1
 * stud ahead at the torso bottom, 0.8*leg height long; a hit with distance>0
 * sets vx,vz *= 0.7 and vy = |v|*0.7 (11.2 at WalkSpeed 16). */
{
  const base=world([floor(0.3)]), rays=[]; let hit=null;
  const w={ colliders:base.colliders, rayHit(o,d,max){
    if (Math.abs(max-1.6)<1e-9){ rays.push({o:{...o},max}); return hit; }
    return base.rayHit(o,d,max); } };
  const {c,h}=rig(w,0,3,0);
  run(h,10);
  rays.length=0;
  h.step(1/60,{moveDir:{x:1,y:0,z:0},jump:false});
  assert.ok(rays[0].o.x===1 && rays[0].o.z===0 && Math.abs(rays[0].o.y-2)<0.05, JSON.stringify(rays[0].o));
  assert.strictEqual(c.climbing,false);
  hit={distance:0};                       /* starting inside geometry: no boost */
  h.step(1/60,{moveDir:{x:1,y:0,z:0},jump:false});
  assert.strictEqual(c.climbing,false);
  hit={distance:0.7};
  h.step(1/60,{moveDir:{x:0,y:0,z:1},jump:false});
  assert.strictEqual(c.climbing,true);
  rays.length=0;
  h.step(1/60,{moveDir:{x:0,y:0,z:0},jump:false});   /* no input: no ray (FUN_005e9160) */
  assert.strictEqual(rays.length,0);
}
console.log('ALL HUMANOID TESTS PASSED');
