import React,{useCallback,useState} from 'react';
import {Text,Pressable,View,ScrollView} from 'react-native';
import {router,useLocalSearchParams,useFocusEffect} from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import {ActionButton,Loading,Panel,Screen,Title,Warning,useTextStyles} from '../../components/UI';
import {SafeAreaView} from 'react-native-safe-area-context';
import {RouteMap} from '../../components/RouteMap';
import {api,directionLabel} from '../../lib/api';
import {Route} from '../../lib/types';
import {usePalette} from '../../lib/theme';
export default function RouteScreen(){
  const textStyles=useTextStyles();const colors=usePalette();
  const {routeId}=useLocalSearchParams<{routeId:string}>();
  const [data,setData]=useState<Route|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState('');
  useFocusEffect(useCallback(()=>{
    let alive=true;api<{data:Route}>(`/routes/${routeId}`,{authenticate:false})
      .then(r=>{if(alive){setData(r.data);setError('');}}).catch(e=>{if(alive)setError(e instanceof Error?e.message:'Error al consultar el recorrido.');}).finally(()=>{if(alive)setLoading(false);});
    return()=>{alive=false;};
  },[routeId]));
  const [expanded,setExpanded]=useState(false);
  if(!data)return <Screen>{loading?<Loading/>:null}{error?<Warning message={error}/>:null}
    </Screen>;
  return <SafeAreaView edges={['bottom']} style={{flex:1,backgroundColor:colors.background}}><View style={{flex:1,minHeight:170}}><RouteMap fill geometry={data.geometry} stops={data.stops.map(s=>({id:s.stopId,latitude:s.latitude,longitude:s.longitude,name:s.name,code:s.code}))} lineColor={data.lineColorHex} onSelectStop={id=>router.push({pathname:'/stops/[stopId]',params:{stopId:String(id)}})}/></View><View style={{maxHeight:expanded?'65%':'42%',padding:12,backgroundColor:colors.white}}><ActionButton label={expanded?'Reducir paraderos':'Ampliar paraderos'} variant="outline" onPress={()=>setExpanded(!expanded)}/><ScrollView><Title subtitle={`${data.lineCode} · ${directionLabel(data.direction)}`}>{data.startLabel} → {data.endLabel}</Title>{error?<Warning message={error}/>:null}{data.lineStatus==='suspended'?<Warning message="El servicio de esta línea está suspendido temporalmente."/>:null}
      <Panel><Text style={textStyles.heading}>Paraderos del recorrido</Text><Text style={textStyles.muted}>Orden correspondiente al sentido seleccionado.</Text>
      {data.stops.map(s=><Pressable key={s.routeStopId} accessibilityRole="button" accessibilityLabel={`Ver paradero ${s.code}`} onPress={()=>router.push({pathname:'/stops/[stopId]',params:{stopId:String(s.stopId)}})}
        style={{paddingVertical:12,borderBottomWidth:1,borderBottomColor:colors.surface,flexDirection:'row',alignItems:'center',gap:10}}>
        <View style={{backgroundColor:colors.surface,borderRadius:16,minWidth:30,height:30,alignItems:'center',justifyContent:'center'}}><Text style={{fontWeight:'700',color:colors.ink}}>{s.sequence}</Text></View>
        <View style={{flex:1}}><Text style={textStyles.heading}>{s.name}</Text><Text style={textStyles.muted}>{s.code}</Text></View><Ionicons name="chevron-forward" size={19} color={colors.primary}/>
      </Pressable>)}
      </Panel>
    </ScrollView></View></SafeAreaView>;
}
