// Header validation for the two bounded native exports. This does not attest
// their contents: source SHA and output SHA checks happen inside the signed app.
export function validAudio(bytes,partIndex){
 if(!(bytes instanceof ArrayBuffer)||![0,1].includes(partIndex)||bytes.byteLength<=1024||bytes.byteLength>5_500_000)return false;
 const view=new DataView(bytes),kind=p=>String.fromCharCode(...new Uint8Array(bytes,p,4));
 const boxes=(start,end)=>{
  const result=[];
  for(let p=start;p<end;){
   if(p+8>end)throw Error();
   let size=view.getUint32(p),header=8;const type=kind(p+4);
   if(size===1){
    if(p+16>end)throw Error();
    size=Number(view.getBigUint64(p+8));header=16;
   }else if(size===0&&type==='mdat')size=end-p;
   if(!Number.isSafeInteger(size)||size<header||p+size>end)throw Error();
   result.push({type,start:p+header,end:p+size});p+=size;
  }
  return result;
 };
 try{
  const top=boxes(0,bytes.byteLength);
  if(top[0]?.type!=='ftyp'||!top.some(b=>b.type==='mdat'&&b.end-b.start>1000))return false;
  const movies=top.filter(b=>b.type==='moov');if(movies.length!==1)return false;
  const headers=boxes(movies[0].start,movies[0].end).filter(b=>b.type==='mvhd');
  if(headers.length!==1)return false;
  const h=headers[0],v=view.getUint8(h.start);
  if(v!==0&&v!==1)return false;
  const off=h.start+(v===0?12:20),width=v===0?8:12;
  if(off+width>h.end)return false;
  const scale=view.getUint32(off),duration=v===0?view.getUint32(off+4):Number(view.getBigUint64(off+4));
  return scale>0&&Number.isSafeInteger(duration)&&Math.abs(duration/scale-(partIndex===0?363:33))<=.15;
 }catch{return false;}
}
