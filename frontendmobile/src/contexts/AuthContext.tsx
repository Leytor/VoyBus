import React,{createContext,useContext,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {AppState} from 'react-native';
import {api,ApiError,getToken,setToken} from '../lib/api';
import {Actor,SessionUser} from '../lib/types';
type LoginData={token:string;user:SessionUser}|{twoFactorRequired:true;challengeToken:string;expiresAt:string};
type AuthState={actor:Actor|null;ready:boolean;signIn:(email:string,password:string)=>Promise<string|null>;completeTwoFactor:(challengeToken:string,code:string)=>Promise<void>;ensureGuest:()=>Promise<void>;signOut:()=>Promise<void>};
const Context=createContext<AuthState|null>(null);
export function AuthProvider({children}:{children:React.ReactNode}){
 const [actor,setActor]=useState<Actor|null>(null),[ready,setReady]=useState(false);const generation=useRef(0);
 useEffect(()=>{let mounted=true;const restore=async()=>{const current=generation.current;try{if(!await getToken())return;const value=await api<{data:Actor}>('/auth/me');if(mounted&&generation.current===current)setActor(value.data);}catch(error){if(error instanceof ApiError&&error.status===401&&generation.current===current){await setToken(null);if(mounted)setActor(null);}}finally{if(mounted)setReady(true);}};void restore();const sub=AppState.addEventListener('change',s=>{if(s==='active')void restore();});return()=>{mounted=false;sub.remove();};},[]);
 const store=useCallback(async(data:{token:string;user:SessionUser})=>{generation.current++;await setToken(data.token);setActor({actorType:'user',user:data.user});},[]);
 const signIn=useCallback(async(email:string,password:string)=>{const r=await api<{data:LoginData}>('/auth/login',{method:'POST',body:{email,password},authenticate:false});if('twoFactorRequired' in r.data)return r.data.challengeToken;await store(r.data);return null;},[store]);
 const completeTwoFactor=useCallback(async(challengeToken:string,code:string)=>{const r=await api<{data:{token:string;user:SessionUser}}>('/auth/2fa/verify',{method:'POST',body:{challengeToken,code},authenticate:false});await store(r.data);},[store]);
 const ensureGuest=useCallback(async()=>{if(actor)return;const r=await api<{data:{token:string}}>('/auth/guest',{method:'POST',authenticate:false});generation.current++;await setToken(r.data.token);setActor({actorType:'guest',role:'guest'});},[actor]);
 const signOut=useCallback(async()=>{generation.current++;const token=await getToken();await setToken(null);setActor(null);if(token)void api('/auth/logout',{method:'POST',tokenOverride:token}).catch(()=>{/* Salida local aun sin red. */});},[]);
 const value=useMemo(()=>({actor,ready,signIn,completeTwoFactor,ensureGuest,signOut}),[actor,ready,signIn,completeTwoFactor,ensureGuest,signOut]);return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useAuth(){const v=useContext(Context);if(!v)throw Error('AuthProvider no está montado.');return v;}
