const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const crypto=require('node:crypto');const {DatabaseSync}=require('node:sqlite');const {applySchema}=require('../src/lib/db');const {seed}=require('../scripts/seed');const {demoTrip}=require('../scripts/demo-trip');const a=require('../src/modules/accounts/service');const totp=require('../src/modules/accounts/totp');const auth=require('../src/services/auth');const travel=require('../src/services/travel');
function setup(){const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON;');applySchema(db);seed(db);return db;}
const mail=fs.mkdtempSync(path.join(os.tmpdir(),'voybus-accounts-'));process.env.MAIL_OUTBOX=mail;delete process.env.SMTP_URL;process.env.ACCOUNT_SECRET_KEY=crypto.randomBytes(32).toString('hex');
function tokenFor(email,subject){const all=fs.readdirSync(mail).map(f=>fs.readFileSync(path.join(mail,f),'utf8')).filter(x=>x.includes(`Para: ${email}\n`)&&x.includes(subject));assert.ok(all.length);return all[all.length-1].match(/token=([A-Za-z0-9_-]{43})/)[1];}
const reg=(email='new@voybus.local')=>({fullName:'Pasajero nuevo',email,password:'Secure123!',passwordConfirmation:'Secure123!',acceptPrivacy:true,role:'admin'});
const expectCode=code=>e=>e.code===code;
test('ACC-01/02: registro público, validaciones, correo de uso único y sesión',async()=>{const db=setup();try{await assert.rejects(a.register(db,{...reg(),acceptPrivacy:false}),expectCode('INVALID_REGISTRATION'));await assert.rejects(a.register(db,{...reg(),password:'weak',passwordConfirmation:'weak'}),expectCode('INVALID_PASSWORD'));const r=await a.register(db,reg());assert.equal(db.prepare('SELECT role FROM users WHERE id=?').get(r.userId).role,'passenger');await assert.rejects(a.register(db,reg('NEW@voybus.local')),expectCode('EMAIL_EXISTS'));assert.throws(()=>auth.login(db,reg().email,reg().password),expectCode('EMAIL_NOT_VERIFIED'));const token=tokenFor(reg().email,'Verifica tu correo');assert.ok(!db.prepare('SELECT 1 FROM account_tokens WHERE token_hash=?').get(token));assert.equal(a.verifyEmail(db,{token}).verified,true);assert.throws(()=>a.verifyEmail(db,{token}),expectCode('INVALID_TOKEN'));const login=auth.login(db,reg().email,reg().password);assert.equal(auth.resolveToken(db,login.token).id,r.userId);}finally{db.close();}});
test('ACC-02: errores genéricos, espera temporal y cuentas deshabilitadas',()=>{const db=setup();try{for(let i=0;i<5;i++)assert.throws(()=>auth.login(db,'pasajero@voybus.local','wrong'),expectCode('INVALID_CREDENTIALS'));assert.throws(()=>auth.login(db,'pasajero@voybus.local','VoyBus2026!'),expectCode('RATE_LIMIT'));db.prepare("UPDATE users SET enabled=0 WHERE email='admin@voybus.local'").run();assert.throws(()=>auth.login(db,'admin@voybus.local','VoyBus2026!'),expectCode('INVALID_CREDENTIALS'));}finally{db.close();}});
test('ACC-01/02: QR y TOTP auténtico, desafío sin sesión y protección de reutilización',()=>{const db=setup();try{const login=auth.login(db,'pasajero@voybus.local','VoyBus2026!');const id=login.user.id,s=a.setup2fa(db,id);assert.ok(s.qr.length>20&&s.qr.every(r=>r.length===s.qr.length));assert.ok(s.otpauthUri.startsWith('otpauth://totp/'));assert.notEqual(db.prepare('SELECT totp_pending FROM account_profiles WHERE user_id=?').get(id).totp_pending,s.secret);const step=Math.floor(Date.now()/30000);const invalid=['000000','111111','222222'].find(v=>totp.validStep(s.secret,v)===null);assert.throws(()=>a.confirm2fa(db,id,{code:invalid}),expectCode('INVALID_2FA'));a.confirm2fa(db,id,{code:totp.codeAt(s.secret,step-1)});const c=auth.login(db,'pasajero@voybus.local','VoyBus2026!');assert.equal(c.twoFactorRequired,true);assert.equal(c.token,undefined);assert.equal(auth.resolveToken(db,c.challengeToken),null);assert.throws(()=>a.verify2fa(db,{challengeToken:c.challengeToken,code:invalid}),expectCode('INVALID_2FA'));const signed=a.verify2fa(db,{challengeToken:c.challengeToken,code:totp.codeAt(s.secret,step)});assert.ok(auth.resolveToken(db,signed.token));assert.throws(()=>a.verify2fa(db,{challengeToken:c.challengeToken,code:totp.codeAt(s.secret,step)}),expectCode('INVALID_TOKEN'));}finally{db.close();}});
test('ACC-03: revocación de sesión preserva favoritos y cuenta',()=>{const db=setup();try{const u=auth.login(db,'pasajero@voybus.local','VoyBus2026!');const actor=auth.resolveToken(db,u.token);a.favorite(db,actor.id,1,false);auth.revoke(db,u.token,actor);assert.equal(auth.resolveToken(db,u.token),null);assert.equal(a.favorites(db,actor.id).length,1);assert.ok(auth.login(db,'pasajero@voybus.local','VoyBus2026!').token);}finally{db.close();}});
test('ACC-04: recuperación verificable, revocación, contraseña anterior y token único',async()=>{const db=setup();try{const u=auth.login(db,'pasajero@voybus.local','VoyBus2026!');assert.deepEqual(await a.forgot(db,{email:'inexistente@voybus.local'}),{accepted:true});assert.deepEqual(await a.forgot(db,{email:'pasajero@voybus.local'}),{accepted:true});const token=tokenFor('pasajero@voybus.local','Recuperación de contraseña');const b={token,newPassword:'Renew123!',newPasswordConfirmation:'Renew123!'};a.reset(db,b);assert.throws(()=>a.reset(db,b),expectCode('INVALID_TOKEN'));assert.equal(auth.resolveToken(db,u.token),null);assert.throws(()=>auth.login(db,'pasajero@voybus.local','VoyBus2026!'),expectCode('INVALID_CREDENTIALS'));const l=auth.login(db,'pasajero@voybus.local','Renew123!');assert.throws(()=>a.changePassword(db,l.user.id,{currentPassword:'wrong',newPassword:'Change123!',newPasswordConfirmation:'Change123!'}),expectCode('INVALID_PASSWORD'));a.changePassword(db,l.user.id,{currentPassword:'Renew123!',newPassword:'Change123!',newPasswordConfirmation:'Change123!'});assert.equal(auth.resolveToken(db,l.token),null);assert.ok(auth.login(db,'pasajero@voybus.local','Change123!').token);}finally{db.close();}});
test('ACC-05: perfil, alias único, foto, correo diferido y favoritos',async()=>{const db=setup();try{const id=1;const r=await a.register(db,reg('other@voybus.local'));await a.editProfile(db,id,{fullName:'Nombre editado',alias:'Demo1',avatar:'data:image/jpeg;base64,AAAA',email:'edited@voybus.local'});assert.equal(a.profile(db,id).email,'pasajero@voybus.local');assert.equal(a.profile(db,id).alias,'Demo1');await assert.rejects(a.editProfile(db,r.userId,{alias:'demo1'}),expectCode('ALIAS_EXISTS'));await assert.rejects(a.editProfile(db,id,{alias:'con espacios'}),expectCode('INVALID_ALIAS'));a.verifyEmail(db,{token:tokenFor('edited@voybus.local','Verifica tu correo')});assert.equal(a.profile(db,id).email,'edited@voybus.local');a.favorite(db,id,1,false);a.favorite(db,id,1,false);assert.equal(a.favorites(db,id).length,1);assert.equal(a.favorites(db,r.userId).length,0);a.favorite(db,id,1,true);assert.equal(a.favorites(db,id).length,0);}finally{db.close();}});
test('ACC-06: preferencias válidas, privacidad por defecto y persistencia',()=>{const db=setup();try{const p=a.preferences(db,1);assert.equal(p.shareActivity,false);const updated=a.editPreferences(db,1,{...p,theme:'dark',notificationTypes:{...p.notificationTypes,trip:false}});assert.equal(updated.theme,'dark');assert.equal(a.preferences(db,1).notificationTypes.trip,false);assert.throws(()=>a.editPreferences(db,1,{...p,language:'xx'}),expectCode('INVALID_PREFERENCES'));}finally{db.close();}});
test('ACC-07: historial y mapa del propio viaje, filtros e histórico tras desactivación',()=>{const db=setup();try{const l=auth.login(db,'pasajero@voybus.local','VoyBus2026!'),actor=auth.resolveToken(db,l.token);const tripId=demoTrip(db);travel.link(db,actor,'VB-010');const future=travel.futureStops(db,actor);travel.submitRequest(db,actor,{tripStopId:future.stops[1].tripStopId,idempotencyKey:crypto.randomUUID()});assert.equal(a.tripMap(db,actor).tripId,tripId);db.prepare("UPDATE trips SET status='finished',finished_at=? WHERE id=?").run(new Date().toISOString(),tripId);travel.syncTripRequestStatuses(db,tripId);const history=a.history(db,1,{});assert.equal(history.data.length,1);assert.equal(history.data[0].closureReason,'trip_finished');assert.equal(a.history(db,2,{}).data.length,0);assert.equal(a.history(db,1,{lineId:'4'}).data.length,0);db.prepare("UPDATE lines SET status='disabled' WHERE id=1").run();assert.equal(a.history(db,1,{}).data.length,1);assert.equal(a.tripMap(db,actor),null);}finally{db.close();}});
test('Migración repetible y conserva datos base',()=>{const db=setup();try{a.favorite(db,1,1,false);applySchema(db);applySchema(db);assert.equal(a.favorites(db,1).length,1);assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);}finally{db.close();}});

function verificationMail(email){
  const messages=fs.readdirSync(mail).map(f=>fs.readFileSync(path.join(mail,f),'utf8')).filter(x=>x.startsWith(`Para: ${email}\n`)&&x.includes('Verifica tu correo'));
  return messages.map(text=>({token:text.match(/token=([A-Za-z0-9_-]{43})/)[1],code:text.match(/Código de verificación \(6 dígitos, válido durante 10 minutos\): (\d{6})/)[1]}));
}
function latestActive(db,email){return verificationMail(email).find(m=>db.prepare('SELECT 1 FROM account_tokens WHERE token_hash=? AND used_at IS NULL').get(crypto.createHash('sha256').update(m.token).digest('hex')));}
test('MEJ-01: código de seis dígitos, ligado al correo y de uso único junto al enlace',async()=>{const db=setup();try{
  const email='code1@voybus.local';const r=await a.register(db,reg(email));const {code,token}=latestActive(db,email);
  assert.match(code,/^\d{6}$/);assert.notEqual(code,token);assert.equal(r.code,undefined);assert.equal(r.token,undefined);
  assert.throws(()=>a.verifyEmail(db,{email:'wrong@voybus.local',code}),expectCode('INVALID_EMAIL_CODE'));
  assert.equal(a.verifyEmail(db,{email,code}).verified,true);
  assert.throws(()=>a.verifyEmail(db,{email,code}),expectCode('INVALID_EMAIL_CODE'));assert.throws(()=>a.verifyEmail(db,{token}),expectCode('INVALID_TOKEN'));
  assert.ok(auth.login(db,email,reg().password).token);
}finally{db.close();}});
test('MEJ-01: cinco fallos persisten, bloqueo del código, enlace conserva validez',async()=>{const db=setup();try{
  const email='code2@voybus.local';await a.register(db,reg(email));const {code,token}=latestActive(db,email);const wrong=code==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)assert.throws(()=>a.verifyEmail(db,{email,code:wrong}),expectCode('INVALID_EMAIL_CODE'));
  assert.equal(db.prepare('SELECT attempts FROM account_email_codes').get().attempts,5);
  assert.throws(()=>a.verifyEmail(db,{email,code}),expectCode('RATE_LIMIT'));
  db.prepare("UPDATE account_attempts SET until_ms=1 WHERE key LIKE 'email-code:%'").run();
  assert.throws(()=>a.verifyEmail(db,{email,code}),expectCode('INVALID_EMAIL_CODE'));
  assert.equal(a.verifyEmail(db,{token}).verified,true);
}finally{db.close();}});
test('MEJ-01: vencimiento, reenvío invalida ambos valores y limita solicitudes',async()=>{const db=setup();try{
  const email='code3@voybus.local';await a.register(db,reg(email));const old=latestActive(db,email);
  db.prepare('UPDATE account_email_codes SET expires_at=?').run(new Date(Date.now()-1000).toISOString());
  assert.throws(()=>a.verifyEmail(db,{email,code:old.code}),expectCode('INVALID_EMAIL_CODE'));
  await a.resend(db,{email});const next=latestActive(db,email);assert.notEqual(old.code,next.code);assert.notEqual(old.token,next.token);
  await assert.rejects(a.resend(db,{email}),expectCode('RATE_LIMIT'));
  assert.throws(()=>a.verifyEmail(db,{token:old.token}),expectCode('INVALID_TOKEN'));
  assert.throws(()=>a.verifyEmail(db,{email,code:old.code}),expectCode('INVALID_EMAIL_CODE'));
  assert.equal(a.verifyEmail(db,{token:next.token}).verified,true);assert.throws(()=>a.verifyEmail(db,{email,code:next.code}),expectCode('INVALID_EMAIL_CODE'));
}finally{db.close();}});
test('MEJ-01: cambio de correo con código móvil y migración de base previa',async()=>{const db=setup();try{
  db.exec('DROP TABLE account_email_codes');applySchema(db);applySchema(db);
  const email='code4@voybus.local';await a.editProfile(db,1,{email});const {code}=latestActive(db,email);
  assert.equal(a.profile(db,1).email,'pasajero@voybus.local');assert.equal(a.verifyEmail(db,{email,code}).verified,true);assert.equal(a.profile(db,1).email,email);
  assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
}finally{db.close();}});

function activeResetMail(db,email){
  const messages=fs.readdirSync(mail).map(f=>fs.readFileSync(path.join(mail,f),'utf8')).filter(x=>x.startsWith(`Para: ${email}\n`)&&x.includes('Recuperación de contraseña VoyBus'));
  const result=messages.map(text=>({token:text.match(/token=([A-Za-z0-9_-]{43})/)[1],code:text.match(/Código de recuperación \(6 dígitos, válido durante 10 minutos\): (\d{6})/)[1]})).find(m=>db.prepare('SELECT 1 FROM account_tokens WHERE token_hash=? AND used_at IS NULL').get(crypto.createHash('sha256').update(m.token).digest('hex')));
  assert.ok(result);return result;
}
const resetBody={newPassword:'Renew123!',newPasswordConfirmation:'Renew123!'};
test('MEJ-02: recuperación por código móvil, revocación de sesiones y uso único',async()=>{const db=setup();try{
  const email='pasajero@voybus.local';const old=auth.login(db,email,'VoyBus2026!');
  assert.deepEqual(await a.forgot(db,{email}),{accepted:true});const {code,token}=activeResetMail(db,email);
  assert.match(code,/^\d{6}$/);assert.notEqual(code,token);
  assert.throws(()=>a.reset(db,{...resetBody,email:'admin@voybus.local',code}),expectCode('INVALID_RESET_CODE'));
  assert.equal(a.reset(db,{...resetBody,email,code}).updated,true);
  assert.throws(()=>a.reset(db,{...resetBody,email,code}),expectCode('INVALID_RESET_CODE'));
  assert.throws(()=>a.reset(db,{...resetBody,token}),expectCode('INVALID_TOKEN'));
  assert.equal(auth.resolveToken(db,old.token),null);assert.throws(()=>auth.login(db,email,'VoyBus2026!'),expectCode('INVALID_CREDENTIALS'));assert.ok(auth.login(db,email,'Renew123!').token);
}finally{db.close();}});
test('MEJ-02: cinco fallos bloquean el código sin invalidar el enlace seguro',async()=>{const db=setup();try{
  const email='admin@voybus.local';await a.forgot(db,{email});const {code,token}=activeResetMail(db,email);const wrong=code==='000000'?'111111':'000000';
  for(let i=0;i<5;i++)assert.throws(()=>a.reset(db,{...resetBody,email,code:wrong}),expectCode('INVALID_RESET_CODE'));
  assert.equal(db.prepare('SELECT attempts FROM account_email_codes').get().attempts,5);
  assert.throws(()=>a.reset(db,{...resetBody,email,code}),expectCode('RATE_LIMIT'));
  db.prepare("UPDATE account_attempts SET until_ms=1 WHERE key LIKE 'reset-code:%'").run();
  assert.throws(()=>a.reset(db,{...resetBody,email,code}),expectCode('INVALID_RESET_CODE'));
  assert.equal(a.reset(db,{...resetBody,token}).updated,true);
}finally{db.close();}});
test('MEJ-02: caducidad, límite de reenvío, invalidación y enlace alternativo',async()=>{const db=setup();try{
  const email='pasajero@voybus.local';await a.forgot(db,{email});const old=activeResetMail(db,email);
  db.prepare('UPDATE account_email_codes SET expires_at=?').run(new Date(Date.now()-1000).toISOString());
  assert.throws(()=>a.reset(db,{...resetBody,email,code:old.code}),expectCode('INVALID_RESET_CODE'));
  await assert.rejects(a.forgot(db,{email}),expectCode('RATE_LIMIT'));
  db.prepare("UPDATE account_attempts SET until_ms=1 WHERE key LIKE 'forgot:%'").run();
  await a.forgot(db,{email});const next=activeResetMail(db,email);assert.notEqual(old.code,next.code);assert.notEqual(old.token,next.token);
  assert.throws(()=>a.reset(db,{...resetBody,email,code:old.code}),expectCode('INVALID_RESET_CODE'));
  assert.throws(()=>a.reset(db,{...resetBody,token:old.token}),expectCode('INVALID_TOKEN'));
  assert.equal(a.reset(db,{...resetBody,token:next.token}).updated,true);
  assert.throws(()=>a.reset(db,{...resetBody,email,code:next.code}),expectCode('INVALID_RESET_CODE'));
}finally{db.close();}});
test('MEJ-02: separación de propósitos y conservación de 2FA tras recuperar contraseña',async()=>{const db=setup();try{
  const email='reset-totp@voybus.local';const registration=await a.register(db,reg(email));const verify=latestActive(db,email);
  a.verifyEmail(db,{email,code:verify.code});const s=a.setup2fa(db,registration.userId),step=Math.floor(Date.now()/30000);a.confirm2fa(db,registration.userId,{code:totp.codeAt(s.secret,step-1)});
  await a.forgot(db,{email});const resetMail=activeResetMail(db,email);assert.notEqual(resetMail.code,verify.code);
  assert.throws(()=>a.reset(db,{...resetBody,email,code:verify.code}),expectCode('INVALID_RESET_CODE'));
  assert.throws(()=>a.verifyEmail(db,{email,code:resetMail.code}),expectCode('INVALID_EMAIL_CODE'));
  assert.throws(()=>a.verifyEmail(db,{token:resetMail.token}),expectCode('INVALID_TOKEN'));
  assert.equal(a.reset(db,{...resetBody,email,code:resetMail.code}).updated,true);
  const login=auth.login(db,email,'Renew123!');assert.equal(login.twoFactorRequired,true);assert.equal(login.token,undefined);
  assert.ok(a.verify2fa(db,{challengeToken:login.challengeToken,code:totp.codeAt(s.secret,step)}).token);
}finally{db.close();}});
test('MEJ-02: no se aceptan recuperaciones para el correo anterior ni tokens sin correo asociado',async()=>{const db=setup();try{
  const email='pasajero@voybus.local';await a.forgot(db,{email});const resetMail=activeResetMail(db,email);
  await a.editProfile(db,1,{email:'reset-changed@voybus.local'});a.verifyEmail(db,{email:'reset-changed@voybus.local',code:latestActive(db,'reset-changed@voybus.local').code});
  assert.throws(()=>a.reset(db,{...resetBody,email,code:resetMail.code}),expectCode('INVALID_RESET_CODE'));
  assert.throws(()=>a.reset(db,{...resetBody,token:resetMail.token}),expectCode('INVALID_TOKEN'));
  const raw=crypto.randomBytes(32).toString('base64url');db.prepare("INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES(?,1,'reset',?)").run(crypto.createHash('sha256').update(raw).digest('hex'),new Date(Date.now()+60000).toISOString());
  assert.throws(()=>a.reset(db,{...resetBody,token:raw}),expectCode('INVALID_TOKEN'));
}finally{db.close();}});
