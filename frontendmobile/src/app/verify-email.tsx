import React,{useState} from 'react';
import {router,useLocalSearchParams} from 'expo-router';
import {ActionButton,Notice,Panel,Screen,TextField,Title,Warning} from '../components/UI';
import {api} from '../lib/api';

export default function VerifyEmail(){
  const params=useLocalSearchParams<{email?:string}>();
  const [email,setEmail]=useState(params.email||''),[code,setCode]=useState('');
  const [msg,setMsg]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[verified,setVerified]=useState(false);
  async function run(fn:()=>Promise<void>){
    setBusy(true);setError('');setMsg('');
    try{await fn();}catch(err){setError(err instanceof Error?err.message:'Error');}finally{setBusy(false);}
  }
  return <Screen>
    <Title>Verificar correo</Title>
    <Notice message="Introduce el código de seis dígitos recibido por correo. Es válido durante 10 minutos. También puedes confirmar mediante el enlace del mensaje. En modo demo, consulta la bandeja local del backend."/>
    {msg?<Notice message={msg}/>:null}{error?<Warning message={error}/>:null}
    <Panel>
      {!verified?<>
        <TextField label="Correo a verificar" keyboardType="email-address" placeholder="correo@ejemplo.cl" value={email} onChangeText={v=>{setEmail(v);setCode('');}}/>
        <TextField label="Código de seis dígitos" keyboardType="number-pad" maxLength={6} placeholder="000000" value={code} onChangeText={v=>setCode(v.replace(/\D/g,'').slice(0,6))}/>
        <ActionButton label={busy?'Procesando...':'Verificar correo'} disabled={busy||!email.trim()||code.length!==6} onPress={()=>void run(async()=>{await api('/auth/verify-email',{method:'POST',authenticate:false,body:{email:email.trim(),code}});setVerified(true);setMsg('Correo verificado correctamente.');})}/>
        <ActionButton label="Solicitar otro código de registro" disabled={busy||!email.trim()} variant="secondary" onPress={()=>void run(async()=>{await api('/auth/resend-verification',{method:'POST',authenticate:false,body:{email:email.trim()}});setCode('');setMsg('Si corresponde, se generó otro mensaje de verificación.');})}/>
        <Notice message="Si estás verificando un cambio de correo y necesitas otro código, vuelve al perfil y solicita el cambio nuevamente."/>
      </>:null}
      <ActionButton label="Ir al inicio de sesión" variant="outline" onPress={()=>router.replace('/sign-in')}/>
      {router.canGoBack()?<ActionButton label="Volver" variant="outline" onPress={()=>router.back()}/>:null}
    </Panel>
  </Screen>;
}
