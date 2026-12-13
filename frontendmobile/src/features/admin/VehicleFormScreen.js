import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { Badge, Banner, Button, Card, Field, ScreenState, styles } from '../martin-common/ui';
import { ChipGroup, ToggleRow } from '../martin-common/controls';
import { STATUS_SOURCE, VEHICLE_STATUS, formatDateTime, INCIDENT_CATEGORY } from '../martin-common/format';
import { martinRoutes } from '../martin-common/routes';
import { useSubmit } from '../martin-common/useSubmit';
import { STATUS_TONE } from './FleetScreen';

const STATUS_OPTIONS = Object.entries(VEHICLE_STATUS).map(([value, label]) => ({ value, label }));

/**
 * ADM-02: ficha del vehículo. Datos (código, patente, capacidad, habilitado), cambio de
 * estado operativo con motivo e historial auditado, e incidencias asociadas.
 */
export default function VehicleFormScreen() {
  const { vehicleId: idParam } = useLocalSearchParams();
  const vehicleId = idParam ? Number(idParam) : null;
  const api = useMartinApi();
  const router = useRouter();
  const [form, setForm] = useState({ code: '', plate: '', capacity: '40', enabled: true });
  const [vehicle, setVehicle] = useState(null);
  const [status, setStatus] = useState(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(Boolean(vehicleId));
  const [loadError, setLoadError] = useState(null);
  const save = useSubmit();
  const statusSave = useSubmit();
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  const load = useCallback(async () => {
    if (!vehicleId) return;
    try {
      const v = await api.getAdminVehicle(vehicleId);
      setVehicle(v);
      setStatus(v.status);
      setForm({ code: v.code, plate: v.plate, capacity: String(v.capacity), enabled: v.enabled });
    } catch (e) {
      setLoadError(e);
    } finally {
      setLoading(false);
    }
  }, [api, vehicleId]);
  useEffect(() => { load(); }, [load]);

  async function submit() {
    const body = { code: form.code, plate: form.plate, capacity: Number(form.capacity) };
    if (vehicleId) body.enabled = form.enabled;
    const saved = await save.submit(() => (vehicleId ? api.updateVehicle(vehicleId, body) : api.createVehicle(body)));
    if (saved) {
      if (vehicleId) await load();
      else router.replace(martinRoutes.adminVehicle(saved.id));
    }
  }

  async function changeStatus() {
    const result = await statusSave.submit(() => api.changeVehicleStatus(vehicleId, { status, reason }));
    if (result) {
      setReason('');
      await load();
    }
  }

  if (loading || loadError) return <ScreenState loading={loading} error={loadError} />;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card>
        <Field label="Código interno" value={form.code} onChangeText={set('code')} autoCapitalize="characters"
          maxLength={32} error={save.fieldErrors.code} />
        <Field label="Patente" value={form.plate} onChangeText={set('plate')} autoCapitalize="characters"
          maxLength={10} error={save.fieldErrors.plate} />
        <Field label="Capacidad (pasajeros)" value={form.capacity} onChangeText={set('capacity')} keyboardType="number-pad"
          maxLength={3} error={save.fieldErrors.capacity} />
        {vehicleId ? (
          <ToggleRow label="Vehículo habilitado" value={form.enabled} onChange={set('enabled')}
            hint="No se puede deshabilitar mientras realiza un viaje." />
        ) : null}
        <Banner text={save.error} />
        <Button title={vehicleId ? 'Guardar datos' : 'Crear vehículo'} loading={save.busy} onPress={submit} />
      </Card>

      {vehicle ? (
        <>
          <Card>
            <View style={styles.row}>
              <Text style={styles.subtitle}>Estado operativo</Text>
              <Badge text={VEHICLE_STATUS[vehicle.status]} tone={STATUS_TONE[vehicle.status]} />
            </View>
            <ChipGroup options={STATUS_OPTIONS} value={status} onChange={setStatus} />
            <Field label="Motivo del cambio" value={reason} onChangeText={setReason} multiline maxLength={500}
              error={statusSave.fieldErrors.reason} />
            {status === 'maintenance' || status === 'out_of_service' ? (
              <Text style={styles.muted}>No podrá asignarse a turnos nuevos. Si está en un viaje, el viaje continúa y se avisa al conductor.</Text>
            ) : null}
            <Banner text={statusSave.error} />
            <Button title="Cambiar estado" variant="secondary" loading={statusSave.busy} disabled={status === vehicle.status}
              onPress={changeStatus} />
          </Card>

          <Card>
            <Text style={styles.subtitle}>Historial de estados</Text>
            {vehicle.statusHistory.length === 0 ? <Text style={styles.muted}>Sin cambios registrados.</Text> : null}
            {vehicle.statusHistory.map((h) => (
              <View key={h.id} style={{ gap: 2, paddingVertical: 4 }}>
                <Text style={styles.text}>
                  {VEHICLE_STATUS[h.previousStatus] || '—'} → {VEHICLE_STATUS[h.newStatus]}
                </Text>
                <Text style={styles.muted}>
                  {formatDateTime(h.createdAt)} · {STATUS_SOURCE[h.source]}{h.changedBy?.fullName ? ` (${h.changedBy.fullName})` : ''}
                </Text>
                {h.reason ? <Text style={styles.muted}>Motivo: {h.reason}</Text> : null}
              </View>
            ))}
          </Card>

          <Card>
            <Text style={styles.subtitle}>Incidencias</Text>
            {vehicle.incidents.length === 0 ? <Text style={styles.muted}>Sin incidencias.</Text> : null}
            {vehicle.incidents.map((i) => (
              <View key={i.id} style={{ gap: 2, paddingVertical: 4 }}>
                <View style={styles.row}>
                  <Badge text={i.status === 'open' ? 'Abierta' : 'Resuelta'} tone={i.status === 'open' ? 'danger' : 'success'} />
                  <Text style={styles.muted}>{INCIDENT_CATEGORY[i.category]} · {formatDateTime(i.createdAt)}</Text>
                </View>
                <Text style={styles.text}>{i.description}</Text>
              </View>
            ))}
            <Button title="Ver incidencias" compact variant="ghost" onPress={() => router.push(martinRoutes.adminIncidents())} />
          </Card>
        </>
      ) : null}
    </ScrollView>
  );
}
