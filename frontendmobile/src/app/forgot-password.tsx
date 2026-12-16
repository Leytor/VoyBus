import React,{useState} from 'react';
import {router} from 'expo-router';
import {ActionButton,Notice,Panel,Screen,TextField,Title,Warning} from '../components/UI';
import {api} from '../lib/api';

export default function Forgot(){
  const [email,setEmail]=useState(''),[code,setCode]=useState('');
  const [newPassword,setPassword]=useState(''),[newPasswordConfirmation,setConfirmation]=useState('');
  const [msg,setMsg]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [requested,setRequested]=useState(false),[updated,setUpdated]=useState(false);
  async function run(fn:()=>Promise<void>){
    setBusy(true);setError('');setMsg('');
    try{await fn();}catch(err){setError(err instanceof Error?err.message:'Error');}finally{setBusy(false);}
  }
  return <Screen>
    <Title>Recuperar contraseña</Title>
    <Notice message="Solicita un código de seis dígitos, válido durante 10 minutos. También puedes restablecer tu contraseña mediante el enlace del mensaje. En modo demo, consulta la bandeja local del backend."/>
    {msg?<Notice message={msg}/>:null}{error?<Warning message={error}/>:null}
    {!updated?<>
      <Panel>
        <TextField label="Correo verificado" keyboardType="email-address" placeholder="correo@ejemplo.cl" value={email} onChangeText={v=>{setEmail(v);setCode('');setRequested(false);}}/>
        <ActionButton label={busy?'Procesando...':requested?'Solicitar otro código':'Solicitar código de recuperación'} disabled={busy||!email.trim()} onPress={()=>void run(async()=>{
          const target=email.trim();
          await api('/auth/password/forgot',{method:'POST',authenticate:false,body:{email:target}});
          setRequested(true);setCode('');setMsg('Si la cuenta existe y está verificada, se generó un mensaje de recuperación.');
        })}/>
      </Panel>
      <Panel>
        <TextField label="Código de seis dígitos" keyboardType="number-pad" maxLength={6} placeholder="000000" value={code} onChangeText={v=>setCode(v.replace(/\D/g,'').slice(0,6))}/>
        <TextField label="Nueva contraseña" placeholder="8–15 caracteres" secureTextEntry value={newPassword} onChangeText={setPassword}/>
        <TextField label="Confirmar contraseña" placeholder="Repite la contraseña" secureTextEntry value={newPasswordConfirmation} onChangeText={setConfirmation}/>
        <ActionButton label={busy?'Procesando...':'Restablecer contraseña'} disabled={busy||!email.trim()||code.length!==6||!newPassword||!newPasswordConfirmation} onPress={()=>void run(async()=>{
          await api('/auth/password/reset',{method:'POST',authenticate:false,body:{email:email.trim(),code,newPassword,newPasswordConfirmation}});
          setCode('');setPassword('');setConfirmation('');setUpdated(true);setMsg('Tu contraseña fue actualizada.');
        })}/>
      </Panel>
    </>:null}
    <ActionButton label="Volver a iniciar sesión" variant="outline" onPress={()=>router.replace('/sign-in')}/>
  </Screen>;
}
