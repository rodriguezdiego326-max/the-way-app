const SENDER="solapath.team@gmail.com";
export function message(recipient, language, isTest) {
  const es=language==="es";
  const subject=es?"Bienvenido a SOLAPATH — tu próximo paso comienza aquí":"Welcome to SOLAPATH — your next step starts here";
  const paragraphs=es?[
    "¡Te damos la bienvenida a SOLAPATH!",
    "Has completado tu configuración. SOLAPATH te ayuda a cultivar un ritmo constante de lectura de la Biblia, oración y discipulado durante la semana.",
    "Comienza con tu caminata diaria: lee, reflexiona, ora y pon en práctica lo que aprendes.",
    "Explora la Biblia a tu ritmo y vuelve a las Escrituras como fundamento de tu caminar con Cristo.",
    "Usa la sección de oración para recordar a las personas y necesidades por las que deseas orar.",
    "Lleva tus preguntas de fe a Ask SOLAPATH. Usa las respuestas de IA como apoyo para el estudio, examínalas a la luz de las Escrituras y busca la orientación de tu pastor o líderes de confianza.",
    "Explora las herramientas de familia, círculos privados, oración compartida y conexión con tu iglesia local cuando estén disponibles. SOLAPATH apoya la vida de la iglesia local; no la reemplaza.",
    "Encontrarás un video de introducción en la sección de ayuda y guías de video de la aplicación.",
    "Abre SOLAPATH y elige un paso práctico para hoy. No necesitas explorar todo de una vez.",
    "¿Necesitas ayuda o tienes comentarios? Responde a este correo.",
    "El equipo de SOLAPATH\nhttps://solapath.app"
  ]:[
    "Welcome to SOLAPATH!",
    "Your setup is complete. SOLAPATH is here to help you build a steady rhythm of Scripture, prayer, and discipleship throughout the week.",
    "Start with Today's Walk. Read, reflect, pray, and put what you learn into practice.",
    "Explore your Bible at your own pace and return to Scripture as the foundation for your walk with Christ.",
    "Use Prayer to remember the people and needs on your heart and make room for regular prayer.",
    "Bring your questions about faith to Ask SOLAPATH. Treat AI-assisted responses as study support, weigh them against Scripture, and seek guidance from your pastor or trusted church leaders.",
    "Explore Family, Together, and My Church for discipleship at home, private circles, shared prayer, and connection with your local church where available. SOLAPATH supports the life of the local church; it does not replace it.",
    "Open Help & Video Guides and select “What is SOLAPATH?” for an introduction.",
    "Open SOLAPATH and choose one practical step for today. You don't need to explore everything at once.",
    "Need help or have feedback? Reply to this email.",
    "The SOLAPATH Team\nhttps://solapath.app"
  ];
  if(isTest) paragraphs.push(es?"Vista previa de prueba; no cambia tu cuenta ni tu estado de incorporación.":"Test preview; this does not change your account or onboarding status.");
  const escape=s=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  return {from:{name:"SOLAPATH",address:SENDER},to:recipient,replyTo:SENDER,subject:isTest?(es?"[PRUEBA] ":"[TEST] ")+subject:subject,text:paragraphs.join("\n\n"),html:'<div lang="'+(es?"es":"en")+'" style="font-family:Arial,sans-serif;line-height:1.7;max-width:640px;margin:auto;color:#182334"><h1>SOLAPATH</h1>'+paragraphs.map(p=>"<p>"+escape(p).replaceAll("\n","<br>")+"</p>").join("")+"</div>",disableFileAccess:true,disableUrlAccess:true};
}
export async function runOne(rpc,send,testRecipient) {
  const jobs=await rpc("claim_welcome_email",{});
  if(!Array.isArray(jobs)||jobs.length>1)throw Error("invalid_claim");
  if(jobs.length===0)return {ok:true,status:"no_job",accepted:0};
  const job=jobs[0], args={p_job_id:job.job_id,p_attempt_token:job.attempt_token};
  const permissions=await rpc("authorize_welcome_email",args);
  if(!Array.isArray(permissions)||permissions.length>1)throw Error("invalid_authorization");
  if(permissions.length===0)return {ok:true,status:"not_authorized",accepted:0};
  const p=permissions[0];
  let outcome="failed";
  if(typeof p.recipient==="string"&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(p.recipient)&&["en","es"].includes(p.language)&&typeof p.is_test==="boolean"&&(!p.is_test||p.recipient.toLowerCase()===testRecipient?.toLowerCase())){
    try{outcome=await send(message(p.recipient,p.language,p.is_test));}catch{outcome="unknown";}
    if(!["accepted","failed","unknown"].includes(outcome))outcome="unknown";
  }
  let recorded=false;
  try{recorded=await rpc("record_welcome_email",{...args,p_outcome:outcome})===true;}catch{}
  if(!recorded)return {ok:false,status:"outcome_unconfirmed_do_not_retry",accepted:null};
  return {ok:outcome==="accepted",status:outcome,accepted:outcome==="accepted"?1:outcome==="failed"?0:null};
}
