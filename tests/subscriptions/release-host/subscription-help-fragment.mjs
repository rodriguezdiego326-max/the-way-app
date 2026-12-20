// Offline HTML fragment for review. No request, email, or publication.
// Supply a separately approved and monitored support mailbox to render.
import {pathToFileURL} from 'node:url';

const subscriptions='https://apps.apple.com/account/subscriptions';
const billing='https://support.apple.com/billing';

export function subscriptionHelp(mailbox){
 if(typeof mailbox!=='string'||mailbox.length>254||mailbox.split('@')[0].length>64||
    !/^[a-z0-9]+(?:[._-][a-z0-9]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(mailbox)){
  throw Error('A dedicated billing contact is required');
 }
 const contact='mailto:'+mailbox+'?subject=SOLAPATH%20subscription%20help';
 return `<section lang="en" aria-labelledby="subscription-help">
  <h2 id="subscription-help">Apple subscription help</h2>
  <p>You can check a charge or stop renewal even if you can’t sign in to SOLAPATH. Use the Apple Account you used to subscribe.</p>
  <ul>
    <li><a href="${subscriptions}">Manage Apple subscriptions</a> to check your renewal date or cancel. Deleting your SOLAPATH account does not cancel your subscription.</li>
    <li><a href="${billing}">Check an Apple charge or ask for a refund</a>. Apple reviews refund requests.</li>
  </ul>
  <h3>Apple shows an active plan but SOLAPATH shows Free</h3>
  <p>If you can sign in to your original SOLAPATH account, open Membership. Try <strong>Check receipts</strong>, then <strong>Restore purchases</strong> if available. If you signed in again during either step, return to the original account and check its receipts again. Avoid buying the plan again.</p>
  <h3>My shared Family access paused</h3>
  <p>Tap <strong>Refresh seats</strong> in Family. If you signed in again during a change, check the result before repeating it. If an invitation expires while you wait, refresh the seat list. If you still need an invitation, ask the purchaser for a new one. Check whether both adults still have approval. If an approval expired, renew it first. If either adult withdrew approval, the purchaser must send a new invitation after both approvals are current. The other adult must accept it. Taking over a household does not transfer its Apple purchase.</p>
  <h3>Did my chat save?</h3>
  <p>If you see an answer with a save warning, copy it somewhere private before leaving the chat. If the question didn’t save or you signed in again, open <strong>Chat History</strong> in the original account before trying again. A saved question alone can’t tell you whether a request counted. If an older answer opens as saved text with sources unavailable, you can still read and copy that text. It is not a newly generated answer.</p>
  <h3>Did my question count?</h3>
  <p>If SOLAPATH says your question was not sent for an answer, that attempt did not use a daily request. A sent question may count even if the reply never arrives. If you leave Ask, tap <strong>New Chat</strong> or open a saved chat in History, check the original chat before trying again. A failed history read does not confirm whether the earlier request counted. Sign in to the same SOLAPATH account and open Membership. Tap <strong>Refresh plan details</strong> before sending again. If the count is unavailable, try refreshing later. Ask and AI replies to daily reflections share a limit. After 00:00 UTC, the count shows the new day and cannot tell you whether yesterday’s question counted.</p>
  <h3>My download stopped after I signed in again</h3>
  <p>Check which account is open, then open Privacy &amp; Data and select <strong>Download My Data</strong>. Tap <strong>Request Data Export</strong> to prepare a new copy, even if you signed in again to the same account. Save the file somewhere private. Do not attach the download to a support email.</p>
  <p>If preparation stops, tap <strong>Try Again</strong>. If you still see <strong>Export ready</strong>, tap <strong>Download JSON File</strong> to retry the download. If you see “We could not remove a temporary export file”, reopen the app before trying again.</p>
  <p>To save a transcript from this device, choose <strong>Export recording text</strong> separately. The file may contain private sermon notes and does not include original audio. Keep it out of support emails.</p>
  <h3>I still need help signing in or getting access</h3>
  <p>If you deleted your original account, creating a new one with the same email won’t transfer the purchase. If you’re locked out or still missing access, <a href="${contact}">email SOLAPATH about access</a> at ${mailbox}. Describe the issue briefly. Leave out passwords, verification codes, receipts, payment information and private chats.</p>
</section>
<section lang="es" aria-labelledby="ayuda-suscripcion">
  <h2 id="ayuda-suscripcion">Ayuda con tu suscripción de Apple</h2>
  <p>Puedes revisar un cobro o detener la renovación aunque no puedas entrar a SOLAPATH. Usa la cuenta de Apple con la que te suscribiste.</p>
  <ul>
    <li><a href="${subscriptions}">Administra tus suscripciones de Apple</a> para consultar la fecha de renovación o cancelar. Eliminar tu cuenta de SOLAPATH no cancela tu suscripción.</li>
    <li><a href="${billing}">Revisa un cobro de Apple o solicita un reembolso</a>. Apple evalúa las solicitudes de reembolso.</li>
  </ul>
  <h3>Apple indica que mi plan está activo, pero SOLAPATH muestra Gratis</h3>
  <p>Si puedes entrar a tu cuenta original de SOLAPATH, abre Membresía. Usa <strong>Verificar recibos</strong> y luego <strong>Restaurar compras</strong> si está disponible. Si volviste a iniciar sesión durante uno de estos pasos, regresa a la cuenta original y vuelve a verificar los recibos. Evita volver a comprar el plan.</p>
  <h3>Se pausó mi acceso compartido al plan Familia</h3>
  <p>Toca <strong>Actualizar plazas</strong> en Familia. Si volviste a iniciar sesión durante un cambio, comprueba el resultado antes de repetirlo. Si la invitación vence mientras esperas, actualiza la lista de plazas. Si aún necesitas una invitación, pídele otra a quien compró el plan. Comprueba si ambos adultos tienen la aprobación vigente. Si una aprobación venció, renuévala primero. Si uno de los adultos retiró su aprobación, quien compró el plan debe enviar una nueva invitación cuando ambas aprobaciones estén vigentes. El otro adulto debe aceptarla. Administrar el hogar no transfiere la compra de Apple.</p>
  <h3>¿Se guardó mi conversación?</h3>
  <p>Si ves una respuesta con un aviso de guardado, cópiala en un lugar privado antes de salir del chat. Si no se guardó la pregunta o volviste a iniciar sesión, abre el <strong>Historial</strong> de la cuenta original antes de volver a intentarlo. Ver la pregunta guardada no basta para saber si se descontó una consulta. Si una respuesta anterior se abre como texto guardado y las fuentes no están disponibles, puedes leer y copiar ese texto. No es una respuesta recién generada.</p>
  <h3>¿Se descontó mi consulta?</h3>
  <p>Si SOLAPATH indica que no se envió la pregunta para generar una respuesta, ese intento no consumió una consulta. Una consulta enviada puede contar aunque no recibas la respuesta. Si sales de la pantalla, tocas <strong>Nuevo chat</strong> o abres un chat guardado en el Historial, revisa el chat original antes de volver a intentarlo. Si falla la lectura del Historial, eso no confirma si se descontó una consulta anterior. Entra con la misma cuenta de SOLAPATH, abre Membresía y toca <strong>Actualizar detalles de los planes</strong> antes de reenviar la pregunta. Si no aparece el recuento, vuelve a actualizarlo más tarde. Las consultas y las respuestas de IA a las reflexiones diarias comparten un límite. A partir de las 00:00 UTC, el recuento muestra el nuevo día y no indica si se descontó la consulta de ayer.</p>
  <h3>La descarga se detuvo al volver a iniciar sesión</h3>
  <p>Comprueba qué cuenta está abierta. Abre Privacidad y datos y elige <strong>Descargar mis datos</strong>. Toca <strong>Solicitar exportación de datos</strong> para preparar otra copia, aunque hayas vuelto a iniciar sesión en la misma cuenta. Guarda el archivo en un lugar privado. No adjuntes la descarga a un correo de soporte.</p>
  <p>Si se detiene la preparación, toca <strong>Intentar de nuevo</strong>. Si aún ves <strong>Exportación lista</strong>, toca <strong>Descargar archivo JSON</strong> para repetir la descarga. Si aparece el mensaje «No pudimos eliminar un archivo temporal de exportación», vuelve a abrir la app antes de intentarlo de nuevo.</p>
  <p>Para guardar una transcripción de este dispositivo, elige <strong>Exportar texto de grabaciones</strong> por separado. El archivo puede contener notas privadas del sermón y no incluye el audio original. No lo envíes a soporte.</p>
  <h3>Aún necesito ayuda para iniciar sesión o recuperar el acceso</h3>
  <p>Si eliminaste tu cuenta original, crear otra con el mismo correo no transfiere la compra. Si no puedes entrar o sigues sin acceso al plan, <a href="${contact}">escribe al equipo de SOLAPATH</a> a ${mailbox}. Describe brevemente el problema. Omite contraseñas, códigos de verificación, recibos, datos de pago y conversaciones privadas.</p>
</section>\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 process.stdout.write(subscriptionHelp(process.argv[2]));
}
