import {useState} from 'react';
import {useLanguage} from '@/lib/i18n';
import {renderEmailAnnouncementPreview,type BilingualEmailDraft,type EmailPreviewLanguage} from '@/lib/emailAnnouncementTemplate';
type Draft=BilingualEmailDraft&{revision:number;channel:string};
export default function AdminEmailPreviewPanel({draft}:{draft:Draft|null}){
 const {language}=useLanguage();
 const tr=(en:string,es:string)=>language==='es'?es:en;
 const [lang,setLang]=useState<EmailPreviewLanguage>(language);
 const [format,setFormat]=useState<'html'|'text'>('html');
 let preview:ReturnType<typeof renderEmailAnnouncementPreview>|null=null;
 if(draft&&draft.channel==='email'&&draft.revision>0){
  try{preview=renderEmailAnnouncementPreview(draft,lang);}catch{/* Incomplete or invalid draft: no preview. */}
 }
 return <section className="premium-card p-4 space-y-3">
  <h3 className="font-serif text-lg text-ivory-100">{tr('Branded email preview','Vista previa de correo con marca')}</h3>
  <p className="text-ivory-400 text-sm">{tr('Preview the saved bilingual email draft. No message is sent. Links are inactive and the mailing address must be verified before production sending.','Previsualiza el borrador bilingüe guardado. No se envía ningún mensaje. Los enlaces están inactivos y se debe verificar la dirección postal antes del envío en producción.')}</p>
  {!preview?<p className="text-ivory-500 text-xs">{tr('Select and save a complete Email draft to see the preview.','Selecciona y guarda un borrador de correo completo para ver la vista previa.')}</p>:<>
   <div className="flex gap-2">
    <button type="button" aria-pressed={lang==='en'} className={lang==='en'?'btn-primary flex-1':'btn-secondary flex-1'} onClick={()=>setLang('en')}>English</button>
    <button type="button" aria-pressed={lang==='es'} className={lang==='es'?'btn-primary flex-1':'btn-secondary flex-1'} onClick={()=>setLang('es')}>Español</button>
   </div>
   <div className="flex gap-2">
    <button type="button" aria-pressed={format==='html'} className={format==='html'?'btn-primary flex-1':'btn-secondary flex-1'} onClick={()=>setFormat('html')}>{tr('Formatted','Con formato')}</button>
    <button type="button" aria-pressed={format==='text'} className={format==='text'?'btn-primary flex-1':'btn-secondary flex-1'} onClick={()=>setFormat('text')}>{tr('Plain text','Texto sin formato')}</button>
   </div>
   <div className="rounded-xl bg-ink-900 p-3 break-words"><p className="text-ivory-500 text-xs">{tr('Subject','Asunto')}</p><p className="text-ivory-100 font-medium">{preview.subject}</p></div>
   {format==='html'?<iframe title={tr('Formatted email preview','Vista previa de correo con formato')} sandbox="" referrerPolicy="no-referrer" srcDoc={preview.html} className="w-full rounded-xl border border-ink-700 bg-white h-[560px]"/>:<pre className="rounded-xl bg-ink-900 p-3 text-ivory-300 text-sm whitespace-pre-wrap break-words font-sans">{preview.text}</pre>}
  </>}
  <p className="text-ivory-500 text-xs">{tr('Production email locked — no recipient addresses are shown.','Correo en producción bloqueado — no se muestran direcciones de destinatarios.')}</p>
 </section>;
}
