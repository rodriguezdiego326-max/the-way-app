// Private input via one-line stdin. No secrets written to disk, logs or command
// line, and no browser console/network logging or tracing. This adapter cannot
// run a live test until the orchestrator separately admits the exact scope.
import { chromium } from 'playwright';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const require=createRequire(import.meta.url);
const sdk=join(dirname(require.resolve('livekit-client')),'livekit-client.umd.js');
const bundle=readFileSync(sdk);
const code=(token)=>JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString('utf8'));
const uuid='[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const roomRx=new RegExp('^church-pair-'+uuid+'-'+uuid+'$');
const listenerRx=new RegExp('^listener-'+uuid+'$');
export function validateLive(cfg,now=Date.now()/1000){
 if(!cfg||typeof cfg!=='object'||Object.keys(cfg).sort().join()!=='expected_host,expected_room,peer')throw Error('scope');
 const {peer:p,expected_host:h,expected_room:r}=cfg;
 if(!p||Object.keys(p).sort().join()!=='host,identity,publisher,role,room,seconds,token'||!roomRx.test(r)
 ||!/^([a-z0-9-]+)\.livekit\.cloud$/.test(h)||p.host!==h||p.room!==r||p.role!=='listener'||!listenerRx.test(p.identity)
 ||p.publisher!=='church-pair-feed-'+r.slice(-36)||!Number.isInteger(p.seconds)||p.seconds<1||p.seconds>180
 ||typeof p.token!=='string'||p.token.length>8192||!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(p.token))throw Error('scope');
 const t=code(p.token),v=t.video;
 const issued=t.iat??t.nbf;
 const maxPeerTtl=480;
 if(t.sub!==p.identity||('identity' in t&&t.identity!==t.sub)||!Number.isInteger(t.exp)||!Number.isInteger(issued)||!Number.isInteger(t.nbf)||t.exp<=now+10||t.exp>now+maxPeerTtl||t.exp-issued>maxPeerTtl||t.exp-t.nbf>maxPeerTtl||t.exp<=issued||t.exp<=t.nbf||issued>now+3||t.nbf>now+3
 ||!v||v.room!==r||v.roomJoin!==true||v.canSubscribe!==true||v.canPublish!==false||v.canPublishData!==false||!(v.canPublishSources===undefined||Array.isArray(v.canPublishSources)&&v.canPublishSources.length===0)
 ||['roomCreate','roomList','roomAdmin','roomRecord','ingressAdmin','recorder','agent','hidden'].some(k=>v[k]!==undefined&&v[k]!==false)
 ||Object.keys(v).some(k=>!['room','roomJoin','canSubscribe','canPublish','canPublishData','canPublishSources','roomCreate','roomList','roomAdmin','roomRecord','ingressAdmin','recorder','agent','hidden'].includes(k))
 ||Object.keys(t).some(k=>!['iss','sub','identity','iat','nbf','exp','jti','video','name','metadata','attributes'].includes(k)))throw Error('scope');
 return {url:'wss://'+h,token:p.token,expiry:t.exp};
}
export async function browserConnect({url,token,expiry,fixtureStatus=null,fixtureBody='requested room does not exist',executablePath='/tmp/chromium'}){
 const fixture=fixtureStatus!==null;
 if(fixture&& ![401,403,404,500].includes(fixtureStatus))throw Error('fixture status');
 // Local fixture only returns controlled, synthetic signaling errors. In live
 // mode this origin serves only the exact pinned UMD artifact and empty page.
 let validates=0,upgrades=0,started=false;const sockets=new Set();
 const server=createServer((req,res)=>{
  const path=new URL(req.url,'http://127.0.0.1').pathname;
  if(path==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><html><head><script src="/sdk.js"></script></head><body></body></html>');return}
  if(path==='/sdk.js'){res.setHeader('Content-Type','application/javascript');res.end(bundle);return}
  if(fixture&&path.endsWith('/validate')){validates++;res.writeHead(fixtureStatus,{'Content-Type':'text/plain'});res.end(fixtureBody);return}
  res.writeHead(404);res.end();
 });
 server.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket))});
 server.on('upgrade',(req,socket)=>{if(fixture){upgrades++;socket.end('HTTP/1.1 '+fixtureStatus+' Fixture\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')}else socket.destroy()});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve)});started=true;
 const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
  browser=await chromium.launch({executablePath,headless:true,timeout:10000,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run','--no-default-browser-check']});
  const context=await browser.newContext({serviceWorkers:'block',acceptDownloads:false,permissions:[]});
  const page=await context.newPage();
  // All HTTP(S) requests except loopback assets and the exact provider
  // hostname are refused. The SDK's WebSocket URL starts at that host.
  const providerHost=fixture?null:new URL(url).hostname;
  await context.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin===origin&&(fixture||['/','/sdk.js'].includes(u.pathname)))return route.continue();
    if(!fixture&&u.protocol==='https:'&&u.hostname===providerHost)return route.continue();
    return route.abort();
  });
  await context.routeWebSocket('**/*',ws=>{
    const u=new URL(ws.url());
    if((fixture&&u.hostname==='127.0.0.1'&&u.port===String(server.address().port))||(!fixture&&u.protocol==='wss:'&&u.hostname===providerHost))return ws.connectToServer();
    return ws.close();
  });
  await page.goto(origin,{waitUntil:'load',timeout:10000});
  const result=await page.evaluate(async ({url,token,expiry})=>{
   const sdk=window.LivekitClient;
   if(!sdk||!sdk.Room||!sdk.ConnectionError||!sdk.ConnectionErrorReason)return {event:'error'};
   if(typeof sdk.setLogLevel==='function')sdk.setLogLevel('silent');
   const stillValid=()=>Number.isInteger(expiry)&&expiry>Date.now()/1000+5;
   const room=new sdk.Room({adaptiveStream:false,dynacast:false});
   let definitive=false,connected=false;
   try{
    await Promise.race([room.connect(url,token,{autoSubscribe:false,maxRetries:0,websocketTimeout:5000}),new Promise((_,reject)=>setTimeout(()=>reject(Error('bounded timeout')),12000))]);
    connected=true;
   }catch(e){
    definitive=stillValid()&&e instanceof sdk.ConnectionError&&
       e.reason===sdk.ConnectionErrorReason.NotAllowed&&e.status===401;
    // 404 missing room and 403 (may be region pinning) are NOT proof of revocation.
    // Typed authorization denial is only one required condition; the final
    // gate also requires provider revocation and no-join readbacks.
   }finally{try{await Promise.race([room.disconnect(),new Promise(resolve=>setTimeout(resolve,1500))])}catch{}}
   return {event:'rejected',token_still_valid:stillValid(),definitive_rejection:definitive,connected};
  },{url:fixture?origin.replace('http:','ws:'):url,token,expiry});
  await context.close();
  if(fixture)return {...result,fixture_validations:validates,fixture_upgrades:upgrades};
  return result;
 }finally{if(browser)await Promise.race([browser.close(),new Promise(resolve=>setTimeout(resolve,2500))]);for(const socket of sockets)socket.destroy();if(started)await new Promise(resolve=>server.close(resolve))}
}
if(process.argv[1]&&process.argv[1].endsWith('/reconnect-browser.mjs')){
 try{
  const chunks=[];let size=0;
  for await(const b of process.stdin){size+=b.length;if(size>32768)throw Error('limit');chunks.push(b)}
  const conf=validateLive(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  const result=await browserConnect(conf);console.log(JSON.stringify(result));if(result.event!=='rejected')process.exitCode=2;
 }catch{console.log('{"event":"error"}');process.exitCode=2}
}
