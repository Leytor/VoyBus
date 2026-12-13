import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { Badge, Banner, Button, Card, Field, OptionPicker, ScreenState, styles } from '../martin-common/ui';
import { ChipGroup, ToggleRow } from '../martin-common/controls';
import { colors, radius, spacing } from '../martin-common/theme';
import MapCanvas from '../martin-common/MapCanvas';
import { useSubmit } from '../martin-common/useSubmit';

const DAYS = [
  { value: 1, label: 'Lu' }, { value: 2, label: 'Ma' }, { value: 3, label: 'Mi' }, { value: 4, label: 'Ju' },
  { value: 5, label: 'Vi' }, { value: 6, label: 'Sá' }, { value: 7, label: 'Do' },
];
const DIRECTIONS = [{ value: 'outbound', label: 'Ida' }, { value: 'inbound', label: 'Regreso' }];

/**
 * ADM-01: crear/editar recorrido de una línea: sentido, días y horario de servicio,
 * paraderos en orden (agregar, subir, bajar, quitar) y vista previa en el mapa.
 * Sin geometría explícita, el trazado se arma uniendo los paraderos en orden.
 * Los viajes en curso conservan su trazado original (instantánea al iniciar).
 */
export default function RouteFormScreen() {
  const params = useLocalSearchParams();
  const routeId = params.routeId ? Number(params.routeId) : null;
  const api = useMartinApi();
  const router = useRouter();
  const [route, setRoute] = useState(null);
  const [lineId, setLineId] = useState(params.lineId ? Number(params.lineId) : null);
  const [form, setForm] = useState({
    direction: 'outbound', serviceDays: [1, 2, 3, 4, 5], startTimeLocal: '06:30', endTimeLocal: '22:00',
    startLabel: '', endLabel: '', enabled: true,
  });
  const [stopIds, setStopIds] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const save = useSubmit();
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const stops = await api.getAdminStops({ includeInactive: 'false' });
        let current = null;
        if (routeId) {
          current = await api.getAdminRoute(routeId);
          // Un paradero desactivado que ya estaba en el recorrido se muestra igual.
          current.stops.filter((s) => !s.active).forEach((s) => stops.push(s));
        }
        if (!alive) return;
        setCatalog(stops);
        if (current) {
          setRoute(current);
          setLineId(current.lineId);
          setForm({
            direction: current.direction, serviceDays: current.serviceDays, startTimeLocal: current.startTimeLocal,
            endTimeLocal: current.endTimeLocal, startLabel: current.startLabel, endLabel: current.endLabel, enabled: current.enabled,
          });
          setStopIds(current.stops.map((s) => s.id));
        }
      } catch (e) {
        if (alive) setLoadError(e);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [api, routeId]);

  const byId = useMemo(() => new Map(catalog.map((s) => [s.id, s])), [catalog]);
  const ordered = stopIds.map((id) => byId.get(id)).filter(Boolean);
  const available = catalog.filter((s) => s.active && !stopIds.includes(s.id));
  const color = route ? route.line.colorHex : colors.secondary;

  const move = (index, delta) => setStopIds((ids) => {
    const next = ids.slice();
    const target = index + delta;
    if (target < 0 || target >= next.length) return ids;
    [next[index], next[target]] = [next[target], next[index]];
    return next;
  });
  const remove = (id) => setStopIds((ids) => ids.filter((x) => x !== id));
  const add = (id) => setStopIds((ids) => (ids.includes(id) ? ids : [...ids, id]));

  async function submit() {
    const body = {
      direction: form.direction, serviceDays: form.serviceDays, startTimeLocal: form.startTimeLocal,
      endTimeLocal: form.endTimeLocal, stopIds,
    };
    // Etiquetas vacías o sin cambios: el backend usa el primer y último paradero.
    if (form.startLabel.trim() && (!route || form.startLabel !== route.startLabel)) body.startLabel = form.startLabel.trim();
    if (form.endLabel.trim() && (!route || form.endLabel !== route.endLabel)) body.endLabel = form.endLabel.trim();
    if (routeId) body.enabled = form.enabled;
    else body.lineId = lineId;
    const saved = await save.submit(() => (routeId ? api.updateRoute(routeId, body) : api.createRoute(body)));
    if (saved) router.back();
  }

  if (loading || loadError) return <ScreenState loading={loading} error={loadError} />;

  const markers = [
    ...available.map((s) => ({
      key: `a${s.id}`, latitude: s.latitude, longitude: s.longitude, color: colors.muted, small: true,
      title: `${s.code} · ${s.name} (tocar para agregar)`, onPress: () => add(s.id),
    })),
    ...ordered.map((s, i) => ({
      key: `o${s.id}`, latitude: s.latitude, longitude: s.longitude, color, label: String(i + 1), title: `${i + 1}. ${s.name}`,
    })),
  ];

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={local.map}>
        <MapCanvas
          markers={markers}
          polylines={[{ key: 'route', coordinates: ordered.map((s) => ({ latitude: s.latitude, longitude: s.longitude })), color }]}
          fitKey={routeId || 'new'}
          accessibilityLabel="Vista previa del recorrido"
        />
      </View>
      {route ? (
        <View style={styles.row}>
          <Badge text={route.line.code} color={route.line.colorHex} />
          <Text style={styles.subtitle}>{route.line.name}</Text>
          {route.activeTrips ? <Badge text={`${route.activeTrips} viajes en curso`} tone="info" /> : null}
        </View>
      ) : null}
      {route && route.activeTrips ? (
        <Banner tone="info" text="Los viajes en curso mantienen el trazado con que partieron; los cambios aplican a los siguientes." />
      ) : null}

      <Card>
        <ChipGroup label="Sentido" options={DIRECTIONS} value={form.direction} onChange={set('direction')} />
        <ChipGroup label="Días de servicio" options={DAYS} value={form.serviceDays} onChange={set('serviceDays')} multi />
        {save.fieldErrors.serviceDays ? <Text style={local.error}>{save.fieldErrors.serviceDays}</Text> : null}
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Field label="Inicio (HH:MM)" value={form.startTimeLocal} onChangeText={set('startTimeLocal')} maxLength={5}
              error={save.fieldErrors.startTimeLocal} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="Término (HH:MM)" value={form.endTimeLocal} onChangeText={set('endTimeLocal')} maxLength={5}
              error={save.fieldErrors.endTimeLocal} />
          </View>
        </View>
        <Field label="Etiqueta de origen (opcional)" value={form.startLabel} onChangeText={set('startLabel')} maxLength={80}
          placeholder="Por defecto: primer paradero" error={save.fieldErrors.startLabel} />
        <Field label="Etiqueta de destino (opcional)" value={form.endLabel} onChangeText={set('endLabel')} maxLength={80}
          placeholder="Por defecto: último paradero" error={save.fieldErrors.endLabel} />
        {routeId ? <ToggleRow label="Recorrido habilitado" value={form.enabled} onChange={set('enabled')} /> : null}
      </Card>

      <Card>
        <Text style={styles.subtitle}>Paraderos en orden ({ordered.length})</Text>
        <Text style={styles.muted}>Mínimo 2. Toca un punto gris del mapa o usa la lista para agregar.</Text>
        {save.fieldErrors.stopIds ? <Text style={local.error}>{save.fieldErrors.stopIds}</Text> : null}
        {ordered.map((s, i) => (
          <View key={s.id} style={local.stopRow}>
            <Text style={[styles.text, { flex: 1 }]}>{i + 1}. {s.name}{s.active ? '' : ' (desactivado)'}</Text>
            <Button title="↑" compact variant="ghost" accessibilityLabel={`Subir ${s.name}`} disabled={i === 0} onPress={() => move(i, -1)} />
            <Button title="↓" compact variant="ghost" accessibilityLabel={`Bajar ${s.name}`} disabled={i === ordered.length - 1} onPress={() => move(i, 1)} />
            <Button title="✕" compact variant="ghost" accessibilityLabel={`Quitar ${s.name}`} onPress={() => remove(s.id)} />
          </View>
        ))}
        <OptionPicker
          label="Agregar paradero al final"
          value={null}
          options={available.map((s) => ({ value: s.id, label: `${s.code} · ${s.name}` }))}
          onChange={add}
          placeholder="Elegir paradero…"
        />
      </Card>

      <Banner text={save.error} />
      <Button title={routeId ? 'Guardar recorrido' : 'Crear recorrido'} loading={save.busy} onPress={submit}
        disabled={!routeId && !lineId} />
    </ScrollView>
  );
}

const local = StyleSheet.create({
  map: { height: 300, borderRadius: radius.lg, overflow: 'hidden' },
  stopRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderBottomWidth: 1, borderBottomColor: colors.background },
  error: { color: colors.primaryDark, fontSize: 13 },
});
