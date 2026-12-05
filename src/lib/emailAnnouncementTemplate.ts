export type EmailPreviewLanguage = 'en' | 'es';
export type BilingualEmailDraft = {title_en:string;body_en:string;title_es:string;body_es:string};

// Preview-only renderer. No recipient, live unsubscribe token, transport or
// configurable URL can be supplied. A future delivery renderer must require
// a verified mailing address and real recipient-specific unsubscribe URLs.
function escapeHtml(value:string):string {
 return value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
}
export function renderEmailAnnouncementPreview(draft:BilingualEmailDraft,lang:EmailPreviewLanguage) {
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
 const address=tr('[Verified mailing address required before sending]','[Se requiere una dirección postal verificada antes de enviar]');
 const preview=tr('PREVIEW ONLY — LINKS INACTIVE','SOLO VISTA PREVIA — ENLACES INACTIVOS');
 const html='<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action \'none\'; base-uri \'none\'"><title>'+escapeHtml(subject)+'</title></head><body style="margin:0;background:#f3efe4;color:#2d2923;font:16px/1.6 Arial,sans-serif;overflow-wrap:anywhere"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3efe4"><tr><td align="center" style="padding:14px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#fffdf7;border:1px solid #ded5c3;border-radius:12px;overflow:hidden"><tr><td align="center" style="background:#1c2428;padding:28px 12px;color:#e6d4a7"><div style="font:27px Georgia,serif;letter-spacing:3px">SOLAPATH</div><div style="font-size:10px;letter-spacing:1px;color:#c4a76b;margin-top:10px">'+tagline+'</div></td></tr><tr><td style="padding:26px 22px"><div style="font-size:11px;color:#84672e;letter-spacing:1px">'+from+'</div><h1 style="font:normal 28px/1.25 Georgia,serif;color:#302a20;margin:12px 0 22px">'+escapeHtml(subject)+'</h1><p>'+greeting+'</p><p style="white-space:pre-wrap;overflow-wrap:anywhere">'+escapeHtml(body)+'</p><p style="margin:25px 0"><span style="display:inline-block;background:#76591e;color:#fff;padding:11px 20px;border-radius:6px;font-weight:bold">'+cta+'</span></p><p>'+signoff+'<br><strong>'+team+'</strong></p></td></tr><tr><td align="center" style="padding:20px;background:#f3efe4;border-top:1px solid #ded5c3;font-size:12px;color:#60574a"><p>'+why+'</p><p style="text-decoration:underline;color:#76591e">'+unsub+' · '+privacy+'</p><p>'+address+'</p><p style="font-weight:bold">'+preview+'</p></td></tr></table></td></tr></table></body></html>';
 const text=[subject,greeting,body,cta+': https://solapath.app',signoff,team,why,unsub+' · '+privacy,address,preview].join('\n\n');
 return {subject,html,text};
}
