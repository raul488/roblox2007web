/* G3D 6.09 LightingParameters::setTime port (FUN_007379d0) and the
 * Sky star field (FUN_00736590). Reference values from GLG3Dcpp source. */
"use strict";
const assert=require('assert');
const L=require('../web/js/g3dlighting.js');
const near=(a,b,e)=>a.every((v,i)=>Math.abs(v-b[i])<(e||1e-3));
const noon=L.setTime(12*3600);
assert.ok(near(noon.sunPosition,[0,1,0]), 'fake sun overhead at noon');
assert.ok(near(noon.moonPosition,[0,-1,0]), 'fake moon antipode');
/* physicallyCorrect: arc tilted by earthTilt - latitude (41.7333) */
const tilt=23.5*Math.PI/180-41.7333*Math.PI/180;
assert.ok(Math.abs(Math.asin(noon.trueSunPosition[1])-(Math.PI/2+tilt))<1e-3, 'true sun noon elevation');
assert.strictEqual(noon.source,'sun');
assert.ok(near(noon.lightColor,[.75,.75,.75]) && near(noon.ambient,[.4,.4,.4]) && near(noon.skyAmbient,[1,1,1]));
const night=L.setTime(0);
assert.strictEqual(night.source,'moon');
assert.ok(near(night.lightColor,[.2,.2,.2]) && near(night.ambient,[0,.1,.3]) && near(night.skyAmbient,[0,0,0]));
assert.strictEqual(night.moonPhase,0.75);
/* spline midpoint: SUNRISE+sunRiseAndSetTime/4 .. +sunRiseAndSetTime */
const t=6*3600+450+(1350/2), m=L.setTime(t).lightColor;
assert.ok(near(m,[(.6+.75)/2,(.6+.75)/2,.75/2]), 'linearSpline');
let r=0; const seq=()=>((r=(r*1103515245+12345)%2147483648)/2147483648);
const st=L.makeStars(seq);
assert.strictEqual(st.inten.length,3000);
for (let i=0;i<3000;i++){
  assert.ok(st.inten[i]>=.3 && st.inten[i]<=1.3);
  assert.ok(Math.abs(Math.hypot(st.dir[i*3],st.dir[i*3+1],st.dir[i*3+2])-1)<1e-5);
}
console.log('ALL G3D LIGHTING TESTS PASSED');
