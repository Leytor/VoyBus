import { useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { usePolling } from '../martin-common/usePolling';
import { Badge, Banner, Button, Card, Field, ScreenState, styles } from '../martin-common/ui';
import { ChipGroup } from '../martin-common/controls';
import { colors, spacing } from '../martin-common/theme';
import { INCIDENT_CATEGORY, directionLabel, formatDateTime } from '../martin-common/format';
import { useSubmit } from '../martin-common/useSubmit';

const FILTERS = [{ value: 'open', label: 'Abiertas' }, { value: 'resolved', label: 'Resueltas' }, { value: '', label: 'Todas' }];

/** VEH-03 / ADM-02: incidencias informadas por los conductores y su resolución. */
export default function IncidentsScreen() {
  const api = useMartinApi();
  const { incidentId } = useLocalSearchParams();
  const highlighted = incidentId ? Number(incidentId) : null;
  const [status, setStatus] = useState(highlighted ? '' : 'open');
  const polling = usePolling(() => api.getIncidents({ status: status || undefined }), { intervalMs: 15000 });
  const items = polling.data || [];
  const sorted = highlighted ? [...items].sort((a, b) => (b.id === highlighted) - (a.id === highlighted)) : items;

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={sorted}
      keyExtractor={(i) => String(i.id)}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={{ gap: spacing.sm }}>
          <ChipGroup options={FILTERS} value={status} onChange={(v) => { setStatus(v); setTimeout(polling.refresh, 0); }} />
          {polling.error && polling.data ? <Banner text={polling.error.message} tone="warning" /> : null}
        </View>
      }
      ListEmptyComponent={
        <ScreenState loading={polling.loading && !polling.data} error={!polling.data ? polling.error : null}
          onRetry={polling.refresh} empty emptyText="No hay incidencias." />
      }
      renderItem={({ item }) => (
        <IncidentCard item={item} highlighted={item.id === highlighted} api={api} onResolved={polling.refresh} />
      )}
    />
  );
}

function IncidentCard({ item, highlighted, api, onResolved }) {
  const [notes, setNotes] = useState('');
  const [open, setOpen] = useState(false);
  const save = useSubmit();

  async function resolve() {
    const result = await save.submit(() => api.resolveIncident(item.id, { resolutionNotes: notes }));
    if (result) {
      setOpen(false);
      await onResolved();
    }
  }

  return (
    <Card style={highlighted ? { borderWidth: 2, borderColor: colors.primary } : undefined}>
      <View style={styles.row}>
        <Badge text={item.status === 'open' ? 'Abierta' : 'Resuelta'} tone={item.status === 'open' ? 'danger' : 'success'} />
        <Badge text={INCIDENT_CATEGORY[item.category]} tone="info" />
        {item.vehicle ? <Text style={styles.subtitle}>{item.vehicle.code}</Text> : null}
      </View>
      <Text style={styles.text}>{item.description}</Text>
      {item.route ? (
        <Text style={styles.muted}>Línea {item.route.line.code} · {directionLabel(item.route.direction)}</Text>
      ) : null}
      <Text style={styles.muted}>Informada por {item.reportedBy.fullName} · {formatDateTime(item.createdAt)}</Text>
      {item.status === 'resolved' ? (
        <Text style={styles.muted}>
          Resuelta {formatDateTime(item.resolvedAt)}{item.resolvedBy ? ` por ${item.resolvedBy.fullName}` : ''}: {item.resolutionNotes}
        </Text>
      ) : open ? (
        <>
          <Field label="Cómo se resolvió" value={notes} onChangeText={setNotes} multiline maxLength={500}
            error={save.fieldErrors.resolutionNotes} />
          <Banner text={save.error} />
          <Button title="Marcar como resuelta" loading={save.busy} onPress={resolve} />
          <Button title="Cancelar" variant="ghost" compact onPress={() => setOpen(false)} />
        </>
      ) : (
        <Button title="Resolver" compact variant="secondary" onPress={() => setOpen(true)} />
      )}
    </Card>
  );
}
