/* G3D 6.09 LightingParameters::setTime, as linked into Roblox.exe
 * (FUN_007379d0; version string "G3D %d.%02d",6,9 at decomp 234721).
 * The Lighting ctor builds it with physicallyCorrect=true (+0x4c) and the
 * G3D default latitude 41.7333 (float at 0x7eaa20, FUN_007386e0).
 * Ported line-for-line from GLG3Dcpp/LightingParameters.cpp, including
 * G3D's quirks (the latitude is subtracted from an Euler angle in radians,
 * and the sidereal/solar-year wraps multiply instead of subtract). */
(function(){
"use strict";
const PI=Math.PI, HOUR=3600, DAY=86400, SUNRISE=DAY/4, SUNSET=DAY*3/4, MIDNIGHT=0;
const SIDEREAL_DAY=23*HOUR+56*60+4.071;
const sunRiseAndSetTime=HOUR/2, solarYear=365.2564*DAY, halfSolarYear=182.6282;
const moonPhaseInterval=DAY*29.53;
const earthTilt=23.5*PI/180, moonTilt=5*PI/180, initialStarRot=1, initialMoonPhase=0.75;
const LATITUDE=41.7333;

const V=(x,y,z)=>[x,y,z];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const unit=a=>{ const l=Math.hypot(a[0],a[1],a[2])||1; return [a[0]/l,a[1]/l,a[2]/l]; };
const scale=(a,s)=>[a[0]*s,a[1]*s,a[2]*s];
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
/* Matrix3 as rows m[r][c] */
const mulMV=(m,v)=>[dot(m[0],v),dot(m[1],v),dot(m[2],v)];
const mulMM=(a,b)=>a.map(r=>[0,1,2].map(c=>r[0]*b[0][c]+r[1]*b[1][c]+r[2]*b[2][c]));
function fromAxisAngle(k,r){
  const c=Math.cos(r), s=Math.sin(r), o=1-c;
  return [[k[0]*k[0]*o+c, k[0]*k[1]*o-k[2]*s, k[0]*k[2]*o+k[1]*s],
          [k[0]*k[1]*o+k[2]*s, k[1]*k[1]*o+c, k[1]*k[2]*o-k[0]*s],
          [k[0]*k[2]*o-k[1]*s, k[1]*k[2]*o+k[0]*s, k[2]*k[2]*o+c]];
}
function lookAt(target, up){         /* CoordinateFrame::lookAt, origin */
  up=unit(up);
  const look=unit(target);
  if (dot(look,up)>.99){ up=[1,0,0]; if (dot(look,up)>.99) up=[0,1,0]; }
  up=unit(sub(up, scale(look, dot(look,up))));
  const z=scale(look,-1), x=unit(scale(cross(z,up),-1)), y=cross(z,x);
  return [[x[0],y[0],z[0]],[x[1],y[1],z[1]],[x[2],y[2],z[2]]];
}
function toEulerXYZ(m){
  if (m[0][2]<1){
    if (m[0][2]>-1) return [Math.atan2(-m[1][2],m[2][2]), Math.asin(m[0][2]), Math.atan2(-m[0][1],m[0][0])];
    return [-Math.atan2(m[1][0],m[1][1]), -PI/2, 0];
  }
  return [Math.atan2(m[1][0],m[1][1]), PI/2, 0];
}
function fromEulerXYZ(x,y,z){
  const cx=Math.cos(x),sx=Math.sin(x),cy=Math.cos(y),sy=Math.sin(y),cz=Math.cos(z),sz=Math.sin(z);
  const X=[[1,0,0],[0,cx,-sx],[0,sx,cx]], Y=[[cy,0,sy],[0,1,0],[-sy,0,cy]], Z=[[cz,-sz,0],[sz,cz,0],[0,0,1]];
  return mulMM(X,mulMM(Y,Z));
}
function linearSpline(x, X, Y){
  if (X.length===1 || x<X[0]) return Y[0];
  for (let i=1;i<X.length;i++) if (x<X[i]){
    const a=(X[i]-x)/(X[i]-X[i-1]);
    return [0,1,2].map(k=>Y[i][k]*(1-a)+Y[i-1][k]*a);
  }
  return Y[Y.length-1];
}
const W=s=>[s,s,s];
const dayAmbient=W(.40), dayDiffuse=W(.75);
const LIGHT_T=[MIDNIGHT,SUNRISE-HOUR,SUNRISE,SUNRISE+sunRiseAndSetTime/4,SUNRISE+sunRiseAndSetTime,SUNSET-sunRiseAndSetTime,SUNSET-sunRiseAndSetTime/2,SUNSET,SUNSET+HOUR/2,DAY];
const LIGHT_C=[W(.2),W(.1),W(0),[.6,.6,0],dayDiffuse,dayDiffuse,[.1,.1,.075],[.1,.05,.05],W(.1),W(.2)];
const AMB_C=[[0,.1,.3],[0,0,.1],W(0),W(0),dayAmbient,dayAmbient,[.5,.2,.2],[.05,.05,.1],[0,0,.1],[0,.1,.3]];
const DAMB_T=[MIDNIGHT,SUNRISE-HOUR,SUNRISE,SUNRISE+sunRiseAndSetTime/2,SUNRISE+sunRiseAndSetTime,SUNSET-sunRiseAndSetTime,SUNSET-sunRiseAndSetTime/2,SUNSET,SUNSET+HOUR/2,DAY];
const DAMB_C=[[.2,.2,.3],[.05,.06,.07],[.08,.08,.01],W(.75),W(.75),W(.35),[.5,.2,.2],[.05,.05,.1],[.06,.06,.07],[.1,.1,.17]];
const SKY_T=[MIDNIGHT,SUNRISE-HOUR,SUNRISE-HOUR/2,SUNRISE,SUNRISE+sunRiseAndSetTime,SUNSET-sunRiseAndSetTime,SUNSET,SUNSET+HOUR/3,DAY];
const SKY_C=[W(0),W(0),[.2,.15,.01],[.2,.15,.01],W(1),W(1),[.4,.2,.05],W(0),W(0)];

/* setTime(_time): _time in seconds (Roblox passes TimeOfDay seconds) */
function setTime(_time, geoLatitude, physicallyCorrect){
  if (geoLatitude==null) geoLatitude=LATITUDE;
  if (physicallyCorrect==null) physicallyCorrect=true;
  const time=_time-Math.floor(_time/DAY)*DAY;
  const starRot=initialStarRot-(2*PI*(_time-(_time*Math.floor(_time/SIDEREAL_DAY)))/SIDEREAL_DAY);
  const starVec=[Math.cos(starRot),0,Math.sin(starRot)];
  const starFrame=lookAt(starVec,[0,1,0]);
  const e=toEulerXYZ(starFrame);
  const trueStarFrame=fromEulerXYZ(e[0]-geoLatitude, e[1], e[2]);
  let sourceAngle=2*PI*time/DAY;
  const sunPosition=[Math.sin(sourceAngle),-Math.cos(sourceAngle),0];
  const moonPosition=[Math.sin(sourceAngle+PI),-Math.cos(sourceAngle+PI),0];
  const dayOfYearOffset=(_time-(_time*Math.floor(_time/solarYear)))/DAY;
  const moonPhase=Math.floor(_time/moonPhaseInterval)+initialMoonPhase;
  const latRad=geoLatitude*PI/180;
  const sunOffset=-earthTilt*Math.cos(PI*(dayOfYearOffset-halfSolarYear)/halfSolarYear)-latRad;
  const moonOffset=((-earthTilt+moonTilt)*Math.sin(moonPhase*4))-latRad;
  const curMoonPhase=moonPhase*PI*2;
  const trueSunPosition=mulMV(fromAxisAngle(cross([0,0,1],sunPosition),sunOffset),sunPosition);
  const trueMoon=[Math.sin(curMoonPhase+sourceAngle),-Math.cos(curMoonPhase+sourceAngle),0];
  const trueMoonPosition=mulMV(fromAxisAngle(cross([0,0,1],trueMoon),moonOffset),trueMoon);
  let source, lightDirection;
  if (!physicallyCorrect){
    if (sourceAngle<PI/2 || sourceAngle>3*PI/2){ source='moon'; sourceAngle+=PI; } else source='sun';
    lightDirection=[Math.sin(sourceAngle),-Math.cos(sourceAngle),0];
  } else if (trueSunPosition[1]>-.3){ source='sun'; lightDirection=trueSunPosition; }
  else { source='moon'; lightDirection=trueMoonPosition; }
  return {
    time, sunPosition, moonPosition, trueSunPosition, trueMoonPosition,
    lightDirection, source, moonPhase, starFrame, trueStarFrame, physicallyCorrect,
    lightColor:linearSpline(time,LIGHT_T,LIGHT_C),
    ambient:linearSpline(time,LIGHT_T,AMB_C),
    diffuseAmbient:linearSpline(time,DAMB_T,DAMB_C),
    skyAmbient:linearSpline(time,SKY_T,SKY_C),
    emissiveScale:[1,1,1],
  };
}

/* Sky ctor without real.str (none ships in content/sky): 3000 stars,
 * Vector3::random() rejection-sampled directions, intensity
 * uniformRandom()^2 + .3 (FUN_00736590 / FUN_00503c20). */
function makeStars(rand){
  rand=rand||Math.random;
  const dir=new Float32Array(3000*3), inten=new Float32Array(3000);
  for (let i=0;i<3000;i++){
    let x,y,z;
    do { x=rand()*2-1; y=rand()*2-1; z=rand()*2-1; } while (x*x+y*y+z*z>=1);
    const l=Math.hypot(x,y,z)||1;
    dir[i*3]=x/l; dir[i*3+1]=y/l; dir[i*3+2]=z/l;
    const u=rand(); inten[i]=u*u+.3;
  }
  return { dir, inten };
}

/* GL light list for parts (colours as [r,g,b] 0..1):
 *  FUN_004ecd30: lightArray[0] = GLight::directional(lp.lightDirection,
 *    lp.lightColor*0.9 (double 0x79edf0), specular+diffuse); ambientTop/
 *    Bottom = TopAmbientV9/BottomAmbientV9.
 *  FUN_004eb2f0: GL ambient = (Top+Bottom)/2; with renderer flag +0x71,
 *    diffuse-only lights from (-0.4,-1,0.1) with Bottom-avg and from (0,1,0)
 *    with Top-avg, at GL index 2*shadowedLights (0: replaces the sun).
 *  RenderDevice divides each colour by lightSaturation (Brightness). */
function buildLights(lp, top, bottom, lightColor, brightness, hemiFill){
  const Bn=Math.max(0.01,brightness||1), sc=(v,k)=>v.map(x=>x*k);
  const avg=[0,1,2].map(k=>(top[k]+bottom[k])/2);
  const d=lp.lightDirection, dl=Math.hypot(d[0],d[1],d[2])||1;
  const lights=[{ dir:sc(d,1/dl), color:sc(lightColor||lp.lightColor,0.9/Bn), specular:true }];
  if (hemiFill){
    let i=0;
    const Dl=Math.hypot(-0.4,-1,0.1);
    if (bottom.some((v,k)=>v!==avg[k])) lights[i++]={ dir:[-0.4/Dl,-1/Dl,0.1/Dl], color:sc(bottom.map((v,k)=>v-avg[k]),1/Bn), specular:false };
    if (top.some((v,k)=>v!==avg[k])) lights[i++]={ dir:[0,1,0], color:sc(top.map((v,k)=>v-avg[k]),1/Bn), specular:false };
  }
  return { ambient:sc(avg,1/Bn), lights };
}

const api={ setTime, makeStars, buildLights, LATITUDE };
if (typeof window!=='undefined') window.RBLXg3dLighting=api;
if (typeof module!=='undefined') module.exports=api;
})();
