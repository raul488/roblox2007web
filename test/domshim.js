/* Minimal XML DOMParser for node tests: just what web/js/xmlplace.js uses
 * (documentElement, children, firstChild, nodeType/nodeName/nodeValue,
 * getAttribute, querySelector(tag), textContent). */
"use strict";

const ENT={lt:'<', gt:'>', amp:'&', quot:'"', apos:"'"};
function unescape(s){
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m,e)=>{
    if (e[0]==='#') return String.fromCodePoint(e[1]==='x'? parseInt(e.slice(2),16) : parseInt(e.slice(1),10));
    return ENT[e]!==undefined? ENT[e] : m;
  });
}
class Text{
  constructor(v){ this.nodeType=3; this.nodeName='#text'; this.nodeValue=v; }
  get textContent(){ return this.nodeValue; }
}
class Element{
  constructor(name){ this.nodeType=1; this.nodeName=name; this.tagName=name; this.attrs={}; this.childNodes=[]; this.children=[]; }
  getAttribute(k){ return Object.prototype.hasOwnProperty.call(this.attrs,k)? this.attrs[k] : null; }
  get firstChild(){ return this.childNodes[0]||null; }
  get textContent(){ return this.childNodes.map(c=>c.textContent).join(''); }
  querySelector(tag){
    for (const c of this.children){
      if (c.nodeName===tag) return c;
      const d=c.querySelector(tag);
      if (d) return d;
    }
    return null;
  }
}
function parse(text){
  const doc=new Element('#document');
  const stack=[doc];
  let i=0;
  const top=()=>stack[stack.length-1];
  const addText=v=>{ if (v) top().childNodes.push(new Text(v)); };
  while (i<text.length){
    const lt=text.indexOf('<',i);
    if (lt<0){ addText(unescape(text.slice(i))); break; }
    if (lt>i) addText(unescape(text.slice(i,lt)));
    if (text.startsWith('<!--',lt)){ i=text.indexOf('-->',lt)+3; continue; }
    if (text.startsWith('<![CDATA[',lt)){
      const e=text.indexOf(']]>',lt); addText(text.slice(lt+9,e)); i=e+3; continue;
    }
    if (text[lt+1]==='?'||text[lt+1]==='!'){ i=text.indexOf('>',lt)+1; continue; }
    const gt=text.indexOf('>',lt);
    let tag=text.slice(lt+1,gt);
    if (tag[0]==='/'){ stack.pop(); i=gt+1; continue; }
    const selfClose=tag.endsWith('/');
    if (selfClose) tag=tag.slice(0,-1);
    const m=/^([^\s]+)/.exec(tag);
    const el=new Element(m[1]);
    const re=/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    let a;
    while ((a=re.exec(tag.slice(m[1].length)))) el.attrs[a[1]]=unescape(a[3]!==undefined? a[3] : a[4]);
    top().childNodes.push(el); top().children.push(el);
    if (!selfClose) stack.push(el);
    i=gt+1;
  }
  doc.documentElement=doc.children[0]||null;
  return doc;
}
class DOMParser{ parseFromString(text){ return parse(text); } }
module.exports={DOMParser};
