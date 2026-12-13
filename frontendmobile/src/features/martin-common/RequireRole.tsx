import React from 'react';
import {ActivityIndicator,View} from 'react-native';
import {Redirect,Stack} from 'expo-router';
import {useAuth} from '../../contexts/AuthContext';

type StaffRole='driver'|'admin';

/**
 * Protege las rutas de conductor/administrador (las reglas reales se validan en el backend).
 * Usa la sesión compartida de Gianny (useAuth) sin modificar AuthContext.
 * `title` fija el encabezado desde la propia pantalla, sin editar _layout.tsx.
 */
export function RequireRole({role,title,headerRight,children}:{role:StaffRole;title:string;headerRight?:()=>React.ReactNode;children:React.ReactNode}){
  const {actor,ready}=useAuth();
  if(!ready)return <View style={{flex:1,alignItems:'center',justifyContent:'center'}}><ActivityIndicator accessibilityLabel="Cargando"/></View>;
  if(actor?.actorType!=='user'||actor.user.role!==role)return <Redirect href="/sign-in"/>;
  return <><Stack.Screen options={{title,headerRight}}/>{children}</>;
}
