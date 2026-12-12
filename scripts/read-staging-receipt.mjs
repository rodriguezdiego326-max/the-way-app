// Local evidence input only. This does not authenticate an artifact's origin.
import {closeSync,constants,fstatSync,lstatSync,openSync,readSync} from 'node:fs';

export function readStagingReceipt(path,maxBytes){
 let fd;
 try{
  if(typeof path!=='string'||!path||!Number.isSafeInteger(maxBytes)||maxBytes<1||maxBytes>65536)
   throw new Error('invalid');
  const before=lstatSync(path);
  if(!before.isFile()||before.size<1||before.size>maxBytes)throw new Error('invalid');
  fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0));
  const opened=fstatSync(fd);
  if(!opened.isFile()||opened.dev!==before.dev||opened.ino!==before.ino||opened.size!==before.size)
   throw new Error('invalid');
  const bytes=Buffer.alloc(maxBytes+1);
  let used=0;
  while(used<bytes.length){
   const count=readSync(fd,bytes,used,bytes.length-used,null);
   if(count===0)break;
   used+=count;
  }
  const after=fstatSync(fd);
  if(used<1||used>maxBytes||used!==opened.size||after.size!==opened.size||after.mtimeMs!==opened.mtimeMs)
   throw new Error('invalid');
  // Preserve a BOM so JSON validation rejects it; malformed UTF-8 also fails.
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,used));
 }catch{
  throw new Error('receipt_file_invalid');
 }finally{
  if(fd!==undefined)closeSync(fd);
 }
}
