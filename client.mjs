// Invoked inside the dedicated Storage container only. No public routes.
// Request/response JSON passed to controller via private pipes, never logs.
import {readFileSync} from 'node:fs';
import {isIP} from 'node:net';
const ip=process.argv[2],privateIP=isIP(ip)===4&&(/^10\./.test(ip)||/^192\.168\./.test(ip)||/^172\.(1[6-9]|2[0-9]|3[01])\./.test(ip));
try{
 if(!privateIP)throw Error();
 const a=JSON.parse(readFileSync(0,'utf8'));
 const base=a.base==='auth'?'http://'+ip+':9999':a.base==='storage'?'http://127.0.0.1:5000':null;
 if(!base||!/^\/[a-zA-Z0-9/_?=.%&-]+$/.test(a.route)||a.route.startsWith('//')||a.route.includes('..')||!['GET','POST','DELETE','PUT'].includes(a.method))throw Error();
 const headers={Accept:'application/json'};
 if(a.token)headers.Authorization='Bearer '+a.token;
 if(a.body!==undefined)headers['Content-Type']=a.mime??'application/json';
 const r=await fetch(base+a.route,{method:a.method,headers,body:a.body===undefined?undefined:a.mime==='audio/mp4'?Buffer.from(a.body,'base64'):JSON.stringify(a.body),redirect:'error',signal:AbortSignal.timeout(18000)});
 process.stdout.write(JSON.stringify({status:r.status,bytes:Buffer.from(await r.arrayBuffer()).toString('base64')}));
}catch{process.exitCode=1;}
