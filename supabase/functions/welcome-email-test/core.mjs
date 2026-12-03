export const RECIPIENT = 'rodzdiego1986@gmail.com';
export const SENDER = 'solapath.team@gmail.com';
export const BODY = "Hi Diego,\n\nWelcome to SOLAPATH — your next step starts here.\n\nYour setup is complete. SOLAPATH is here to help you build a steady rhythm of Scripture, prayer, and discipleship throughout the week.\n\nSTART WITH TODAY'S WALK\nOpen Today's Walk for a simple place to begin. Take time to read, reflect, pray, and put what you learn into practice.\n\nEXPLORE YOUR BIBLE\nRead a passage at your own pace and return to Scripture as the foundation for your walk with Christ.\n\nBRING YOUR PRAYERS\nUse Prayer to keep track of the people and needs on your heart and make room for regular prayer.\n\nASK AND KEEP STUDYING\nBring your questions about faith to Ask SOLAPATH. Treat AI-assisted responses as study support, weigh them against Scripture, and seek guidance from your pastor or trusted church leaders.\n\nGROW WITH OTHERS\nExplore Family for discipleship at home, Together for private circles and shared prayer, and My Church for connection with your local church where available. SOLAPATH supports the life of the local church; it does not replace it.\n\nTAKE A QUICK TOUR\nIn the app, open Help & Video Guides and select \"What is SOLAPATH?\" for an introduction to the tools and their purpose.\n\nYOUR NEXT STEP\nOpen SOLAPATH, start Today's Walk, and choose one practical step to carry into your day. You don't need to explore everything at once.\n\nNeed help or have feedback? Reply to this email — we'd love to hear from you.\n\nThe SOLAPATH Team\nhttps://solapath.app\n\nThis is a test preview of the welcome email. It does not change your account or onboarding status.\n";
export function message() {
  const escaped = BODY.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return {from:{name:'SOLAPATH',address:SENDER},to:RECIPIENT,replyTo:SENDER,
    subject:'Welcome to SOLAPATH — your next step starts here',
    text:BODY,html:'<div style="font-family:Arial,sans-serif;line-height:1.7;max-width:640px;margin:auto;color:#182334"><h1>SOLAPATH</h1>'+escaped.split('\n\n').map(p=>'<p>'+p.replaceAll('\n','<br>')+'</p>').join('')+'</div>',
    disableFileAccess:true,disableUrlAccess:true};
}
export async function sendTest(password, makeTransport) {
  if(typeof password !== 'string' || !password.trim())return {ok:false,status:'gmail_secret_missing',accepted:0};
  const pass=password.replace(/\s/g,'');
  if(!/^[a-zA-Z0-9]{16}$/.test(pass))return {ok:false,status:'gmail_secret_format_invalid',accepted:0};
  let transport,timer;
  try {
    transport=makeTransport({host:'smtp.gmail.com',port:465,secure:true,
      auth:{user:SENDER,pass},connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,
      logger:false,debug:false,tls:{minVersion:'TLSv1.2',rejectUnauthorized:true}});
    const info=await Promise.race([transport.sendMail(message()),new Promise((_,reject)=>{
      timer=setTimeout(()=>{try{transport.close();}finally{reject(Error('deadline'));}},25000);
    })]);
    if(Array.isArray(info?.accepted)&&info.accepted.some(a=>typeof a==='string'&&a.toLowerCase()===RECIPIENT))
      return {ok:true,status:'test_email_accepted',accepted:1};
    return {ok:false,status:'test_email_unknown_do_not_retry',accepted:null};
  } catch(error) {
    if(error?.code==='EAUTH')return {ok:false,status:'gmail_authentication_failed',accepted:0};
    return {ok:false,status:'test_email_unknown_do_not_retry',accepted:null};
  } finally{clearTimeout(timer);try{transport?.close();}catch{}}
}
