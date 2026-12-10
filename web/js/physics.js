/* ============================================================
 * physics.js  Humanoid body, ported from the exe's state classes:
 * Running (hip spring + walk servo, FUN_005e92e0), Jumping
 * (FUN_00611430), Freefall (FUN_0061b750), floor ray FUN_006110c0,
 * integrated at the kernel's 1/4560 s substep. Walls and ceilings
 * still use the port's box sweeps (the exe collides the rig parts).
 * ============================================================ */
(function(){
"use strict";

class Humanoid {
  constructor(character, world, opts){
    this.c=character;
    this.world=world;
    this.remote=!!(opts&&opts.remote);   // replicated avatar: no local carry/events/pushes
    this.onGround=false;
    this.walkSpeed=16;
    this.jumpPower=50;
    this.gravity=-196.2;
    this.wasLeftReleased=false;
    this.jumpLatch=false;
    this.jumping=false;
    this.jumpTime=0;           // Jumping state safety window (decomp ~0.5 s)
    this.state='Freefall';     // Running | Jumping | Freefall (exe state classes)
  }
  /* velocity is owned by the character (scripts read/write it
   * the pads' Torso.Velocity=(0,200,0) port writes straight to it) */
  get velocity(){ return this.c.velocity; }

  /* the character collision box, torso-relative (from the real rig:
   * torso 2x2x1 centered at 0; arms at ±1.5 (1 wide → ±2);
   * legs bottom at torso_y-3; head top at torso_y+2 (+ SpecialMesh) */
  /* body band (vertical): legs bottom to head top */
  viewBox(){
    const p=this.c.group.position;
    return { min:{x:p.x-2.02, y:p.y-3.0, z:p.z-0.55},
             max:{x:p.x+2.02, y:p.y+2.1,  z:p.z+0.55} };
  }

  /* ---- horizontal collisions are genuinely ORIENTED ----
   * The rig rotates to face the walk direction, so the fat ±2.02 arm span
   * must never sit IN FRONT of the torso (a world-axis box stops the
   * character well before walls when walking along X). The footprint
   * is a yawed box (forward 0.72 = torso 0.5 + margin, sideways 1.06) and
   * parts are tested as oriented boxes too, so rotated walls do not block
   * at their fat enclosing AABB. 2D SAT over the four box axes. */
  _basis(yaw){
    const cy=Math.cos(yaw), sy=Math.sin(yaw);
    return { fx:-sy, fz:-cy, rx:cy, rz:-sy };   /* rig front = local −Z */
  }
  yawBox(){
    const p=this.c.group.position, B=this._basis(this.c.group.rotation.y||0);
    const k={ cx:p.x, cz:p.z, fx:B.fx, fz:B.fz, rx:B.rx, rz:B.rz,
              hf:0.72, hs:1.06, yLo:p.y-3.0, yHi:p.y+2.1 };
    k.ex=k.hf*Math.abs(k.fx)+k.hs*Math.abs(k.rx);   /* world AABB half-extents */
    k.ez=k.hf*Math.abs(k.fz)+k.hs*Math.abs(k.rz);
    return k;
  }
  _sat2(A, B){
    const axes=[[A.fx,A.fz],[A.rx,A.rz],[B.fx,B.fz],[B.rx,B.rz]];
    for (const u of axes){
      const eA=A.hf*Math.abs(A.fx*u[0]+A.fz*u[1])+A.hs*Math.abs(A.rx*u[0]+A.rz*u[1]);
      const eB=B.hf*Math.abs(B.fx*u[0]+B.fz*u[1])+B.hs*Math.abs(B.rx*u[0]+B.rz*u[1]);
      if (Math.abs((A.cx-B.cx)*u[0]+(A.cz-B.cz)*u[1]) > eA+eB) return false;
    }
    return true;
  }
  _satPen(A, B){                 /* smallest-penetration SAT axis → push */
    const axes=[[A.fx,A.fz],[A.rx,A.rz],[B.fx,B.fz],[B.rx,B.rz]];
    let best=1e9, bx=0, bz=0;
    for (const u of axes){
      const eA=A.hf*Math.abs(A.fx*u[0]+A.fz*u[1])+A.hs*Math.abs(A.rx*u[0]+A.rz*u[1]);
      const eB=B.hf*Math.abs(B.fx*u[0]+B.fz*u[1])+B.hs*Math.abs(B.rx*u[0]+B.rz*u[1]);
      const sep=(A.cx-B.cx)*u[0]+(A.cz-B.cz)*u[1];
      const pen=eA+eB-Math.abs(sep);
      if (pen<0) return null;
      if (pen<best){ best=pen; const s=sep<0?-1:1; bx=u[0]*s; bz=u[1]*s; }
    }
    return { pen:best, ux:bx, uz:bz };
  }
  /* a part whose local Y axis is not world-vertical (a hinged ramp, a
   * toppled slab).  Yaw-only parts stay on the cheap AABB-top path. */
  _tilted(o){
    const rot=(o.cf&&o.cf.rot)||o.rot;
    if (!rot) return false;
    return Math.abs(rot[4]) < 0.999;
  }
  /* vertical ray (world +Y) through a part at (x,z): returns the world-y
   * span [min,max] of the box along that line, or null if it misses.
   * Slab test in the part's local frame (rows of rot map local→world). */
  _boxRaySpan(o, x, z){
    const rot=(o.cf&&o.cf.rot)||o.rot;
    if (!rot){
      const a=o.aabb;
      if (x<a.min.x||x>a.max.x||z<a.min.z||z>a.max.z) return null;
      return { min:a.min.y, max:a.max.y };
    }
    const P=(o.cf&&o.cf.pos)||{ x:(o.aabb.min.x+o.aabb.max.x)/2,
                                y:(o.aabb.min.y+o.aabb.max.y)/2,
                                z:(o.aabb.min.z+o.aabb.max.z)/2 };
    const s=o.size||{ x:o.aabb.max.x-o.aabb.min.x,
                      y:o.aabb.max.y-o.aabb.min.y,
                      z:o.aabb.max.z-o.aabb.min.z };
    const dx=x-P.x, dz=z-P.z, oy=-P.y;
    /* local coordinates of the ray origin (world y=0) and its direction */
    const O=[rot[0]*dx+rot[3]*oy+rot[6]*dz,
             rot[1]*dx+rot[4]*oy+rot[7]*dz,
             rot[2]*dx+rot[5]*oy+rot[8]*dz];
    const D=[rot[3], rot[4], rot[5]];
    const H=[s.x/2, s.y/2, s.z/2];
    let tmin=-Infinity, tmax=Infinity;
    for (let i=0;i<3;i++){
      if (Math.abs(D[i])<1e-9){
        if (Math.abs(O[i])>H[i]) return null;
      } else {
        let t1=(-H[i]-O[i])/D[i], t2=(H[i]-O[i])/D[i];
        if (t1>t2){ const t=t1; t1=t2; t2=t; }
        if (t1>tmin) tmin=t1;
        if (t2<tmax) tmax=t2;
        if (tmin>tmax) return null;
      }
    }
    return { min:tmin, max:tmax };
  }
  /* support/clearance of a tilted part under the yawed footprint:
   * min/max top over the centre and four corners */
  _obbSupport(o, k){
    const pts=[[k.cx,k.cz],
      [k.cx+k.hf*k.fx+k.hs*k.rx, k.cz+k.hf*k.fz+k.hs*k.rz],
      [k.cx+k.hf*k.fx-k.hs*k.rx, k.cz+k.hf*k.fz-k.hs*k.rz],
      [k.cx-k.hf*k.fx+k.hs*k.rx, k.cz-k.hf*k.fz+k.hs*k.rz],
      [k.cx-k.hf*k.fx-k.hs*k.rx, k.cz-k.hf*k.fz-k.hs*k.rz]];
    let mn=Infinity, mx=-Infinity, any=false;
    for (let i=0;i<pts.length;i++){
      const sp=this._boxRaySpan(o, pts[i][0], pts[i][1]);
      if (!sp) continue;
      any=true;
      if (sp.min<mn) mn=sp.min;
      if (sp.max>mx) mx=sp.max;
    }
    return any? { min:mn, max:mx } : null;
  }
  /* top of the surface in the direction the body is moving  the leading
   * edge decides whether a tilted part is a walkable slope or a wall */
  _leadSupport(o, k, dx, dz){
    let n=Math.hypot(dx,dz);
    if (n<1e-6){ dx=k.fx; dz=k.fz; n=1; }
    dx/=n; dz/=n;
    const reach=k.hf*Math.abs(k.fx*dx+k.fz*dz)+k.hs*Math.abs(k.rx*dx+k.rz*dz);
    const sp=this._boxRaySpan(o, k.cx+dx*reach, k.cz+dz*reach);
    return sp? sp.max : null;
  }
  _footprintOverlap(o, k){
    return this._sat2(k, this._partBox(o));
  }
  /* collider OBB cache: rebuilt only when the look's cf object is swapped
   * (placePart assigns a fresh cf; static looks keep theirs forever), not
   * re-derived for every collider on every query */
  _partBox(o){
    const c=o.__pbox;
    if (c && c.cf===(o.cf||null)) return c.box;
    const a=o.aabb;
    /* look.cf.rot is the live row-major CFrame; look.rot is not assigned,
     * so reading it alone would make every collider axis-aligned. */
    const rot=(o.cf&&o.cf.rot)||o.rot;
    let box;
    if (!rot){
      const hx=(a.max.x-a.min.x)/2, hz=(a.max.z-a.min.z)/2;
      box={ cx:(a.min.x+a.max.x)/2, cz:(a.min.z+a.max.z)/2,
            fx:1, fz:0, rx:0, rz:1, hf:hx, hs:hz };
    } else if (this._tilted(o)) {
      /* tilted part: a local-Z footprint ignores the long axis once it leaves
       * the horizontal plane (the drawbridge plank became a 1×12 sliver at
       * its centre).  Use the projected world footprint; walkable slopes are
       * filtered by _leadSupport in _sweep. */
      const hx=(a.max.x-a.min.x)/2, hz=(a.max.z-a.min.z)/2;
      box={ cx:(a.min.x+a.max.x)/2, cz:(a.min.z+a.max.z)/2,
            fx:1, fz:0, rx:0, rz:1, hf:hx, hs:hz };
    } else {
      let fx=-rot[2], fz=-rot[8];               /* lookVector = −col3 */
      const n=Math.hypot(fx,fz)||1; fx/=n; fz/=n;
      box={ cx:(a.min.x+a.max.x)/2, cz:(a.min.z+a.max.z)/2,
            fx, fz, rx:-fz, rz:fx,
            hf:o.size? o.size.z/2:0.5, hs:o.size? o.size.x/2:1.0 };
    }
    o.__pbox={cf:(o.cf||null), box};
    return box;
  }
  boxOverlap(o, k){
    k=k||this.yawBox();
    const a=o.aabb;
    if (a.max.y <= k.yLo || a.min.y >= k.yHi) return false;
    /* cheap world-AABB reject before the SAT (the yawed footprint's world
     * extent covers every orientation the SAT could accept) */
    if (a.max.x <= k.cx-k.ex || a.min.x >= k.cx+k.ex) return false;
    if (a.max.z <= k.cz-k.ez || a.min.z >= k.cz+k.ez) return false;
    return this._sat2(k, this._partBox(o));
  }
  charAABB(){                       /* world AABB of the yawed footprint */
    const k=this.yawBox();
    return { min:{x:k.cx-k.ex, y:k.yLo, z:k.cz-k.ez},
             max:{x:k.cx+k.ex, y:k.yHi, z:k.cz+k.ez} };
  }

  step(dt, input){
    const c=this.c;
    if (!c.alive) return;
    /* Humanoid.WalkSpeed/JumpPower are scripted through the Lua bridge
     * (rbxenv writes c.walkSpeed/c.jumpVelocity); the controller owns the
     * movement values, so mirror them every step. */
    if (typeof c.walkSpeed==='number' && isFinite(c.walkSpeed)) this.walkSpeed=c.walkSpeed;
    if (typeof c.jumpVelocity==='number' && isFinite(c.jumpVelocity)) this.jumpPower=c.jumpVelocity;
    /* rides: dynamic assemblies (beacon pads, debris stacks) translate the
     * character standing on them before its own gravity acts */
    if (!this.remote && window.RBLXdyn){
      const cd=window.RBLXdyn.takeCarry();
      if (cd){
        const p0=c.group.position;
        p0.x+=cd.x; p0.y+=cd.y; p0.z+=cd.z;
      }
    }
    const v=this.velocity;
    const p=c.group.position;

    // desired walk velocity from camera-relative input (exe: MoveDirection*16)
    let ix=0, iz=0;
    const md=input.moveDir;
    if (md && (md.x||md.z)){ ix=md.x; iz=md.z; }
    const want=new THREE.Vector3(ix,0,iz);
    if (want.lengthSq()>1) want.normalize();
    want.multiplyScalar(this.walkSpeed);

    /* ---- Humanoid state machine (Running / Jumping / Freefall vtables at
     * 0x7bfbf0 / Jumping / Freefall, see AGENTS.md Build 123) ---- */
    const fireJumping=b=>{ if (!this.remote && window.RBLXenv&&window.RBLXenv.fireHumanoidEvent)
      window.RBLXenv.fireHumanoidEvent('Jumping', [b]); };
    let jumpReq=false;
    if (c.scriptJump){ c.scriptJump=false; jumpReq=true; }   /* Humanoid.Jump=true */
    if (input.jump && !this.jumpLatch){
      this.jumpLatch=true;
      /* the jump-input edge also feeds JetPack/humanoidSound mid-air */
      fireJumping(true);
      jumpReq=true;
    }
    if (!input.jump) this.jumpLatch=false;

    if (c.heldByServo){
      /* a BodyPosition servo (crane escort) owns the body: no floor spring */
      this.state='Freefall';
      v.y+=this.gravity*dt;
      p.x+=v.x*dt; this._sweep('x');
      p.z+=v.z*dt; this._sweep('z');
      p.y+=v.y*dt;
      this.onGround=false; this.groundLook=null; c.climbing=false;
    } else {
      /* Running update (FUN_005e9d50 -> FUN_005e9b90): desired velocity and
       * the "ground ahead" boost are evaluated once per state update */
      const vd={x:0,y:0,z:0};
      c.climbing=false;
      if (this.state==='Running' && want.lengthSq()>0.001){
        vd.x=want.x; vd.z=want.z;
        if (this._rayBoost(want)){
          /* :477260-477268: vx,vz *= 0.7, vy = |v|*0.7 */
          c.climbing=true;
          vd.y=Math.hypot(want.x,want.z)*0.7;
          vd.x*=0.7; vd.z*=0.7;
        }
      }
      if (this.state==='Running' && jumpReq){
        this.state='Jumping'; this.jumpTime=0;
        if (c.onJumped) c.onJumped();
      }
      /* the kernel ticks at 240 Hz; one floor ray per tick, forces per
       * 1/4560 s substep (19 per tick, Kernel::step 0x5c7dd0) */
      const TICKS=Math.max(1, Math.round(dt*240)), H=dt/TICKS/19;
      let dx=0, dz=0;
      for (let t=0; t<TICKS; t++){
        const floor=this._floorRay();
        const was=this.state;
        if (!floor && (was==='Running' || was==='Jumping')) this.state='Freefall';
        else if (floor && was==='Freefall'){
          this.state='Running';
          if (c.onLanded) c.onLanded();
          fireJumping(false);
        }
        this.groundLook=floor? floor.look : null;
        const st=this.state;
        const ratio=floor? this._floorMassRatio(floor.look) : 1;
        const fr=floor? this._frictionOf(floor.look) : 1;
        /* FUN_005e92e0: floor Friction below 0.3 scales the walk force by
         * Friction^2 (0.3f at 0x79edb0) */
        const fscale=fr<0.3? fr*fr : 1;
        for (let k=0; k<19; k++){
          let ax=0, ay=this.gravity, az=0;
          if (st==='Running'){
            /* hip spring: target torso y = floor + Torso.Size.y/2 + Leg.Size.y */
            if (floor){
              const s=(floor.y+3.0-p.y)*10000 - v.y*1250;
              if (s>0 && ay<s) ay+=Math.min(s-ay, 10000)*ratio;
            }
            /* walk servo: (target - v)*1250 minus the force already on the
             * body, clamped per axis to (±1000, [0,10000], ±200) (0x8ae098) */
            let fx=(vd.x - v.x)*1250, fz=(vd.z - v.z)*1250;
            let fy=vd.y>0? (vd.y - v.y)*1250 - ay : 0;
            fx=Math.max(-1000, Math.min(1000, fx))*ratio*fscale;
            fy=Math.max(0, Math.min(10000, fy))*ratio;
            fz=Math.max(-200, Math.min(200, fz))*ratio*fscale;
            ax+=fx; ay+=fy; az+=fz;
          } else if (st==='Jumping'){
            /* FUN_00611430: (50 - vy)*5000 while standing on a floor */
            const j=(this.jumpPower - v.y)*5000;
            if (j<=0){ this.state='Freefall'; }
            else if (floor && ay<j) ay+=(j-ay)*ratio;
          }
          /* Freefall (FUN_0061b750): yaw torque only, no walk force */
          v.x+=ax*H; v.y+=ay*H; v.z+=az*H;
          dx+=v.x*H; dz+=v.z*H; p.y+=v.y*H;
        }
        if (this.state==='Jumping'){
          this.jumpTime+=dt/TICKS;
          if (this.jumpTime>=0.5) this.state='Freefall';
        }
      }
      if (v.y>0) this._ceilingSweep(p.y-3.0-v.y*dt, this.yawBox(), p);
      p.x+=dx; this._sweep('x', dx);
      p.z+=dz; this._sweep('z', dz);
      this.onGround=this.state==='Running';
    }
    this.jumping=this.state==='Jumping';

    /* 2007 humanoid: the rig turns to face the direction it walks. The
     * rig/decal front is local -Z (Face=5 decal planes sit at -Z), so the
     * world forward for yaw θ is (-sinθ, -cosθ)  matching the camera
     * move basis in main.js  giving θ = atan2(-vx, -vz). Running turns
     * at angle error ×8 (FUN_005e9b90 :477258). */
    if (want.lengthSq()>0.001 && this.state==='Running'){
      const target=Math.atan2(-want.x, -want.z);
      let d=target-c.group.rotation.y;
      while (d> Math.PI) d-=Math.PI*2;
      while (d<-Math.PI) d+=Math.PI*2;
      c.group.rotation.y+=d*Math.min(1, 8*dt);
    }

    /* dynamic geometry that moved into the idle body between physics
     * steps: push the character out (car/prop hits the player) */
    if (!this.remote) this._pushOutDynamic();
    /* mirror the ground collider onto the character  dynamics.js reads
     * c.groundLook to detect rides (beacon pads / moving assemblies) */
    this.c.groundLook = this.groundLook;
    /* mirror ground state onto the character  the Animate port's pose
     * classifier reads c.onGround (Running/Standing vs Jumping/FreeFall);
     * leaving it unset latched FreeFall forever (the frozen-arms bug) */
    this.c.onGround = this.onGround;
    if (p.y < -80){                      // fell through the world
      c.takeDamage(100);
    }
  }

  _colliders(){ return this.world? this.world.colliders : []; }

  /* Candidate colliders around the character.  The dynamics spatial hash
   * indexes every world look with exact AABBs, replacing five to six full
   * collider scans per step (RobloxHQ: 8k parts).  The pad covers one step
   * of travel, so the candidate set is a superset of a linear scan.  Falls
   * back to the full list before dynamics is up. */
  _near(k, padXZ, padY){
    const D=window.RBLXdyn;
    if (D&&D._ready&&D._neighbors){
      const px=padXZ==null?3:padXZ, py=padY==null?3:padY;
      const out=[];
      for (const o of D._neighbors({
        min:{ x:k.cx-k.ex-px, y:k.yLo-py, z:k.cz-k.ez-px },
        max:{ x:k.cx+k.ex+px, y:k.yHi+py, z:k.cz+k.ez+px },
      })) if (o.canCollide!==false) out.push(o);
      return out;
    }
    return this._colliders();
  }

  /* Classic humanoid body mass: the sum of the rig part volumes (the same
   * density scalar the assembly solver uses).  The character is kinematic,
   * but contacts with free bodies still need a mass to share momentum. */
  bodyMass(){
    let m=0;
    const parts=this.c&&this.c.parts;
    if (parts){
      for (const nm of Object.keys(parts)){
        const s=parts[nm]&&parts[nm].size;
        if (s&&isFinite(s.x)&&isFinite(s.y)&&isFinite(s.z))
          m+=Math.max(0.25, Math.abs(s.x*s.y*s.z));
      }
    }
    return m>0? m : 13;
  }
  /* Push a free assembly along the axis the humanoid walked into it.  The
   * character keeps its kinematic position (so it cannot tunnel through a
   * heavy wall), but a light brick receives the momentum-shared velocity
   * and wakes instead of behaving like an immovable collider. */
  _pushDynamic(o, axis, speed, dir){
    if (this.remote) return false;
    const D=window.RBLXdyn;
    if (!D||!D.asmMap) return false;
    const a=D.asmMap.get(o);
    if (!a||a.static||a.hinge||a.charAttach||(a.movers&&a.movers.length)) return false;
    const Ma=Math.max(0.25, a.mass||0.25);
    const Mc=this.bodyMass();
    const v0=a.vel[axis]||0;
    if ((speed-v0)*dir<=1e-6) return false;
    const share=(Mc*speed+Ma*v0)/(Mc+Ma);
    if ((share-v0)*dir>1e-6) a.vel[axis]=share;
    a.asleep=false;
    if (D.wakeAround) D.wakeAround(a);
    return true;
  }

  /* FUN_005e96b0 (Running state "ground ahead" ray): a G3D::Ray from the
   * torso, one Torso.Size.z along the move direction (:476989), at the torso
   * bottom (y - Torso.Size.y/2), pointing straight DOWN, length
   * 0.8 * Left Leg Size.y (:477019). A hit strictly below the origin makes
   * the Running state boost (see step). Rig sizes are character.rbxm's
   * (torso 2x2x1, legs 2 tall). No ladder class exists in the exe. */
  _rayBoost(want){
    const w=this.world, p=this.c.group.position;
    const l=Math.hypot(want.x,want.z);
    if (!w || !w.rayHit || l<1e-6) return false;
    const o={ x:p.x+want.x/l*1.0, y:p.y-1.0, z:p.z+want.z/l*1.0 };
    const h=w.rayHit(o, {x:0,y:-1,z:0}, 2.0*0.8);
    return !!(h && h.distance>0);
  }

  _sweep(axis, disp){
    const c=this.c, p=c.group.position;
    const myV=disp!=null? disp : (axis==='x'? this.velocity.x : this.velocity.z);
    /* No motion on this axis → no sweep. Resolving an axis the player did
     * not move along ejects the character sideways out of long walls
     * (pushing to the nearer of the two faces). */
    if (Math.abs(myV)<1e-6) return;
    const feet=p.y-3.0;
    const k=this.yawBox();
    /* the exe has no step-up: character.rbxm's legs are CanCollide=false, so
     * only the torso and above block (feet+legY). Steps are climbed by the
     * floor ray + hip spring once the torso is over them. */
    const stepBand=2.0;
    for (const o of this._near(k,4,3)){
      if (o.destroyed || !o.aabb || o.__charIgnore) continue;
      if (o.aabb.max.y - feet <= stepBand) continue;
      /* tilted (hinged/toppled) part: its fat AABB top is not a surface.
       * If the leading edge under the feet is within step reach it is a
       * ramp/ledge to climb, not a wall; otherwise it blocks horizontally. */
      if (this._tilted(o)){
        if (!this._footprintOverlap(o, k)) continue;
        const span=this._obbSupport(o, k);
        if (!span) continue;
        if (span.max <= k.yLo || span.min >= k.yHi) continue;
        let lead=this._leadSupport(o, k, this.velocity.x, this.velocity.z);
        if (lead==null){
          const cen=this._boxRaySpan(o, k.cx, k.cz);
          lead=cen? cen.max : null;
        }
        if (lead!=null && lead - feet <= stepBand+0.02) continue;
        const r=this._satPen(k, this._partBox(o));
        if (!r) continue;
        const mvx=axis==='x'?myV:0, mvz=axis==='z'?myV:0;
        if (mvx*r.ux+mvz*r.uz>=-1e-6) continue;
        this._pushDynamic(o, axis, myV, myV>0?1:-1);
        p.x+=r.ux*r.pen; p.z+=r.uz*r.pen;
        if (r.ux) this.velocity.x=0;
        if (r.uz) this.velocity.z=0;
        continue;
      }
      if (!this.boxOverlap(o, k)) continue;
      const rot=(o.cf&&o.cf.rot)||o.rot;
      if (rot){
        /* oriented collider: only accept a normal opposing the motion */
        const r=this._satPen(k, this._partBox(o));
        if (!r) continue;
        const mvx=axis==='x'?myV:0, mvz=axis==='z'?myV:0;
        if (mvx*r.ux+mvz*r.uz>=-1e-6) continue;
        this._pushDynamic(o, axis, myV, myV>0?1:-1);
        p.x+=r.ux*r.pen; p.z+=r.uz*r.pen;
        if (r.ux) this.velocity.x=0;
        if (r.uz) this.velocity.z=0;
      } else {
        const a=o.aabb;
        let push=0;
        if (myV>0){
          const d=(k.cx+k.ex)-a.min[axis];     // entered the min face
          if (d>0) push=-d;
        } else {
          const d=a.max[axis]-(k.cx-k.ex);     // entered the max face
          if (d>0) push=d;
        }
        if (push!==0){
          this._pushDynamic(o, axis, myV, myV>0?1:-1);
          p[axis]+=push;
        }
        /* top is above step-up reach ⇒ a genuine wall: stop this axis */
        this.velocity[axis]=0;
      }
    }
  }

  /* A moved dynamic assembly can enter the stationary body between those
   * bodies' steps (the character had no horizontal velocity, so _sweep
   * skipped the axis).  Resolve that overlap from the body's side and carry
   * the pusher's velocity, like the classic humanoid mass response. */
  _pushOutDynamic(){
    const D=window.RBLXdyn;
    if (!D||!D.asmMap) return;
    const p=this.c.group.position;
    for (let pass=0; pass<2; pass++){
      const k=this.yawBox();
      let best=null;
      for (const o of this._near(k,3,1)){
        if (o.destroyed||!o.aabb||o.__charIgnore) continue;
        const a=D.asmMap.get(o);
        if (!a||a.static||a.hinge||a.charAttach) continue;
        const av=a.vel||{x:0,y:0,z:0};
        if (Math.abs(av.x||0)+Math.abs(av.y||0)+Math.abs(av.z||0)<0.02) continue;
        if (o.aabb.max.y<=k.yLo+0.05 || o.aabb.min.y>=k.yHi-0.05) continue;
        const r=this._satPen(k, this._partBox(o));
        if (!r||r.pen<=0.001) continue;
        if (!best||r.pen>best.pen) best={ r, a, av };
      }
      if (!best) break;
      const pen=Math.min(best.r.pen, 2.0);
      p.x+=best.r.ux*pen;
      p.z+=best.r.uz*pen;
      const v=this.velocity;
      if (best.r.ux*best.av.x>0) v.x=best.av.x;
      if (best.r.uz*best.av.z>0) v.z=best.av.z;
    }
  }

  /* Swept head/ceiling test.  A 50-stud jump moves 0.83 studs per 60 Hz
   * tick, so checking only a thin band above the new head let the head
   * pass straight through a low roof (then the player stood on top of it).
   * Sweep the whole interval the head travelled and clamp against the
   * lowest underside in that interval. */
  _ceilingSweep(prevFeet, k, p){
    const prevHead=prevFeet+5.1;      // feet + torso 3 + head 2.1
    const head=p.y+2.1;
    let under=Infinity, hit=null;
    for (const o of this._near(k,2,6)){
      if (o.destroyed||!o.aabb||o.__charIgnore) continue;
      if (!this._sat2(k, this._partBox(o))) continue;
      let u;
      if (this._tilted(o)){
        const span=this._obbSupport(o, k);
        if (!span) continue;
        u=span.min;
      } else u=o.aabb.min.y;
      /* only surfaces the head crosses this tick, not the floor below or
       * a roof too high to reach */
      if (u < prevHead-0.06) continue;
      if (u > head+0.06) continue;
      if (u < under){ under=u; hit=o; }
    }
    if (hit && head>under){
      p.y-=head-under;
      this.velocity.y=0;
      this.jumping=false;
      return hit;
    }
    return null;
  }

  /* FUN_006110c0 floor ray: from the torso bottom (torso frame (0,-1,0)),
   * straight down, length Leg.Size.y*1.5+1 while a floor is held and
   * Leg.Size.y*1.1+1 otherwise. Returns {look, y} of the hit.
   * shortcut: the exe retries at offsets around the torso when the centre
   * ray misses (loop at :FUN_006110c0); the port samples the centre and the
   * four torso-footprint corners. */
  _floorRay(){
    const w=this.world, p=this.c.group.position;
    if (!w || !w.rayHit) return null;
    const len=2*(this._hadFloor? 1.5 : 1.1)+1;
    const yaw=this.c.group.rotation.y||0, cs=Math.cos(yaw), sn=Math.sin(yaw);
    let best=null;
    for (const [lx,lz] of [[0,0],[1,0.5],[-1,0.5],[1,-0.5],[-1,-0.5]]){
      const o={ x:p.x+lx*cs+lz*sn, y:p.y-1.0, z:p.z-lx*sn+lz*cs };
      const h=w.rayHit(o, {x:0,y:-1,z:0}, len);
      if (h && (!best || h.hit.y>best.y)) best={ look:h.look, y:h.hit.y };
      if (best && lx===0) break;          // centre hit wins, like the exe
    }
    this._hadFloor=!!best;
    return best;
  }
  /* min(floor assembly mass, body mass)/body mass: the exe scales every
   * humanoid force by the lighter of the two (FUN_005e92e0 :476846) */
  _floorMassRatio(look){
    const D=window.RBLXdyn, a=D&&D.asmMap&&D.asmMap.get(look);
    if (!a || a.static || !(a.mass>0)) return 1;
    return Math.min(1, a.mass/this.bodyMass());
  }
  _frictionOf(look){
    const f=look && look.friction;
    return (typeof f==='number' && isFinite(f))? f : 0.3;
  }
}

window.RBLXphysics = { Humanoid };
})();
