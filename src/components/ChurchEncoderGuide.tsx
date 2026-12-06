import { useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import type { ChurchLiveInputType } from '@/lib/churchLiveTranslationEngine';

export default function ChurchEncoderGuide({inputType,onPair,onLink}:{inputType:ChurchLiveInputType;onPair:()=>void;onLink:()=>void}){
 const {language}=useLanguage(),tr=(en:string,es:string)=>language==='es'?es:en;
 const [equipment,setEquipment]=useState<'atem'|'software'|'restream'|'other'>('atem');
 return <section className="space-y-3 mb-5">
  <p className="ui-label">{tr('Choose your existing equipment','Elige tu equipo actual')}</p>
  <div className="grid grid-cols-2 gap-2">
   {([['atem','Blackmagic ATEM','Blackmagic ATEM'],['software','OBS / vMix / Wirecast','OBS / vMix / Wirecast'],['restream','Restreaming service','Servicio de retransmisión'],['other','Other encoder','Otro codificador']] as const).map(([id,en,es])=><button key={id} type="button" aria-pressed={equipment===id} className={'rounded-xl border p-3 text-xs '+(equipment===id?'border-gold-400 text-gold-200':'border-ink-700 text-ivory-300')} onClick={()=>setEquipment(id)}>{tr(en,es)}</button>)}
  </div>
  <div className="rounded-xl bg-ink-900/50 border border-ink-700/50 p-4 text-xs text-ivory-300 space-y-2">
   <p className="font-medium text-ivory-100">{tr('SOLAPATH receives your church audio','SOLAPATH recibe el audio de tu iglesia')}</p>
   {equipment==='atem'&&<p>{tr('For an ATEM model that supports custom RTMP streaming, prepare an RTMP feed below. In ATEM Software Control, use a custom streaming destination or import compatible custom streaming settings. Use the SOLAPATH server URL and key, then start that output. Models and firmware differ.','Para un modelo ATEM que admite RTMP personalizado, prepara una transmisión RTMP abajo. En ATEM Software Control, utiliza un destino personalizado o importa ajustes compatibles. Usa la URL y la clave de SOLAPATH e inicia esa salida. Los modelos y el firmware varían.')}</p>}
   {equipment==='software'&&<p>{tr('Add a custom RTMP destination or a compatible WHIP output in your existing streaming application. Send the pastor microphone or sermon audio mix. Use the credentials generated below.','Añade un destino RTMP personalizado o una salida WHIP compatible en tu programa de transmisión. Envía el micrófono del pastor o la mezcla del sermón. Usa las credenciales generadas abajo.')}</p>}
   {equipment==='restream'&&<p>{tr('Add SOLAPATH as a custom RTMP destination in your existing restreaming service, if your service supports it. Keep your existing public destinations.','Añade SOLAPATH como destino RTMP personalizado en tu servicio de retransmisión, si es compatible. Conserva tus destinos públicos actuales.')}</p>}
   {equipment==='other'&&<p>{tr('Use any encoder that can publish to a custom RTMP endpoint or compatible WHIP endpoint. A provider-specific publishing key by itself cannot be used to read audio.','Usa un codificador que pueda transmitir a una dirección RTMP personalizada o WHIP compatible. Una clave de publicación de otro proveedor por sí sola no permite recibir audio.')}</p>}
   {inputType==='whip'&&(equipment==='atem'||equipment==='restream')&&<p role="status" className="text-clay-300">{tr('RTMP is the recommended choice for this equipment. An existing WHIP connection is not automatically converted.','RTMP es la opción recomendada para este equipo. Una conexión WHIP existente no se convierte automáticamente.')}</p>}
   <p className="text-gold-200">{tr('Do not paste your YouTube, Facebook or other private publishing key into SOLAPATH. Use the SOLAPATH-generated credentials in the encoder instead.','No pegues tu clave privada de YouTube, Facebook u otro proveedor en SOLAPATH. Usa las credenciales generadas por SOLAPATH en el codificador.')}</p>
   <p>{tr('If the encoder has only one streaming output, use a supported restreaming service or the separate audio sender. Do not interrupt the public service.','Si el codificador tiene una sola salida, usa un servicio de retransmisión compatible o el emisor de audio independiente. No interrumpas la transmisión pública.')}</p>
  </div>
  <button type="button" className="btn-secondary w-full text-xs" onClick={onPair}>{tr('Use ATEM USB audio or church mixer instead','Usar audio USB de ATEM o consola de la iglesia')}</button>
  <button type="button" className="btn-secondary w-full text-xs" onClick={onLink}>{tr('I have a readable stream URL instead','Tengo una URL de transmisión accesible')}</button>
 </section>;
}
