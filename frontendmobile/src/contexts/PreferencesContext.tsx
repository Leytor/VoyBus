import React,{createContext,useContext,useEffect,useState} from 'react';
import {useColorScheme} from 'react-native';
import {api} from '../lib/api';
import {useAuth} from './AuthContext';
export type Preferences={language:'es';theme:'light'|'dark'|'system';notificationTypes:{trip:boolean;incidents:boolean;favorites:boolean};shareActivity:boolean};
export const defaults:Preferences={language:'es',theme:'system',notificationTypes:{trip:true,incidents:true,favorites:true},shareActivity:false};
const Context=createContext({preferences:defaults,dark:false,save:async(_:Preferences)=>{}});
export function PreferencesProvider({children}:{children:React.ReactNode}){const {actor}=useAuth();const [preferences,setPreferences]=useState(defaults);const system=useColorScheme();const id=actor?.actorType==='user'?actor.user.id:null;useEffect(()=>{let active=true;setPreferences(defaults);if(id)api<{data:Preferences}>('/me/preferences').then(r=>{if(active)setPreferences(r.data);}).catch(()=>{});return()=>{active=false;};},[id]);const save=async(p:Preferences)=>{const r=await api<{data:Preferences}>('/me/preferences',{method:'PUT',body:p});setPreferences(r.data);};return <Context.Provider value={{preferences,dark:preferences.theme==='dark'||(preferences.theme==='system'&&system==='dark'),save}}>{children}</Context.Provider>;}
export const usePreferences=()=>useContext(Context);
