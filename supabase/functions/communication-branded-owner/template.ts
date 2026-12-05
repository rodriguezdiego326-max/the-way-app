export type EmailPreviewLanguage = 'en' | 'es';
export type BilingualEmailDraft = {title_en:string;body_en:string;title_es:string;body_es:string};

// Private owner test renderer; only server-approved footer and random capability.
function escapeHtml(value:string):string {
 return value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
export function renderBrandedOwnerEmail(draft:BilingualEmailDraft,lang:EmailPreviewLanguage,mailingAddress:string,token:string) {
 if (!/^[0-9a-f]{64}$/.test(token)||!validMailingAddress(mailingAddress)) throw new Error('configuration_required');
 const link='https://solapath-unsubscribe-test.vercel.app/#token='+token+'&lang='+lang;
 const es=lang==='es';
 const title=es?draft.title_es:draft.title_en;
 const body=es?draft.body_es:draft.body_en;
 const subject=title.split('').map(ch=>{const code=ch.charCodeAt(0);return code<=31||code===127?' ':ch;}).join('').trim().slice(0,120);
 if(!subject||!body.trim()||body.length>2000||title.length>120) throw new Error('complete saved draft required');
 const tr=(en:string,spanish:string)=>es?spanish:en;
 const tagline=tr('ROOTED IN SCRIPTURE · GROWING IN FAITH','ARRAIGADOS EN LAS ESCRITURAS · CRECIENDO EN LA FE');
 const from=tr('FROM THE SOLAPATH TEAM','DEL EQUIPO DE SOLAPATH');
 const greeting=tr('Grace and peace to you.','Gracia y paz a ti.');
 const signoff=tr('For His glory,','Para Su gloria,');
 const team=tr('The SOLAPATH Team','El equipo de SOLAPATH');
 const cta=tr('Visit SOLAPATH','Visitar SOLAPATH');
 const why=tr('You are receiving this email because you opted in to SOLAPATH announcements.','Recibes este correo porque aceptaste recibir anuncios de SOLAPATH.');
 const unsub=tr('Unsubscribe','Cancelar suscripción');
 const privacy=tr('Privacy Policy','Política de privacidad');
 const address=escapeHtml(mailingAddress);
 const preview=tr('PRIVATE OWNER-ONLY TEST — NOT A PUBLIC ANNOUNCEMENT','PRUEBA PRIVADA DEL PROPIETARIO — NO ES UN ANUNCIO PÚBLICO');
 const html='<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'"><title>'+escapeHtml(subject)+'</title></head><body style="margin:0;background:#f3efe4;color:#2d2923;font:16px/1.6 Arial,sans-serif;overflow-wrap:anywhere"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3efe4"><tr><td align="center" style="padding:14px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#fffdf7;border:1px solid #ded5c3;border-radius:12px;overflow:hidden"><tr><td align="center" style="background:#1c2428;padding:28px 12px;color:#e6d4a7"><div style="font:27px Georgia,serif;letter-spacing:3px">SOLAPATH</div><div style="font-size:10px;letter-spacing:1px;color:#c4a76b;margin-top:10px">'+tagline+'</div></td></tr><tr><td style="padding:26px 22px"><div style="font-size:11px;color:#84672e;letter-spacing:1px">'+from+'</div><h1 style="font:normal 28px/1.25 Georgia,serif;color:#302a20;margin:12px 0 22px">'+escapeHtml(subject)+'</h1><p>'+greeting+'</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">'+escapeHtml(body)+'</p><p style="margin:25px 0"><a href="https://solapath.app/" style="display:inline-block;background:#76591e;color:#fff;padding:11px 20px;border-radius:6px;font-weight:bold;text-decoration:none">'+cta+'</a></p><p>'+signoff+'<br><strong>'+team+'</strong></p></td></tr><tr><td align="center" style="padding:20px;background:#f3efe4;border-top:1px solid #ded5c3;font-size:12px;color:#60574a"><p>'+why+'</p><p style="text-decoration:underline;color:#76591e"><a href="'+escapeHtml(link)+'" style="color:#76591e">'+unsub+'</a> · <a href="https://solapath.app/privacy/" style="color:#76591e">'+privacy+'</a></p><p>'+address+'</p><p style="font-weight:bold">'+preview+'</p></td></tr></table></td></tr></table></body></html>';
 const text=[subject,greeting,body,cta+': https://solapath.app',signoff,team,why,unsub+': '+link,privacy+': https://solapath.app/privacy/',mailingAddress,preview].join('\n\n');
 return {subject:(es?'[PRUEBA SOLAPATH] ':'[SOLAPATH TEST] ')+subject,html,text};
}

export function validMailingAddress(value:string):boolean {
 return value.length>=15&&value.length<=300&&/[0-9]/.test(value)&&!/[<>]/.test(value)&&Array.from(value).every(ch=>ch.charCodeAt(0)>=32&&ch.charCodeAt(0)!==127)&&!/placeholder|verified mailing address|required before|example address|your address|direccion de ejemplo/i.test(value);
}
