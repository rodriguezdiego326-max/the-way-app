// Disposable synthetic-audio test. Never attaches to an existing church room.
import { AccessToken, IngressInput, LiveKitAPI } from "npm:livekit-server-sdk@2.20.0";

const translationSmoke=Deno.env.get("SMOKE_TRANSLATION")==="1";
const uuid=crypto.randomUUID();
const roomName="solapath-gateway-smoke-"+uuid;
const identity="solapath-gateway-fixture-"+uuid;
const ingressName="SOLAPATH disposable gateway smoke "+uuid;
const container="solapath-gateway-smoke-"+uuid;
const key=crypto.randomUUID()+crypto.randomUUID();
const allowedHost="solapath-kd4eoy2g.rtmp.livekit.cloud";
const pause=(ms:number)=>new Promise(r=>setTimeout(r,ms));
let dispatchId:string|undefined;
let stage="credentials",api:LiveKitAPI|undefined,tmp:string|undefined,createdId:string|undefined,publisher:Deno.ChildProcess|undefined,attemptedCreate=false,containerStarted=false,passed=false,cleanupPassed=true;
const quiet=async(cmd:string,args:string[])=>{
  const result=await new Deno.Command(cmd,{args,stdout:"null",stderr:"null"}).output();
  return result.success;
};
const ascii=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
try{
 const url=Deno.env.get("LIVEKIT_URL")??"",apiKey=Deno.env.get("LIVEKIT_API_KEY")??"",secret=Deno.env.get("LIVEKIT_API_SECRET")??"";
 const host=new URL(url.replace(/^wss:/i,"https:"));
 if(host.protocol!=="https:"||host.hostname!=="solapath-kd4eoy2g.livekit.cloud"||host.username||host.password||host.port||host.search||host.hash||!apiKey||!secret)throw Error("invalid_config");
 api=new LiveKitAPI({host:host.origin,apiKey,secret,requestTimeout:12});
 stage="isolated_ingress";
 attemptedCreate=true;
 const ingress=await api.ingress.createIngress(IngressInput.RTMP_INPUT,{name:ingressName,roomName,participantIdentity:identity,participantName:"Synthetic audio fixture",enableTranscoding:true});
 createdId=ingress.ingressId;
 if(!createdId||ingress.roomName!==roomName||ingress.participantIdentity!==identity||!ingress.url||!ingress.streamKey)throw Error("invalid_ingress");
 const target=new URL(ingress.url.replace(/\/$/,"")+"/"+ingress.streamKey);
 if(target.protocol!=="rtmps:"||target.hostname!==allowedHost||target.username||target.password||target.search||target.hash||!["","443","1936","1937"].includes(target.port))throw Error("unexpected_ingress_target");
 console.log("PASS: disposable isolated RTMPS ingress created");
 stage="private_gateway";
 tmp=await Deno.makeTempDir({prefix:"solapath-gateway-fixture-"});
 const pepper=crypto.getRandomValues(new Uint8Array(32));
 const hmac=await crypto.subtle.importKey("raw",pepper,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const digest=ascii(await crypto.subtle.sign("HMAC",hmac,new TextEncoder().encode(uuid+":"+key)));
 await Deno.writeFile(tmp+"/pepper",pepper,{mode:0o600,createNew:true});
 await Deno.writeTextFile(tmp+"/registry.json",JSON.stringify({[uuid]:{enabled:true,key_digest:digest,target:target.href}}),{mode:0o600,createNew:true});
 const original=await Deno.readTextFile("encoder-gateway/mediamtx.yml");
 const config=original.replace("rtmpEncryption: strict",'rtmpEncryption: "no"').replace("rtmpsAddress: :1936","rtmpsAddress: :1936\nrtmpAddress: 127.0.0.1:1935");
 if(!config.includes("rtmpAddress: 127.0.0.1:1935"))throw Error("unsafe_fixture_binding");
 await Deno.writeTextFile(tmp+"/test.yml",config,{mode:0o600,createNew:true});
 const getId=async(flag:string)=>new TextDecoder().decode((await new Deno.Command("id",{args:[flag],stdout:"piped",stderr:"null"}).output()).stdout).trim();
 const uid=await getId("-u"),gid=await getId("-g");
 if(!/^\d+$/.test(uid)||!/^\d+$/.test(gid))throw Error("uid");
 containerStarted=true;
 if(!await quiet("docker",["run","-d","--name",container,"--network","host","--user",uid+":"+gid,"--read-only","--cap-drop","ALL","--security-opt","no-new-privileges","-v",tmp+":/run/gateway:ro","-e","GATEWAY_LOCAL_TEST=0","-e","GATEWAY_ENABLE_CONTROL=0","-e","GATEWAY_LIVEKIT_HOST="+allowedHost,"solapath-gateway-cloud-ci","serve","--config","/run/gateway/test.yml"]))throw Error("gateway_start_failed");
 for(const port of [1935,9091]){
  let ready=false;
  for(let i=0;i<30;i++){try{const c=await Deno.connect({hostname:"127.0.0.1",port});c.close();ready=true;break;}catch{await pause(300);}}
  if(!ready)throw Error("gateway_port_unready");
 }
 const base="rtmp://127.0.0.1:1935/live/"+uuid+"/";
 stage="wrong_key";
 await quiet("ffmpeg",["-nostdin","-loglevel","error","-re","-f","lavfi","-i","sine=frequency=440","-t","3","-c:a","aac","-f","flv",base+"fixture-wrong-key-"+uuid]);
 await pause(1000);
 const wrong=(await api.ingress.listIngress({ingressId:createdId}))[0];
 if(!wrong||wrong.state?.status===2)throw Error("unexpected_publication");
 console.log("PASS: incorrect fixture key did not publish to disposable cloud ingress");
 stage="cloud_audio_track";
 const audioArgs=translationSmoke?["-stream_loop","-1","-re","-i",tmp+"/speech.wav"]:["-re","-f","lavfi","-i","sine=frequency=440:sample_rate=48000"];
 if(translationSmoke){
  if(!await quiet("espeak-ng",["-v","en-us","-s","135","-w",tmp+"/speech.wav","The Lord is my shepherd. I shall not want. We give thanks for his mercy and love."]))throw Error("fixture_speech_failed");
 }
 publisher=new Deno.Command("ffmpeg",{args:["-nostdin","-hide_banner","-loglevel","error",...audioArgs,"-re","-f","lavfi","-i","color=c=black:s=160x120:r=10","-t",translationSmoke?"150":"85","-c:a","aac","-c:v","libx264","-preset","ultrafast","-tune","zerolatency","-g","10","-f","flv",base+key],stdout:"null",stderr:"null"}).spawn();
 let active=false;
 const deadline=Date.now()+60000;
 while(Date.now()<deadline){
  const i=(await api.ingress.listIngress({ingressId:createdId}))[0];
  if(!i||i.roomName!==roomName||i.participantIdentity!==identity)throw Error("unexpected_ingress");
  if(i.state?.status===2){
   const p=(await api.room.listParticipants(roomName)).find(p=>p.identity===identity);
   if(p?.tracks.some(t=>t.type===1))throw Error("unexpected_video");
   if(p?.tracks.some(t=>t.type===0&&t.muted!==true)){active=true;break;}
  }
  await pause(2000);
 }
 if(!active)throw Error("audio_track_not_seen");
 console.log("PASS: gateway forwarded audio-only track to real isolated LiveKit RTMPS ingress");
 if(translationSmoke){
  stage="translation_agent_dispatch";
  const dispatch=await api.agentDispatch.createDispatch(roomName,"solapath-sermon-translator",{metadata:JSON.stringify({churchId:uuid,sourceLanguage:"en",targetLanguage:"es",sourceParticipantIdentity:identity})});
  dispatchId=dispatch.id;
  if(!dispatchId)throw Error("dispatch_failed");
  console.log("PASS: translator dispatched only to disposable synthetic speech room");
 }
 stage=translationSmoke?"translation_output":"decoded_audio";
 const access=new AccessToken(apiKey,secret,{identity:"solapath-fixture-listener-"+uuid,ttl:"3m"});
 access.addGrant({roomJoin:true,room:roomName,canSubscribe:true,canPublish:false,canPublishData:false});
 const token=await access.toJwt();
 const result=await new Deno.Command("python",{args:[translationSmoke?"encoder-gateway/livekit_translation_smoke_listener.py":"encoder-gateway/livekit_smoke_listener.py"],clearEnv:true,env:{PATH:Deno.env.get("PATH")??"/usr/bin:/bin",HOME:Deno.env.get("HOME")??"/tmp",LIVEKIT_URL:url,PROBE_TOKEN:token,PROBE_IDENTITY:identity},stdout:"piped",stderr:"null"}).output();
 if(translationSmoke){
  // Never print arbitrary library output or transcript content.
  const known=new Set(["PASS: synthetic source audio received","PASS: translated agent audio received","PASS: original caption stream received","PASS: translated caption stream received","PASS: Spanish fixture vocabulary detected","FAIL: translation output incomplete"]);
  for(const line of new TextDecoder().decode(result.stdout).split("\n"))if(known.has(line))console.log(line);
 }
 if(!result.success)throw Error("decoded_audio_or_translation_unverified");
 console.log(translationSmoke?"PASS: isolated speech translation audio and caption smoke":"PASS: subscribe-only synthetic listener decoded non-silent audio samples");
 passed=true;
}catch{
 console.error("FAIL: isolated LiveKit smoke stage ["+stage+"]");
}finally{
 if(publisher){try{publisher.kill("SIGTERM");}catch{}try{await publisher.status;}catch{}}
 if(containerStarted){try{await quiet("docker",["rm","-f",container]);}catch{cleanupPassed=false;}}
 if(api&&attemptedCreate){
  try{
   if(dispatchId){
    const dispatches=await api.agentDispatch.listDispatch(roomName);
    if(dispatches.some(d=>d.id===dispatchId))await api.agentDispatch.deleteDispatch(dispatchId,roomName);
   }
   const ingresses=await api.ingress.listIngress({roomName});
   for(const i of ingresses){
    if(i.roomName===roomName&&i.participantIdentity===identity&&(i.ingressId===createdId||i.name===ingressName))await api.ingress.deleteIngress(i.ingressId);
   }
   const remaining=await api.ingress.listIngress({roomName});
   if(remaining.some(i=>i.roomName===roomName))cleanupPassed=false;
   const rooms=await api.room.listRooms([roomName]);
   if(rooms.some(r=>r.name===roomName))await api.room.deleteRoom(roomName);
   if((await api.room.listRooms([roomName])).some(r=>r.name===roomName))cleanupPassed=false;
  }catch{cleanupPassed=false;}
 }
 if(tmp){try{await Deno.remove(tmp,{recursive:true});}catch{cleanupPassed=false;}}
 if(cleanupPassed)console.log("PASS: disposable ingress, room, process and temporary credentials cleaned up or not created");
 else console.error("FAIL: isolated smoke cleanup not fully verified; inspect only the unique fixture room");
}
if(!passed||!cleanupPassed)Deno.exit(1);
