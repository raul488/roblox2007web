/* ============================================================
 * ui.js  the 2007 client chrome.
 * Office2007Blue-era skin: chat window ("To chat click here or
 * press / key"), green Health bar, center Message instance overlay
 * (used by the Regenerate scripts), bottom tool bar (1..0) with the
 * classic rbxasset icons, notifications, File/Tools/Help menus.
 * ============================================================ */
(function(){
"use strict";

class UI {
  constructor(){
    this.$msgs=document.getElementById('notif');
    this.$chatPanel=document.getElementById('chatPanel');
    this.$messageBox=document.getElementById('messageBox');
    this.$hintBox=document.getElementById('hintBox');
    this.$chatList=document.getElementById('chatLog');
    this.$chatInput=document.getElementById('chatInput');
    this.$hotbar=document.getElementById('hotbar');
    this.$healthHud=document.getElementById('healthHud');
    this.$healthFill=document.getElementById('healthFill');
    this.tools=[];
    this.selected=-1;
    this.onSelectTool=null;
    this._mtHide=null;
  }

  /* chat/name colors from the exe getters (FUN_00500770 red,
   * FUN_005007a0 green, FUN_005007d0 blue, FUN_00500800 violet,
   * FUN_00500840 yellow, FUN_00500870 orange) plus the message-class
   * switch FUN_005b8060: 1=blue system, 2=red warn, 6=yellow tip. */
  /* Player-name palette FUN_00606840, indexed by FUN_00618530 & 7 */
  static PALETTE=['#ad2323','#2a4bd7','#1d6914','#8126c0','#ff9233','#ffee33','#ffcdf3','#e9debb'];
  /* FUN_006184d0: RSHash over the name bytes, masked to 31 bits */
  static nameHash(s){
    let h=0, a=63689;
    for (const c of new TextEncoder().encode(String(s))){ h=(Math.imul(h,a)+c)>>>0; a=Math.imul(a,378551)>>>0; }
    return h&0x7fffffff;
  }
  playerColor(who){ return UI.PALETTE[UI.nameHash(who)&7]; }
  chat(msg, who, color){
    const line=document.createElement('div');
    line.className='chatLine';
    if (who){
      const b=document.createElement('b');
      b.style.color=color||this.playerColor(who);
      b.textContent=who+':';
      line.appendChild(b);
      const t=document.createElement('span');
      t.textContent=msg; t.style.color='#e2e2e2';
      line.appendChild(t);
    } else {
      line.textContent=msg;
      line.style.color=color||'#b2b2b2';            // default class = gray (0.7,0.7,0.7)
    }
    this.$chatList.appendChild(line);
    /* the 2007 fold keeps six messages (each 14px on the 84px log) */
    while (this.$chatList.children.length>6) this.$chatList.removeChild(this.$chatList.firstChild);
    /* appended lines go below the fold (the log has max-height and hidden
     * overflow), so without pinning the scroll the newest message stayed
     * invisible until enough spam pushed the list up */
    this.$chatList.scrollTop=this.$chatList.scrollHeight;
  }

  /* the native ChatEnter prompt stays visible above the backpack strip;
   * clicking the fold or "/" focuses it.  Enter/Escape only clear/blur. */
  showChatInput(){
    if (this.$chatInput){ try { this.$chatInput.focus(); } catch(_){} }
  }
  hideChatInput(){
    if (this.$chatInput){ try { this.$chatInput.blur(); } catch(_){} }
  }

  /* Message: FUN_005ddca0 fills the viewport with a 50% grey sheet and
   * centres white regular-Comic text.  An empty Text draws nothing. */
  showSystemMessage(text){
    if (!text){ this.hideSystemMessage(); return; }
    this.$messageBox.textContent=text;
    this.$messageBox.style.display='flex';
    this.$messageBox.style.opacity='1';
    clearTimeout(this._mtHide);
  }
  hideSystemMessage(){
    this.$messageBox.style.opacity='0';
    clearTimeout(this._mtHide);
    this._mtHide=setTimeout(()=>{ this.$messageBox.style.display='none'; }, 350);
  }

  /* Hint: FUN_005ddff0 draws a full-width black bar along the bottom of
   * the viewport.  The bar stays visible while the Hint exists, even with
   * empty Text (the client only hides it when the instance leaves). */
  showHint(text){
    if (!this.$hintBox) return;
    this.$hintBox.textContent=text||'';
    this.$hintBox.style.display='block';
  }
  hideHint(){
    if (this.$hintBox) this.$hintBox.style.display='none';
  }

  notify(text){
    const div=document.createElement('div');
    div.className='noti';
    div.textContent=text;
    this.$msgs.appendChild(div);
    setTimeout(()=>{ div.style.opacity='0'; setTimeout(()=>div.remove(), 600); }, 3200);
  }

  /* Join-time performance warning.  A place's Workspace part total comes
   * from world.build(); the threshold is the browser port's join budget,
   * not an engine constant (see AGENTS.md).  Shipped places below it:
   * Crossroads ~1.7k, HappyHome ~2.0k; at/above it: Haunted Mansion ~2.7k,
   * RobloxHQ ~8.1k.  The banner follows the classic hint styling and can
   * be dismissed with a click (index.html onclick). */
  showPerfWarning(text){
    const el=document.getElementById('perfWarn');
    if (!el) return;
    this.hidePerfWarning();
    el.textContent=text||'';
    el.style.display='block';
    el.style.opacity='1';
    this._perfTimers=[setTimeout(()=>{
      el.style.opacity='0';
      this._perfTimers.push(setTimeout(()=>{ el.style.display='none'; },500));
    },8000)];
  }
  hidePerfWarning(){
    for (const t of this._perfTimers||[]) clearTimeout(t);
    this._perfTimers=[];
    const el=document.getElementById('perfWarn');
    if (el){ el.style.display='none'; el.style.opacity='1'; }
  }
  warnIfHighPartCount(parts){
    const n=Number(parts)||0;
    if (n<UI.PERF_WARN_PARTS) return false;
    this.showPerfWarning('High part count ('+n+' parts)! Performance may be slow on older devices!');
    return true;
  }

  /* 2007 HealthHud (FUN_0060d5f0): a 10x100 vertical bar that drains from
   * the top (red lost portion over the green fill), with the blue "Health"
   * caption below it.  `percent` is Health/MaxHealth (0..1). */
  health(percent){
    const p=Math.max(0, Math.min(1, Number(percent)||0));
    if (this.$healthFill) this.$healthFill.style.height=(p*100)+'%';
    if (this.$healthHud && this.$healthHud.setAttribute)
      this.$healthHud.setAttribute('aria-valuenow', String(Math.round(p*100)));
    /* FUN_0060d5f0 resizes every frame from the viewport height:
     * bar h = viewH*0.125, w = h*0.1, caption = round(h*0.18).
     * The CSS 10x100 / 18px are the 800px-tall values. */
    const vh=(typeof window!=='undefined' && window.innerHeight)||800;
    if (vh!==this._hudVH && typeof document!=='undefined' && document.getElementById){
      this._hudVH=vh;
      const h=vh*0.125, bar=document.getElementById('healthBar'), lab=document.getElementById('healthLabel');
      if (bar){ bar.style.height=h+'px'; bar.style.width=(h*0.1)+'px'; }
      if (this.$healthHud) this.$healthHud.style.width=(h*0.1)+'px';
      if (lab) lab.style.fontSize=Math.round(h*0.18)+'px';
    }
  }

  setTools(list){
    this.$hotbar.innerHTML='';
    this.tools=list;
    this.selected=-1;
    let n=1;
    for (const t of list){
      const slot=document.createElement('div');
      slot.className='tool';
      if (t.icon){
        const img=document.createElement('img');
        img.src=window.RBLXxml.assetMap(t.icon)||'content/textures/GameTool.png';
        img.title=t.name;
        slot.appendChild(img);
      } else {
        /* BackpackItem without a loadable TextureId: the client falls back
         * to drawing the item's Name in the slot (FUN_005e8100). */
        const label=document.createElement('b');
        label.className='toolName';
        label.textContent=t.name;
        /* FUN_005e8100: BinType 1/3 use the grey getter (0.7), BinType 2
         * uses the yellow getter (1,1,0); every other bin keeps the
         * widget's default text colour (black). */
        if (t.binType===1||t.binType===3) label.style.color='#b3b3b3';
        else if (t.binType===2) label.style.color='#ffff00';
        slot.appendChild(label);
      }
      const k=document.createElement('span');
      k.textContent=(n<=9)? String(n) : '0';
      slot.appendChild(k);
      slot.title=t.name;
      const idx=n-1;
      slot.onclick=()=>this.selectTool(idx);
      this.$hotbar.appendChild(slot);
      n++;
    }
  }

  clearToolSelection(){
    this.selected=-1;
    if (!this.$hotbar) return;
    const slots=this.$hotbar.querySelectorAll('.tool');
    for (const s of slots) s.classList.remove('active');
  }

  selectTool(i){
    if (!this.tools.length || i<0 || i>=this.tools.length) return;
    const slots=this.$hotbar.querySelectorAll('.tool');
    if (this.selected===i){
      this.selected=-1;
      slots[i] && slots[i].classList.remove('active');
      this.onSelectTool && this.onSelectTool(i, null);      // unequip
      window.Sounds.sound('switch.wav', {volume:0.35});
    } else {
      if (this.selected>=0 && slots[this.selected]) slots[this.selected].classList.remove('active');
      this.selected=i;
      slots[i] && slots[i].classList.add('active');
      this.onSelectTool && this.onSelectTool(i, this.tools[i]);
      window.Sounds.sound('switch.wav', {volume:0.35});
    }
  }

  /* Player List roster (solo or relay).  Drawn by renderPlayerList. */
  setPlayers(list){
    this._players=(list||[]).map(p=>({ name:String(p.name||'Player'), host:!!p.host }));
    this.renderPlayerList(true);
  }

  /* leaderstats columns (FUN_0060bd00 looks up each Player's "leaderstats")
   * shortcut: column order = first appearance across players; the exe's
   * record merge order was not traced. */
  _leaderstats(){
    const out={ cols:[], vals:{} };
    const E=window.RBLXenv, pl=E&&E.state&&E.state.playersInst;
    if (!pl) return out;
    for (const p of pl.children||[]){
      const ls=(p.children||[]).find(c=>c.props&&c.props.Name==='leaderstats');
      if (!ls) continue;
      const vals=[];
      for (const v of ls.children||[]){
        if (!v.props) continue;
        let i=out.cols.indexOf(v.props.Name);
        if (i<0){ i=out.cols.length; out.cols.push(v.props.Name); }
        vals[i]=v.props.Value;
      }
      out.vals[p.props&&p.props.Name]=vals;
    }
    return out;
  }

  /* ScoreHud draw FUN_0060c210: line = 14*viewW/1024 (also the text
   * size); width = 0.33*viewW, halved with only the name column;
   * height = (rows+2.5)*line; header row at the top, players from 2 lines
   * down; column 0 at the left edge, column i>0 at W/2+(i-1)*(W/2)/cols.
   * Names use the hashed palette, everything else is white. */
  renderPlayerList(force){
    const box=document.getElementById('playerList');
    if (!box) return;
    const rows=this._players||[];
    const st=this._leaderstats();
    const vw=window.innerWidth||1024;
    const key=JSON.stringify([rows, st, vw]);
    if (!force && key===this._plKey) return;
    this._plKey=key;
    const line=vw*14/1024, cols=1+st.cols.length;
    const W=vw*0.33*(cols===1? 0.5 : 1);
    box.style.width=W+'px';
    box.style.height=(rows.length+2.5)*line+'px';
    box.style.fontSize=line+'px';
    box.style.lineHeight=line+'px';
    box.textContent='';
    const put=(txt,col,row,color)=>{
      const s=document.createElement('span');
      s.className=row<0? 'plhead' : 'plrow';
      s.textContent=txt;
      s.style.left=(col===0? 0 : W/2+(col-1)*(W/2)/cols)+'px';
      s.style.top=(row<0? 0 : (2+row)*line)+'px';
      s.style.color=color;
      if (row>=0 && col===0 && rows[row].host) s.title='Host';
      box.appendChild(s);
    };
    put('Player List',0,-1,'#ffffff');
    st.cols.forEach((c,i)=>put(String(c),i+1,-1,'#ffffff'));
    rows.forEach((p,r)=>{
      put(p.name,0,r,this.playerColor(p.name));
      const v=st.vals[p.name]||[];
      st.cols.forEach((c,i)=>put(v[i]==null? '' : String(v[i]),i+1,r,'#ffffff'));
    });
  }

  /* HUD visibility for the join flow */
  showInGameHUD(){
    document.getElementById('menubar').style.display='flex';
    document.getElementById('playerList').style.display='block';
    document.getElementById('chatPanel').style.display='block';
    this.$hotbar.style.display='flex';
    const cc=document.getElementById('cameraControls');
    if (cc) cc.style.display='grid';
    const rb=document.getElementById('reportBtn');
    if (rb) rb.style.display='block';
    if (this.$healthHud) this.$healthHud.style.display='flex';
    const tags=document.getElementById('tagLayer');
    if (tags) tags.style.display='block';
  }
  hideInGameHUD(){
    this.hideChatInput();
    if (window.RBLXsafechat) window.RBLXsafechat.close();
    document.getElementById('menubar').style.display='none';
    document.getElementById('playerList').style.display='none';
    document.getElementById('chatPanel').style.display='none';
    this.$hotbar.style.display='none';
    const cc=document.getElementById('cameraControls');
    if (cc) cc.style.display='none';
    const rb=document.getElementById('reportBtn');
    if (rb) rb.style.display='none';
    if (this.$healthHud) this.$healthHud.style.display='none';
    const tags=document.getElementById('tagLayer');
    if (tags) tags.style.display='none';
  }
}

window.RBLXui=UI;
/* Workspace part count at which joining shows the performance warning.
 * 2500 sits above the shipped places that join cleanly in the browser
 * (Crossroads 1679, HappyHome 1964) and catches the heavy ones
 * (Haunted Mansion 2731, RobloxHQ 8077).  This is a browser-port budget,
 * not a 2007 engine constant. */
UI.PERF_WARN_PARTS=2500;
})();
