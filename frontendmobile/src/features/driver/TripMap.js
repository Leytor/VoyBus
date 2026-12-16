import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { colors } from '../martin-common/theme';

const DEFAULT_REGION = { latitude: -23.645, longitude: -70.4, latitudeDelta: 0.12, longitudeDelta: 0.08 };
const point = ({ latitude, longitude }) => ({ latitude, longitude });
const valid = (p) => p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude);

/** El usuario puede mover el mapa libremente; la cámara no sigue cada lectura del GPS. */
export default function TripMap({ geometry, stops, lastPassedSequence, requestedSequences, position, lineColor, cameraCommand }) {
  const map = useRef(null);
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [baseOnly, setBaseOnly] = useState(false);
  const [diagnostic, setDiagnostic] = useState(true);
  const didFit = useRef(false);
  const didCenter = useRef(false);
  const userMoved = useRef(false);
  const lastCommand = useRef(null);
  const routePoints = (geometry || []).filter(valid).map(point);
  const validStops = (stops || []).filter(valid);

  useEffect(() => {
    if (baseOnly || !ready || !map.current) return;
    const coords = [...routePoints, ...validStops.map(point)];
    function fitRoute() {
      if (coords.length > 1) {
        map.current?.fitToCoordinates(coords, { edgePadding: { top: 70, right: 30, bottom: 100, left: 30 }, animated: true });
      } else if (coords.length === 1) {
        map.current?.animateToRegion({ ...coords[0], latitudeDelta: 0.04, longitudeDelta: 0.04 }, 350);
      } else return false;
      return true;
    }
    function centerPosition() {
      if (!valid(position)) return false;
      map.current?.animateToRegion({ ...point(position), latitudeDelta: 0.015, longitudeDelta: 0.015 }, 350);
      return true;
    }
    if (cameraCommand && lastCommand.current !== cameraCommand) {
      const applied = cameraCommand.kind === 'position' ? centerPosition() : fitRoute();
      if (__DEV__) console.log(`[VoyBus mapa conductor] cámara ${cameraCommand.kind}: ${applied ? "aplicada" : "sin coordenadas"}`);
      if (applied) {
        lastCommand.current = cameraCommand;
        didFit.current = true;
        didCenter.current = true;
      }
      return;
    }
    if (userMoved.current) return;
    if (!didCenter.current && centerPosition()) {
      didCenter.current = true;
      didFit.current = true;
    } else if (!didFit.current && fitRoute()) {
      didFit.current = true;
    }
  }, [baseOnly, ready, geometry, stops, position, cameraCommand]);

  function switchMode() {
    setReady(false);
    setLoaded(false);
    didFit.current = false;
    didCenter.current = false;
    userMoved.current = false;
    lastCommand.current = null;
    setBaseOnly((value) => !value);
  }

  return (
    <View style={styles.root}>
      <View style={styles.slot} collapsable={false} onLayout={({ nativeEvent }) => {
        const { width, height } = nativeEvent.layout;
        setSize((old) => old.width === width && old.height === height ? old : { width, height });
      }}>
        {size.width > 0 && size.height > 0 ? <MapView
        key={baseOnly ? 'base' : 'trip'}
        ref={map}
        style={{ width: size.width, height: size.height }}
        initialRegion={DEFAULT_REGION}
        accessibilityLabel="Mapa del recorrido"
        toolbarEnabled={false}
        scrollEnabled
        zoomEnabled
        rotateEnabled
        pitchEnabled
        onMapReady={() => {
          if (__DEV__) console.log('[VoyBus mapa conductor] onMapReady');
          setReady(true);
        }}
        onMapLoaded={() => {
          if (__DEV__) console.log('[VoyBus mapa conductor] onMapLoaded');
          setLoaded(true);
          setReady(true);
        }}
        onLayout={({ nativeEvent }) => {
          const { width, height } = nativeEvent.layout;
          if (__DEV__) console.log(`[VoyBus mapa conductor] tamaño ${width} x ${height}`);
        }}
        onPanDrag={() => { userMoved.current = true; }}
        onRegionChangeComplete={(_region, details) => { if (details?.isGesture) userMoved.current = true; }}
      >
        {!baseOnly && routePoints.length > 1 ? (
          <Polyline coordinates={routePoints} strokeColor={lineColor || colors.secondary} strokeWidth={5} />
        ) : null}
        {!baseOnly && validStops.map((stop) => {
          const passed = stop.sequence <= (lastPassedSequence || 0);
          const requested = requestedSequences?.has(stop.sequence);
          return (
            <Marker key={stop.sequence} coordinate={point(stop)} title={`${stop.sequence}. ${stop.name}`} tracksViewChanges={false}>
              <View style={[styles.stop, passed && styles.stopPassed, requested && styles.stopRequested]}>
                <Text style={styles.stopText}>{stop.sequence}</Text>
              </View>
            </Marker>
          );
        })}
        {!baseOnly && valid(position) ? <Marker coordinate={point(position)} title="Tu última posición GPS" pinColor={colors.primary} /> : null}
        </MapView> : <Text style={styles.status}>Esperando dimensiones del mapa.</Text>}
      </View>
      <View style={styles.diagnostic}>
        {diagnostic ? <>
          <Text style={styles.status}>MEJ-04c · {Math.round(size.width)} × {Math.round(size.height)} · Ready: {ready ? 'sí' : 'no'} · Loaded: {loaded ? 'sí' : 'no'}</Text>
          <Text style={styles.status}>{baseOnly ? 'Mapa base (sin datos)' : `Viaje: ${routePoints.length} puntos · ${validStops.length} paraderos · GPS: ${valid(position) ? 'sí' : 'no'}`}</Text>
        </> : null}
        <View style={styles.actions}>
          {diagnostic ? <Pressable accessibilityRole="button" onPress={switchMode} style={styles.action}><Text style={styles.actionText}>{baseOnly ? 'Volver al mapa del viaje' : 'Probar mapa base'}</Text></Pressable> : null}
          <Pressable accessibilityRole="button" onPress={() => { if (diagnostic && baseOnly) switchMode(); setDiagnostic((v) => !v); }} style={styles.action}><Text style={styles.actionText}>{diagnostic ? 'Ocultar diagnóstico' : 'Diagnóstico'}</Text></Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0, backgroundColor: colors.background },
  slot: { flex: 1, minHeight: 0, overflow: 'hidden', backgroundColor: colors.background },
  diagnostic: { paddingHorizontal: 8, paddingVertical: 4, backgroundColor: colors.white, borderTopWidth: 1, borderColor: colors.border },
  status: { fontSize: 11, color: colors.text },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  action: { paddingVertical: 7, paddingHorizontal: 4 },
  actionText: { color: colors.secondary, fontWeight: '700', fontSize: 12 },
  stop: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.secondary, alignItems: 'center', justifyContent: 'center' },
  stopPassed: { borderColor: colors.border, opacity: 0.6 },
  stopRequested: { backgroundColor: colors.warning, borderColor: colors.primaryDark },
  stopText: { fontSize: 11, fontWeight: '800', color: colors.text },
});
