import React from 'react';
import {ActivityIndicator,View} from 'react-native';
import {Redirect,Stack} from 'expo-router';
import {NotificationsScreen} from '../../features/notifications';
import {useAuth} from '../../contexts/AuthContext';

// NTF-01/02/03: una sola ruta; la bandeja depende del rol de la sesión (pasajero, invitado, conductor o administrador).
export default function Route(){
  const {actor,ready}=useAuth();
  if(!ready)return <View style={{flex:1,alignItems:'center',justifyContent:'center'}}><ActivityIndicator accessibilityLabel="Cargando"/></View>;
  if(!actor)return <Redirect href="/sign-in"/>;
  const role=actor.actorType==='guest'?'guest':actor.user.role;
  return <><Stack.Screen options={{title:'Avisos'}}/><NotificationsScreen role={role}/></>;
}
