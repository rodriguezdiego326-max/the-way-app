// Status from the configured ingress and the exact sermon publisher only.
// Publication of a track does not prove audible speech or translated playback.
export type EncoderHealth = 'not_configured'|'waiting'|'buffering'|'audio_track'|'no_audio'|'unavailable';
export function encoderHealth(status:number|undefined, participants: readonly {identity:string;tracks?:readonly {type:number;muted?:boolean}[]}[], sourceIdentity:string):EncoderHealth {
 if(status===0||status===4)return 'waiting';
 if(status===1)return 'buffering';
 if(status!==2)return 'unavailable';
 const source=participants.find(p=>p.identity===sourceIdentity);
 return source?.tracks?.some(t=>t.type===0&&t.muted!==true)?'audio_track':'no_audio';
}
export function isEncoderHealth(value:unknown):value is EncoderHealth{
 return typeof value==='string'&&['not_configured','waiting','buffering','audio_track','no_audio','unavailable'].includes(value);
}
