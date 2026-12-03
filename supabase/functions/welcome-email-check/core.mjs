// Connection diagnostic only. No sendMail call, recipients, or scheduling.
export async function checkConnection(password, makeTransport) {
  if (typeof password !== 'string' || password.trim() === '') return { ok: false, status: 'gmail_secret_missing', sent: 0 };
  const pass = password.replace(/\s/g, '');
  if (!/^[a-zA-Z0-9]{16}$/.test(pass)) return { ok: false, status: 'gmail_secret_format_invalid', sent: 0 };
  let transport;
  let timer;
  try {
    transport = makeTransport({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: 'solapath.team@gmail.com', pass },
      connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 15000,
      logger: false, debug: false, tls: { minVersion: 'TLSv1.2', rejectUnauthorized: true }
    });
    await Promise.race([
      transport.verify(),
      new Promise((_, reject) => { timer = setTimeout(() => { transport.close(); reject(new Error('deadline')); }, 20000); })
    ]);
    return { ok: true, status: 'gmail_connection_verified', sent: 0 };
  } catch (error) {
    return { ok: false, status: error?.code === 'EAUTH' ? 'gmail_authentication_failed' : 'gmail_connection_failed', sent: 0 };
  } finally { clearTimeout(timer); try { transport?.close(); } catch {} }
}
