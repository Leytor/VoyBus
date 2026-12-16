const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
// Bandeja local explícita para pruebas; nunca se expone por la API.
async function deliver(email, purpose, token, code) {
  const base=(process.env.PUBLIC_API_URL||`http://localhost:${process.env.PORT||3000}`).replace(/\/$/,'');
  const url=`${base}/account/${purpose==='reset'?'reset':'verify'}?token=${encodeURIComponent(token)}`;
  const subject=purpose==='reset'?'Recuperación de contraseña VoyBus':'Verifica tu correo en VoyBus';
  const manual=purpose==='reset'?`Código de recuperación (6 dígitos, válido durante 10 minutos): ${code}`:`Código de verificación (6 dígitos, válido durante 10 minutos): ${code}`;
  const text=`${subject}\nAbre este enlace temporal: ${url}\n${manual}\nSi no solicitaste esta operación, ignora este mensaje.`;
  if(process.env.SMTP_URL){
    // Dependencia opcional solo cuando se configura SMTP real.
    const nodemailer=require('nodemailer');
    await nodemailer.createTransport(process.env.SMTP_URL).sendMail({from:process.env.MAIL_FROM||'VoyBus <no-reply@voybus.local>',to:email,subject,text});
  } else {
    const dir=process.env.MAIL_OUTBOX||path.join(__dirname,'../../../data/mail-outbox');
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    fs.writeFileSync(path.join(dir,`${Date.now()}-${crypto.randomUUID()}.txt`),`Para: ${email}\nAsunto: ${subject}\nMODO DEMO LOCAL (no enviado por Internet)\n\n${text}\n`,{mode:0o600});
  }
}
module.exports={deliver};
