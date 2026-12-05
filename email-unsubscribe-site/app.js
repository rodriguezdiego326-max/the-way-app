/* Test-only recipient page: no cookies, storage, third-party scripts or account IDs. */
(() => {
  const params = new URLSearchParams(location.hash.slice(1));
  let token = params.get('token');
  const es = params.get('lang') === 'es';
  // The capability is never sent in the initial GET or stored in browser history.
  history.replaceState(null, '', location.pathname);
  document.documentElement.lang = es ? 'es' : 'en';
  const tr = (en, spanish) => es ? spanish : en;
  const el = id => document.getElementById(id);
  document.title = tr('SOLAPATH | Unsubscribe test','SOLAPATH | Prueba de cancelación');
  el('eyebrow').textContent = tr('OWNER-ONLY TEST','PRUEBA SOLO PARA EL PROPIETARIO');
  el('heading').textContent = tr('Unsubscribe from email announcements','Cancelar anuncios por correo');
  el('description').textContent = tr('This test turns off optional SOLAPATH email announcements for the account that prepared this link. Account and security emails are separate.','Esta prueba desactiva los anuncios opcionales por correo de SOLAPATH para la cuenta que preparó este enlace. Los correos de cuenta y seguridad son independientes.');
  el('noLogin').textContent = tr('No sign-in or email address is required.','No se requiere iniciar sesión ni proporcionar un correo.');
  el('footer').textContent = tr('This is a test page. No email is sent.','Esta es una página de prueba. No se envía correo.');
  const button = el('confirm');
  button.textContent = tr('Confirm unsubscribe test','Confirmar prueba de cancelación');
  if (!token || !/^[0-9a-f]{64}$/.test(token)) {
    token = null;
    el('result').textContent = tr('No valid test link was provided. Prepare a new test in SOLAPATH.','No se proporcionó un enlace de prueba válido. Prepara una nueva prueba en SOLAPATH.');
    return;
  }
  button.disabled = false;
  button.addEventListener('click', async () => {
    if (!token || button.disabled) return;
    button.disabled = true;
    const current = token;
    token = null;
    el('result').textContent = tr('Processing…','Procesando…');
    try {
      const response = await fetch('https://tmdozaxdvammarxsxjai.supabase.co/functions/v1/communication-email-unsubscribe-test', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({token:current}),
        credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'
      });
      const data = await response.json();
      if (!response.ok || data.ok !== true || data.status !== 'request_processed') throw new Error('request unconfirmed');
      el('result').textContent = tr('Request processed. If the test link was valid, email consent is now off. Return to SOLAPATH and refresh email readiness to verify.','Solicitud procesada. Si el enlace era válido, el consentimiento de correo está desactivado. Regresa a SOLAPATH y actualiza la preparación de correo para verificarlo.');
    } catch {
      el('result').textContent = tr('The request could not be confirmed. Return to SOLAPATH and refresh status before preparing a new test.','No se pudo confirmar la solicitud. Regresa a SOLAPATH y actualiza el estado antes de preparar otra prueba.');
    }
  });
})();
