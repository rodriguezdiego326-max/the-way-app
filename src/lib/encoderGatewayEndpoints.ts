/** Both endpoints come from trusted build configuration, not user input. */
export function encoderGatewayEndpoints(enabled:unknown,api:unknown,media:unknown):{origin:string;mediaBase:string}|null {
 if(enabled!=='true'||typeof api!=='string'||typeof media!=='string')return null;
 try {
  const a=new URL(api),m=new URL(media);
  const hostname=(host:string)=>/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)&&!/^(\d+\.)+\d+$/.test(host)&&!host.endsWith('.local')&&!host.endsWith('.internal');
  if(a.protocol!=='https:'||a.username||a.password||a.port||a.pathname!=='/'||a.search||a.hash||!hostname(a.hostname))return null;
  if(m.protocol!=='rtmps:'||m.username||m.password||!hostname(m.hostname)||!m.port||!/^[1-9]\d{0,4}$/.test(m.port)||Number(m.port)>65535||m.pathname!=='/live'||m.search||m.hash)return null;
  return {origin:a.origin,mediaBase:'rtmps://'+m.hostname+':'+m.port+'/live'};
 }catch{return null;}
}
export function expectedReceivingUrl(mediaBase:string,churchId:string):string|null {
 return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(churchId)?mediaBase+'/'+churchId:null;
}
