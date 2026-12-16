const crypto=require('node:crypto');
const {assert}=require('../../lib/errors');
const {transaction}=require('../../lib/db');
const {upgrade}=require('./upgrade');
const {deliver}=require('./mail');
const totp=require('./totp');
const stamp=()=>new Date().toISOString();
const hash=s=>crypto.createHash('sha256').update(String(s)).digest('hex');
const auth=()=>require('../../services/auth');
const emailOf=v=>typeof v==='string'?v.trim().toLowerCase():'';
const emailOK=e=>e.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const nameOK=n=>typeof n==='string'&&n.trim().length>=2&&n.trim().length<=100;
function passwordOK(p,c){assert(typeof p==='string'&&p.length>=8&&p.length<=15&&/[a-z]/.test(p)&&/[A-Z]/.test(p)&&/\d/.test(p)&&/[^A-Za-z0-9\s]/.test(p)&&p===c,422,'INVALID_PASSWORD','La contraseña debe tener 8–15 caracteres, mayúscula, minúscula, número, símbolo y coincidir.');}
function ensureProfile(db,id){db.prepare('INSERT OR IGNORE INTO account_profiles(user_id) VALUES (?)').run(id);return db.prepare('SELECT * FROM account_profiles WHERE user_id=?').get(id);}
function uniqueEmail(db,email,id=0){return !db.prepare('SELECT 1 FROM users WHERE lower(email)=? AND id<>?').get(email,id);}
function makeToken(db,id,purpose,value=null,minutes=30){const raw=crypto.randomBytes(32).toString('base64url'),expiresAt=new Date(Date.now()+minutes*60000).toISOString();db.prepare('UPDATE account_tokens SET used_at=? WHERE user_id=? AND purpose=? AND used_at IS NULL').run(stamp(),id,purpose);db.prepare('INSERT INTO account_tokens(token_hash,user_id,purpose,value,expires_at) VALUES(?,?,?,?,?)').run(hash(raw),id,purpose,value,expiresAt);return {token:raw,expiresAt};}
// El enlace conserva su token de 256 bits; el código móvil vence en 10 minutos.
// Ambos identifican la misma operación, que se consume de forma atómica.
function makeEmailToken(db,id,purpose,email){
  const t=makeToken(db,id,purpose,email,purpose==='reset'?30:60);
  let code, digest;
  do {
    code=String(crypto.randomInt(0,1000000)).padStart(6,'0');
    digest=totp.emailCodeDigest(email,code,purpose);
  } while(db.prepare(`SELECT 1 FROM account_email_codes c JOIN account_tokens t ON t.token_hash=c.token_hash
    WHERE t.value=? AND c.code_hash IN (?,?) AND t.expires_at>?`).get(email,totp.emailCodeDigest(email,code),totp.emailCodeDigest(email,code,'reset'),stamp()));
  db.prepare('INSERT INTO account_email_codes(token_hash,code_hash,expires_at) VALUES(?,?,?)').run(hash(t.token),digest,new Date(Date.now()+10*60000).toISOString());
  return {...t,code};
}
function readToken(db,raw,purposes){assert(typeof raw==='string'&&raw.length<=200,422,'INVALID_TOKEN','Enlace inválido o vencido.');const row=db.prepare('SELECT * FROM account_tokens WHERE token_hash=?').get(hash(raw));assert(row&&purposes.includes(row.purpose)&&!row.used_at&&row.expires_at>stamp()&&row.attempts<5,422,'INVALID_TOKEN','Enlace inválido o vencido.');return row;}
function consume(db,r){db.prepare('UPDATE account_tokens SET used_at=? WHERE token_hash=?').run(stamp(),r.token_hash);}
function checkAttempts(db,key){const a=db.prepare('SELECT * FROM account_attempts WHERE key=?').get(key);assert(!a||a.until_ms<=Date.now(),429,'RATE_LIMIT','Demasiados intentos. Espera un minuto.');if(a&&a.until_ms&&a.until_ms<=Date.now())clearAttempts(db,key);}
function failAttempt(db,key){const row=db.prepare('SELECT attempts FROM account_attempts WHERE key=?').get(key);const n=(row?.attempts||0)+1;db.prepare('INSERT INTO account_attempts(key,attempts,until_ms) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET attempts=excluded.attempts,until_ms=excluded.until_ms').run(key,n,n>=5?Date.now()+60000:0);}
function clearAttempts(db,key){db.prepare('DELETE FROM account_attempts WHERE key=?').run(key);}
async function register(db,b){const email=emailOf(b.email);assert(emailOK(email)&&nameOK(b.fullName)&&b.acceptPrivacy===true,422,'INVALID_REGISTRATION','Completa nombre, correo válido y acepta la privacidad.');passwordOK(b.password,b.passwordConfirmation);assert(uniqueEmail(db,email),409,'EMAIL_EXISTS','Ya existe una cuenta con ese correo.');const result=transaction(db,()=>{const id=Number(db.prepare("INSERT INTO users(full_name,email,password_hash,role) VALUES(?,?,?,'passenger')").run(b.fullName.trim(),email,auth().hashPassword(b.password)).lastInsertRowid);db.prepare('INSERT INTO account_profiles(user_id,privacy_accepted_at) VALUES(?,?)').run(id,stamp());return {id,...makeEmailToken(db,id,'verify',email)};});await deliver(email,'verify',result.token,result.code);return {userId:result.id,email,verificationRequired:true};}
async function resend(db,b){
  const email=emailOf(b.email),key='resend:'+hash(email);
  assert(emailOK(email),422,'INVALID_EMAIL','Introduce un correo válido.');
  checkAttempts(db,key);
  // Una solicitud por minuto y correo, con respuesta genérica para cuentas inexistentes.
  db.prepare('INSERT INTO account_attempts(key,attempts,until_ms) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=1,until_ms=excluded.until_ms').run(key,Date.now()+60000);
  const u=db.prepare('SELECT * FROM users WHERE lower(email)=? AND verified_at IS NULL AND enabled=1').get(email);
  if(u){const t=transaction(db,()=>makeEmailToken(db,u.id,'verify',email));await deliver(email,'verify',t.token,t.code);}
  return {accepted:true};
}
function finishEmailVerification(db,t){
  const u=db.prepare('SELECT * FROM users WHERE id=? AND enabled=1').get(t.user_id);
  assert(u&&uniqueEmail(db,t.value,u.id),409,'INVALID_EMAIL','No se puede verificar ese correo.');
  if(t.purpose==='verify')assert(emailOf(u.email)===t.value,422,'INVALID_TOKEN','Enlace inválido.');
  db.prepare('UPDATE users SET email=?,verified_at=? WHERE id=?').run(t.value,stamp(),u.id);
  consume(db,t);
  return {verified:true};
}
function verifyEmail(db,b){
  if(b.code===undefined)return transaction(db,()=>finishEmailVerification(db,readToken(db,b.token,['verify','email_change'])));
  const email=emailOf(b.email),code=b.code;
  assert(emailOK(email)&&typeof code==='string'&&/^\d{6}$/.test(code),422,'INVALID_EMAIL_CODE','Introduce el correo y un código de seis dígitos.');
  const key='email-code:'+hash(email);
  checkAttempts(db,key);
  const result=transaction(db,()=>{
    const now=stamp();
    const digest=totp.emailCodeDigest(email,code);
    const row=db.prepare(`SELECT t.* FROM account_tokens t JOIN account_email_codes c ON c.token_hash=t.token_hash
      WHERE t.value=? AND t.purpose IN ('verify','email_change') AND t.used_at IS NULL AND t.expires_at>?
        AND c.expires_at>? AND c.attempts<5 AND c.code_hash=?`).get(email,now,now,digest);
    if(row){const done=finishEmailVerification(db,row);clearAttempts(db,key);return done;}
    // Persistir fallos antes de lanzar el error: no revertir el contador.
    db.prepare(`UPDATE account_email_codes SET attempts=attempts+1 WHERE attempts<5 AND expires_at>?
      AND token_hash IN (SELECT token_hash FROM account_tokens WHERE value=? AND purpose IN ('verify','email_change') AND used_at IS NULL AND expires_at>?)`).run(now,email,now);
    failAttempt(db,key);
    return null;
  });
  assert(result,422,'INVALID_EMAIL_CODE','Código incorrecto, vencido o sin intentos disponibles. Solicita otro código o utiliza el enlace.');
  return result;
}
function session(db,u){return {...auth().issueSession(db,u.id),user:{id:u.id,role:u.role,fullName:u.full_name}};}
function login(db,email,password){upgrade(db);const key='login:'+hash(emailOf(email));checkAttempts(db,key);assert(typeof password==='string'&&password.length<=256&&emailOK(emailOf(email)),400,'INVALID_CREDENTIALS','Correo o contraseña incorrectos.');const u=db.prepare('SELECT * FROM users WHERE lower(email)=?').get(emailOf(email));if(!u||!u.enabled||!auth().verifyPassword(password,u.password_hash)){failAttempt(db,key);assert(false,401,'INVALID_CREDENTIALS','Correo o contraseña incorrectos.');}assert(u.verified_at||u.role!=='passenger',403,'EMAIL_NOT_VERIFIED','Verifica tu correo antes de ingresar. Puedes solicitar otro enlace.');clearAttempts(db,key);const p=ensureProfile(db,u.id);if(p.totp_enabled){const t=makeToken(db,u.id,'challenge',null,5);return {twoFactorRequired:true,challengeToken:t.token,expiresAt:t.expiresAt};}return session(db,u);}
function verify2fa(db,b){const t=readToken(db,b.challengeToken,['challenge']);const p=ensureProfile(db,t.user_id);const u=db.prepare('SELECT * FROM users WHERE id=? AND enabled=1').get(t.user_id);assert(u&&p.totp_enabled,401,'INVALID_CREDENTIALS','No se pudo verificar el acceso.');const step=totp.validStep(totp.open(p.totp_secret),b.code,p.totp_last_step);if(step===null){db.prepare('UPDATE account_tokens SET attempts=attempts+1 WHERE token_hash=?').run(t.token_hash);assert(false,401,'INVALID_2FA','Código incorrecto o ya utilizado.');}return transaction(db,()=>{consume(db,t);db.prepare('UPDATE account_profiles SET totp_last_step=? WHERE user_id=?').run(step,u.id);return session(db,u);});}
function setup2fa(db,id){const p=ensureProfile(db,id);assert(!p.totp_enabled,409,'2FA_ENABLED','La verificación en dos pasos ya está activa.');const u=db.prepare('SELECT email FROM users WHERE id=?').get(id),s=totp.setup(u.email);db.prepare('UPDATE account_profiles SET totp_pending=? WHERE user_id=?').run(totp.seal(s.secret),id);return s;}
function confirm2fa(db,id,b,disable=false){const key='2fa:'+id;checkAttempts(db,key);const p=ensureProfile(db,id),secret=disable?p.totp_secret:p.totp_pending;assert(secret&&(disable?p.totp_enabled:!p.totp_enabled),409,'INVALID_2FA','Configura primero la autenticación.');const step=totp.validStep(totp.open(secret),b.code,disable?p.totp_last_step:-1);if(step===null){failAttempt(db,key);assert(false,422,'INVALID_2FA','Código incorrecto o ya utilizado.');}clearAttempts(db,key);db.prepare('UPDATE account_profiles SET totp_secret=?,totp_pending=NULL,totp_enabled=?,totp_last_step=? WHERE user_id=?').run(disable?null:secret,disable?0:1,disable?-1:step,id);return {enabled:!disable};}
async function forgot(db,b){
  const email=emailOf(b.email),key='forgot:'+hash(email);
  assert(emailOK(email),422,'INVALID_EMAIL','Introduce un correo válido.');
  const t=transaction(db,()=>{
    checkAttempts(db,key);
    // Misma respuesta para cuentas existentes e inexistentes; una solicitud por minuto.
    db.prepare('INSERT INTO account_attempts(key,attempts,until_ms) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=1,until_ms=excluded.until_ms').run(key,Date.now()+60000);
    const u=db.prepare('SELECT * FROM users WHERE lower(email)=? AND verified_at IS NOT NULL AND enabled=1').get(email);
    return u?makeEmailToken(db,u.id,'reset',email):null;
  });
  if(t)await deliver(email,'reset',t.token,t.code);
  return {accepted:true};
}
function updatePassword(db,id,p){db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(auth().hashPassword(p),id);db.prepare('UPDATE user_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').run(stamp(),id);db.prepare("UPDATE account_tokens SET used_at=? WHERE user_id=? AND purpose IN ('reset','challenge') AND used_at IS NULL").run(stamp(),id);}
function finishReset(db,t,b){
  const u=db.prepare('SELECT * FROM users WHERE id=? AND enabled=1 AND verified_at IS NOT NULL').get(t.user_id);
  // No aceptar operaciones emitidas para un correo anterior ni tokens previos a MEJ-02.
  assert(u&&t.value===emailOf(u.email),422,'INVALID_TOKEN','Enlace o código inválido. Solicita otro mensaje.');
  assert(!auth().verifyPassword(b.newPassword,u.password_hash),422,'SAME_PASSWORD','La nueva contraseña debe ser distinta.');
  updatePassword(db,u.id,b.newPassword);
  return {updated:true};
}
function reset(db,b){
  passwordOK(b.newPassword,b.newPasswordConfirmation);
  if(b.code===undefined)return transaction(db,()=>finishReset(db,readToken(db,b.token,['reset']),b));
  const email=emailOf(b.email),code=b.code,key='reset-code:'+hash(email);
  assert(emailOK(email)&&typeof code==='string'&&/^\d{6}$/.test(code),422,'INVALID_RESET_CODE','Introduce el correo y un código de seis dígitos.');
  const result=transaction(db,()=>{
    checkAttempts(db,key);
    const now=stamp(),digest=totp.emailCodeDigest(email,code,'reset');
    const row=db.prepare(`SELECT t.* FROM account_tokens t JOIN account_email_codes c ON c.token_hash=t.token_hash
      JOIN users u ON u.id=t.user_id WHERE t.value=? AND t.purpose='reset' AND t.used_at IS NULL
      AND t.expires_at>? AND c.expires_at>? AND c.attempts<5 AND c.code_hash=?
      AND lower(u.email)=t.value AND u.enabled=1 AND u.verified_at IS NOT NULL`).get(email,now,now,digest);
    if(row){const done=finishReset(db,row,b);clearAttempts(db,key);return done;}
    // Confirmar el contador antes de devolver el error al cliente.
    db.prepare(`UPDATE account_email_codes SET attempts=attempts+1 WHERE attempts<5 AND expires_at>?
      AND token_hash IN (SELECT token_hash FROM account_tokens WHERE value=? AND purpose='reset' AND used_at IS NULL AND expires_at>?)`).run(now,email,now);
    failAttempt(db,key);
    return null;
  });
  assert(result,422,'INVALID_RESET_CODE','Código incorrecto, vencido o sin intentos disponibles. Solicita otro código o utiliza el enlace.');
  return result;
}
function changePassword(db,id,b){passwordOK(b.newPassword,b.newPasswordConfirmation);const key='password:'+id;checkAttempts(db,key);const u=db.prepare('SELECT * FROM users WHERE id=?').get(id);if(typeof b.currentPassword!=='string'||b.currentPassword.length>256||!auth().verifyPassword(b.currentPassword,u.password_hash)){failAttempt(db,key);assert(false,401,'INVALID_PASSWORD','Contraseña actual incorrecta.');}assert(b.currentPassword!==b.newPassword,422,'SAME_PASSWORD','La nueva contraseña debe ser distinta.');clearAttempts(db,key);transaction(db,()=>updatePassword(db,id,b.newPassword));return {updated:true};}
function profile(db,id){const u=db.prepare('SELECT id,full_name AS fullName,email,role,verified_at AS verifiedAt FROM users WHERE id=?').get(id),p=ensureProfile(db,id);return {...u,alias:p.alias,avatar:p.avatar,twoFactorEnabled:!!p.totp_enabled};}
async function editProfile(db,id,b){const p=profile(db,id),name=b.fullName??p.fullName,alias=b.alias===undefined?p.alias:(b.alias||null),avatar=b.avatar===undefined?p.avatar:b.avatar,email=b.email===undefined?p.email:emailOf(b.email);assert(nameOK(name),422,'INVALID_NAME','Nombre inválido.');assert(alias===null||typeof alias==='string'&&/^[A-Za-z0-9]{1,15}$/.test(alias),422,'INVALID_ALIAS','Alias alfanumérico, sin espacios, máximo 15 caracteres.');assert(alias===null||!db.prepare('SELECT 1 FROM account_profiles WHERE alias=? COLLATE NOCASE AND user_id<>?').get(alias,id),409,'ALIAS_EXISTS','Ese alias ya está ocupado.');assert(avatar===null||typeof avatar==='string'&&avatar.length<=450000&&/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(avatar),422,'INVALID_AVATAR','Imagen inválida o demasiado grande.');assert(emailOK(email)&&uniqueEmail(db,email,id),409,'INVALID_EMAIL','Correo inválido o ya utilizado.');const change=email!==emailOf(p.email);const token=transaction(db,()=>{db.prepare('UPDATE users SET full_name=? WHERE id=?').run(name.trim(),id);db.prepare('UPDATE account_profiles SET alias=?,avatar=? WHERE user_id=?').run(alias,avatar,id);return change?makeEmailToken(db,id,'email_change',email):null;});if(token)await deliver(email,'verify',token.token,token.code);return {...profile(db,id),emailVerificationRequired:change};}
function preferences(db,id){const p=ensureProfile(db,id);return {language:p.language,theme:p.theme,notificationTypes:JSON.parse(p.notification_types),shareActivity:!!p.share_activity};}
function editPreferences(db,id,b){ensureProfile(db,id);assert(b.language==='es'&&['light','dark','system'].includes(b.theme)&&typeof b.shareActivity==='boolean'&&b.notificationTypes&&['trip','incidents','favorites'].every(k=>typeof b.notificationTypes[k]==='boolean'),422,'INVALID_PREFERENCES','Preferencias no válidas.');const types=Object.fromEntries(['trip','incidents','favorites'].map(k=>[k,b.notificationTypes[k]]));db.prepare('UPDATE account_profiles SET language=?,theme=?,notification_types=?,share_activity=? WHERE user_id=?').run(b.language,b.theme,JSON.stringify(types),Number(b.shareActivity),id);return preferences(db,id);}
function favorites(db,id){return db.prepare('SELECT l.id,l.code,l.name,l.status,l.color_hex AS colorHex FROM favorite_lines f JOIN lines l ON l.id=f.line_id WHERE f.user_id=? ORDER BY l.code').all(id);}
function favorite(db,id,lineId,remove){const n=Number(lineId);assert(Number.isSafeInteger(n)&&n>0,422,'INVALID_LINE','Línea inválida.');if(remove)db.prepare('DELETE FROM favorite_lines WHERE user_id=? AND line_id=?').run(id,n);else{assert(db.prepare("SELECT 1 FROM lines WHERE id=? AND status<>'disabled'").get(n),404,'LINE_NOT_FOUND','Línea no disponible.');db.prepare('INSERT OR IGNORE INTO favorite_lines(user_id,line_id) VALUES(?,?)').run(id,n);}return favorites(db,id);}
function history(db,id,q){let where=' WHERE tl.user_id=?',args=[id];if(q.lineId){assert(/^\d+$/.test(q.lineId),422,'INVALID_FILTER','Línea inválida.');where+=' AND l.id=?';args.push(Number(q.lineId));}for(const [k,op] of [['from','>='],['to','<=']])if(q[k]){assert(/^\d{4}-\d{2}-\d{2}$/.test(q[k])&&!Number.isNaN(Date.parse(q[k])),422,'INVALID_FILTER','Fecha inválida (AAAA-MM-DD).');where+=` AND date(tl.linked_at)${op}?`;args.push(q[k]);}const page=Math.max(1,Math.min(100000,parseInt(q.page)||1)),pageSize=Math.max(1,Math.min(100,parseInt(q.pageSize)||30));const joins=` FROM trip_links tl JOIN trips t ON t.id=tl.trip_id JOIN shift_trips st ON st.id=t.shift_trip_id JOIN routes r ON r.id=st.route_id JOIN lines l ON l.id=r.line_id LEFT JOIN stop_requests sr ON sr.trip_link_id=tl.id LEFT JOIN trip_stops ts ON ts.id=sr.trip_stop_id`;const total=db.prepare('SELECT count(*) AS n'+joins+where).get(...args).n;const data=db.prepare(`SELECT tl.id AS linkId,t.id AS tripId,tl.linked_at AS linkedAt,l.id AS lineId,l.code AS lineCode,l.name AS lineName,r.direction,r.start_label AS startLabel,r.end_label AS endLabel,t.status AS tripStatus,sr.id AS requestId,sr.status,sr.closure_reason AS closureReason,sr.requested_at AS requestedAt,sr.closed_at AS closedAt,ts.stop_name_snapshot AS destination,ts.stop_code_snapshot AS stopCode${joins}${where} ORDER BY tl.linked_at DESC,sr.id DESC LIMIT ? OFFSET ?`).all(...args,pageSize,(page-1)*pageSize);return {data,meta:{total,page,pageSize}};}
function tripMap(db,actor){const col=actor.type==='guest'?'guest_session_id':'user_id',id=actor.type==='guest'?actor.guestSessionId:actor.id;const t=db.prepare(`SELECT tl.trip_id AS tripId FROM trip_links tl JOIN trips t ON t.id=tl.trip_id WHERE tl.${col}=? AND tl.ended_at IS NULL AND t.status='active' ORDER BY tl.id DESC LIMIT 1`).get(id);if(!t)return null;return {...t,stops:db.prepare('SELECT id,stop_name_snapshot AS name,latitude_snapshot AS latitude,longitude_snapshot AS longitude FROM trip_stops WHERE trip_id=? ORDER BY sequence').all(t.tripId),location:db.prepare('SELECT latitude,longitude,sampled_at AS sampledAt FROM trip_locations WHERE trip_id=? ORDER BY sampled_at DESC,id DESC LIMIT 1').get(t.tripId)||null};}
module.exports={upgrade,register,resend,verifyEmail,login,verify2fa,setup2fa,confirm2fa,forgot,reset,changePassword,profile,editProfile,preferences,editPreferences,favorites,favorite,history,tripMap};
