/* ============================================================
 * scriptport.js  launches a place's Scripts on the Lua VM.
 *
 * Every Script runs from its shipped Source through RBLXenv (the
 * 2007 API bridge) on the real Lua 5.1 VM (luavm.js).  There are no
 * per-game hand ports: a script the bridge cannot run reports its
 * error like the client's output window does.
 * ============================================================ */
(function(){
"use strict";

class PlaceScriptRunner {
  constructor(world, ui, character){
    this.world=world; this.ui=ui; this.character=character;
  }
  init(parsed){
    window.RBLXenv.forPlace(parsed, this.world, this.ui, this.character);
    const n=window.RBLXenv.launchPlaceScripts(err=>{
      console.warn('[scriptport] script failed: '+(err&&err.message));
    });
    console.log('[scriptport] running '+n+' script(s) from Source');
  }
  setCharacter(c){
    this.character=c;
    window.RBLXenv.setCharacter(c);
  }
  /* scripts are stepped by main.js (RBLXenv.fireStepped + sched.tick) */
  step(){}
}

window.RBLXscript={ PlaceScriptRunner };
})();
