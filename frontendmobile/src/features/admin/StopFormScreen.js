import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { Banner, Button, Card, Field, ScreenState, styles } from '../martin-common/ui';
import { ToggleRow } from '../martin-common/controls';
import { radius } from '../martin-common/theme';
import MapCanvas from '../martin-common/MapCanvas';
import { useSubmit } from '../martin-common/useSubmit';

/**
 * ADM-01: crear/editar paradero. La ubicación se fija tocando el mapa (o escribiendo
 * las coordenadas); el backend valida que esté dentro de la zona de servicio.
 */
export default function StopFormScreen() {
  const { stopId: stopIdParam } = useLocalSearchParams();
  const stopId = stopIdParam ? Number(stopIdParam) : null;
  const api = useMartinApi();
  const router = useRouter();
  const [form, setForm] = useState({ code: '', name: '', latitude: '', longitude: '', active: true });
  const [stop, setStop] = useState(null);
  const [loading, setLoading] = useState(Boolean(stopId));
  const [loadError, setLoadError] = useState(null);
  const save = useSubmit();
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!stopId) return;
    api.getAdminStop(stopId)
      .then((s) => {
        setStop(s);
        setForm({ code: s.code, name: s.name, latitude: String(s.latitude), longitude: String(s.longitude), active: s.active });
      })
      .catch(setLoadError)
      .finally(() => setLoading(false));
  }, [api, stopId]);

  const lat = Number(form.latitude);
  const lng = Number(form.longitude);
  const hasPoint = form.latitude !== '' && form.longitude !== '' && Number.isFinite(lat) && Number.isFinite(lng);

  async function submit() {
    const body = { code: form.code, name: form.name, latitude: lat, longitude: lng, active: form.active };
    const saved = await save.submit(() => (stopId ? api.updateStop(stopId, body) : api.createStop(body)));
    if (saved) router.back();
  }

  if (loading || loadError) return <ScreenState loading={loading} error={loadError} />;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={local.map}>
        <MapCanvas
          fitKey={stop ? stop.id : undefined}
          onPress={(c) => setForm((f) => ({ ...f, latitude: c.latitude.toFixed(6), longitude: c.longitude.toFixed(6) }))}
          markers={hasPoint ? [{ key: 'stop', latitude: lat, longitude: lng, label: 'P', title: form.name || 'Paradero' }] : []}
          accessibilityLabel="Mapa: toca para ubicar el paradero"
        />
      </View>
      <Text style={styles.muted}>Toca el mapa para ubicar el paradero.</Text>
      <Card>
        <Field label="Código" value={form.code} onChangeText={set('code')} autoCapitalize="characters" maxLength={16}
          error={save.fieldErrors.code} />
        <Field label="Nombre" value={form.name} onChangeText={set('name')} maxLength={80} error={save.fieldErrors.name} />
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Field label="Latitud" value={form.latitude} onChangeText={set('latitude')} keyboardType="numeric"
              error={save.fieldErrors.latitude} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Longitud" value={form.longitude} onChangeText={set('longitude')} keyboardType="numeric"
              error={save.fieldErrors.longitude} />
          </View>
        </View>
        {stopId ? (
          <ToggleRow label="Paradero activo" value={form.active} onChange={set('active')}
            hint="No se puede desactivar si está en un recorrido habilitado." />
        ) : null}
        <Banner text={save.error} />
        <Button title={stopId ? 'Guardar cambios' : 'Crear paradero'} loading={save.busy} onPress={submit} />
      </Card>
    </ScrollView>
  );
}

const local = StyleSheet.create({
  map: { height: 300, borderRadius: radius.lg, overflow: 'hidden' },
});
