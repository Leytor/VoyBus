const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const QRCode=require('./vendor/QRCode');
const LEVEL=require('./vendor/QRCode/QRErrorCorrectLevel');
const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function encode(bytes){let bits=0,value=0,out='';for(const b of bytes){value=(value<<8)|b;bits+=8;while(bits>=5){out+=alphabet[(value>>>(bits-5))&31];bits-=5;}}if(bits)out+=alphabet[(value<<(5-bits))&31];return out;}
function decode(s){let bits=0,value=0,out=[];for(const c of s){value=(value<<5)|alphabet.indexOf(c);bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
function key(){if(process.env.ACCOUNT_SECRET_KEY){const k=Buffer.from(process.env.ACCOUNT_SECRET_KEY,'hex');if(k.length!==32)throw Error('ACCOUNT_SECRET_KEY debe contener 64 dígitos hexadecimales');return k;}const file=path.join(__dirname,'../../../data/account-secret.key');fs.mkdirSync(path.dirname(file),{recursive:true});try{fs.writeFileSync(file,crypto.randomBytes(32),{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;}return fs.readFileSync(file);}
function seal(s){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key(),iv);return [iv,c.update(s,'utf8'),c.final(),c.getAuthTag()].map(b=>b.toString('hex')).join(':');}
function open(s){const [iv,body,last,tag]=s.split(':').map(x=>Buffer.from(x,'hex'));const d=crypto.createDecipheriv('aes-256-gcm',key(),iv);d.setAuthTag(tag);return Buffer.concat([d.update(Buffer.concat([body,last])),d.final()]).toString();}
function codeAt(secret,step){const b=Buffer.alloc(8);b.writeBigUInt64BE(BigInt(step));const h=crypto.createHmac('sha1',decode(secret)).update(b).digest();return String((h.readUInt32BE(h[19]&15)&0x7fffffff)%1000000).padStart(6,'0');}
function validStep(secret,code,last=-1,at=Date.now()){if(!/^\d{6}$/.test(String(code)))return null;const current=Math.floor(at/30000);for(const step of [current,current-1,current+1])if(step>last&&crypto.timingSafeEqual(Buffer.from(codeAt(secret,step)),Buffer.from(String(code))))return step;return null;}
function setup(email){const secret=encode(crypto.randomBytes(20));const otpauthUri=`otpauth://totp/VoyBus:${encodeURIComponent(email)}?secret=${secret}&issuer=VoyBus&algorithm=SHA1&digits=6&period=30`;const qr=new QRCode(-1,LEVEL.M);qr.addData(otpauthUri);qr.make();return {secret,otpauthUri,qr:qr.modules.map(row=>row.map(Boolean))};}
// Dominio separado de TOTP: protege códigos cortos frente a una copia de la BD.
function emailCodeDigest(email,code,purpose='verify'){return crypto.createHmac('sha256',key()).update(purpose==='reset'?'voybus:reset-code:v1\0':'voybus:email-code:v1\0').update(email).update('\0').update(code).digest('hex');}
module.exports={setup,seal,open,validStep,codeAt,emailCodeDigest};
