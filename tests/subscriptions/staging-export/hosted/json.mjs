// Reject ambiguous duplicate keys, invalid UTF-8/JSON (caller decoding), and deep input.
// Diagnostics never include source text. JSON.parse supplies the final values.
import {requireThat} from './model.mjs';
export function strictJson(text){
  let at=0,nodes=0;
  const need=ok=>requireThat(ok,'response_invalid');
  const ws=()=>{while(/[\x20\t\n\r]/.test(text[at]??'!'))at++;};
  const string=()=>{need(text[at]==='"');const start=at++;let ended=false;
    while(at<text.length){const c=text[at++];if(c==='\\'){at++;continue;}if(c==='"'){ended=true;break;}}
    need(ended);return JSON.parse(text.slice(start,at));};
  function value(depth){
    need(depth<=64&&++nodes<=100000);ws();const c=text[at];
    if(c==='"'){string();return;}
    if(c==='{'||c==='['){const object=c==='{',end=object?'}':']',seen=new Set();at++;ws();if(text[at]===end){at++;return;}
      while(true){ws();if(object){const key=string();need(!seen.has(key));seen.add(key);ws();need(text[at++]===':');}
        value(depth+1);ws();if(text[at]===end){at++;return;}need(text[at++ ]===',');}
    }
    const m=/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(at));need(m);at+=m[0].length;
    if(!['true','false','null'].includes(m[0]))need(Number.isFinite(Number(m[0])));
  }
  try{need(typeof text==='string');value(0);ws();need(at===text.length);return JSON.parse(text);}
  catch{requireThat(false,'response_invalid');}
}
