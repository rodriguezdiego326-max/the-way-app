export async function totp(secret, seconds=Math.floor(Date.now()/1000),digits=6){
 if(!/^[A-Z2-7]+={0,6}$/i.test(secret)||!Number.isSafeInteger(seconds)||seconds<0||![6,8].includes(digits))throw Error('invalid_totp');
 let buf=0,bits=0;const bytes=[];for(const c of secret.toUpperCase().replace(/=+$/,'')){buf=(buf<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c);bits+=5;if(bits>=8){bits-=8;bytes.push((buf>>bits)&255);}}
 const time=new ArrayBuffer(8);new DataView(time).setBigUint64(0,BigInt(Math.floor(seconds/30)));
 const key=await crypto.subtle.importKey('raw',Uint8Array.from(bytes),{name:'HMAC',hash:'SHA-1'},false,['sign']);
 const h=new Uint8Array(await crypto.subtle.sign('HMAC',key,time));const o=h[h.length-1]&15;
 const code=((h[o]&127)<<24)|(h[o+1]<<16)|(h[o+2]<<8)|h[o+3];return String(code%10**digits).padStart(digits,'0');
}
