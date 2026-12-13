import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { Badge, Banner, Button, Card, Field, ScreenState, confirmAction, styles } from '../martin-common/ui';
import { ChipGroup } from '../martin-common/controls';
import { spacing } from '../martin-common/theme';
import { directionLabel } from '../martin-common/format';
import { martinRoutes } from '../martin-common/routes';
import { useSubmit } from '../martin-common/useSubmit';
import { LINE_STATUS } from './NetworkScreen';

const PALETTE = ['#C62828', '#1565C0', '#2E7D32', '#6A1B9A', '#EF6C00', '#00838F', '#4E342E', '#AD1457'];
const STATUS_OPTIONS = Object.entries(LINE_STATUS).map(([value, label]) => ({ value, label }));

/** ADM-01: crear/editar línea (código, nombre, color, estado) y ver sus recorridos. */
export default function LineFormScreen() {
  const { lineId: lineIdParam } = useLocalSearchParams();
  const lineId = lineIdParam ? Number(lineIdParam) : null;
  const api = useMartinApi();
  const router = useRouter();
  const [form, setForm] = useState({ code: '', name: '', colorHex: PALETTE[0], status: 'active' });
  const [line, setLine] = useState(null);
  const [loading, setLoading] = useState(Boolean(lineId));
  const [loadError, setLoadError] = useState(null);
  const save = useSubmit();
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!lineId) return;
    api.getAdminLine(lineId)
      .then((l) => { setLine(l); setForm({ code: l.code, name: l.name, colorHex: l.colorHex, status: l.status }); })
      .catch(setLoadError)
      .finally(() => setLoading(false));
  }, [api, lineId]);

  async function submit() {
    if (lineId && form.status === 'suspended' && line.status !== 'suspended') {
      const ok = await confirmAction('Suspender línea', 'Se avisará a los pasajeros que la tienen en favoritos. ¿Continuar?');
      if (!ok) return;
    }
    const saved = await save.submit(() => (lineId ? api.updateLine(lineId, form) : api.createLine(form)));
    if (saved) {
      if (lineId) router.back();
      else router.replace(martinRoutes.adminLine(saved.id));
    }
  }

  if (loading || loadError) return <ScreenState loading={loading} error={loadError} />;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card>
        <Field label="Código" value={form.code} onChangeText={set('code')} autoCapitalize="characters" maxLength={16}
          error={save.fieldErrors.code} />
        <Field label="Nombre" value={form.name} onChangeText={set('name')} maxLength={80} error={save.fieldErrors.name} />
        <ChipGroup label="Color" value={form.colorHex} onChange={set('colorHex')}
          options={PALETTE.map((c) => ({ value: c, label: c, color: c }))} />
        <Field label="Color personalizado (#RRGGBB)" value={form.colorHex} onChangeText={set('colorHex')} maxLength={7}
          autoCapitalize="characters" error={save.fieldErrors.colorHex} />
        <ChipGroup label="Estado" options={STATUS_OPTIONS} value={form.status} onChange={set('status')} />
        <Banner text={save.error} />
        <Button title={lineId ? 'Guardar cambios' : 'Crear línea'} loading={save.busy} onPress={submit} />
      </Card>

      {line ? (
        <Card>
          <View style={[styles.row, { justifyContent: 'space-between' }]}>
            <Text style={styles.subtitle}>Recorridos</Text>
            <Button title="Nuevo recorrido" compact onPress={() => router.push(martinRoutes.adminRoute({ lineId }))} />
          </View>
          {line.routes.length === 0 ? <Text style={styles.muted}>Sin recorridos.</Text> : null}
          {line.routes.map((r) => (
            <Pressable key={r.id} accessibilityRole="button" onPress={() => router.push(martinRoutes.adminRoute({ routeId: r.id }))}
              style={{ paddingVertical: spacing.sm, gap: 2 }}>
              <View style={styles.row}>
                <Text style={styles.text}>{directionLabel(r.direction)}: {r.startLabel} → {r.endLabel}</Text>
                <Badge text={r.enabled ? 'Habilitado' : 'Deshabilitado'} tone={r.enabled ? 'success' : 'neutral'} />
              </View>
              <Text style={styles.muted}>{r.stopsCount} paraderos · {r.startTimeLocal}–{r.endTimeLocal}</Text>
            </Pressable>
          ))}
        </Card>
      ) : null}
    </ScrollView>
  );
}
