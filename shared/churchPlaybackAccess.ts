// Mux playback credentials are not encoder publishing keys. Fixed provider
// host and strict input shape prevent callers directing a separate token to
// an arbitrary destination. The provider, not SOLAPATH, verifies the JWT.
export function muxSignedPlaybackUrl(playbackId:unknown,token:unknown):string {
 if(typeof playbackId!=='string'||typeof token!=='string')throw new Error('invalid_playback_credentials');
 const id=playbackId.trim(),jwt=token.trim();
 if(!/^[A-Za-z0-9_-]{1,128}$/.test(id)||jwt.length>3500||!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(jwt))throw new Error('invalid_playback_credentials');
 const url=new URL('https://stream.mux.com/'+id+'.m3u8');
 url.searchParams.set('token',jwt);
 return url.href;
}
