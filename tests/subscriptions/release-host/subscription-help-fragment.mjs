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
  <p>If you can sign in to your original SOLAPATH account, open Membership. Try <strong>Check receipts</strong>, then <strong>Restore purchases</strong> if available. Avoid buying the plan again.</p>
  <h3>My shared Family access paused</h3>
  <p>Check whether both adults still have approval. If an approval expired, renew it first. If either adult withdrew approval, the purchaser must send a new invitation after both approvals are current. The other adult must accept it. Taking over a household does not transfer its Apple purchase.</p>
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
  <p>Si puedes entrar a tu cuenta original de SOLAPATH, abre Membresía. Usa <strong>Verificar recibos</strong> y luego <strong>Restaurar compras</strong> si está disponible. Evita volver a comprar el plan.</p>
  <h3>Se pausó mi acceso compartido al plan Familia</h3>
  <p>Comprueba si ambos adultos tienen la aprobación vigente. Si una aprobación venció, renuévala primero. Si uno de los adultos retiró su aprobación, quien compró el plan debe enviar una nueva invitación cuando ambas aprobaciones estén vigentes. El otro adulto debe aceptarla. Administrar el hogar no transfiere la compra de Apple.</p>
  <h3>Aún necesito ayuda para iniciar sesión o recuperar el acceso</h3>
  <p>Si eliminaste tu cuenta original, crear otra con el mismo correo no transfiere la compra. Si no puedes entrar o sigues sin acceso al plan, <a href="${contact}">escribe al equipo de SOLAPATH</a> a ${mailbox}. Describe brevemente el problema. Omite contraseñas, códigos de verificación, recibos, datos de pago y conversaciones privadas.</p>
</section>\n`;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 process.stdout.write(subscriptionHelp(process.argv[2]));
}
