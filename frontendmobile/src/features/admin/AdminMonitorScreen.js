import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { usePolling } from '../martin-common/usePolling';
import { Badge, Banner, Button, Card, styles } from '../martin-common/ui';
import { colors, radius, spacing } from '../martin-common/theme';
import MapCanvas from '../martin-common/MapCanvas';
import MapSheet from '../martin-common/MapSheet';
import {
  INCIDENT_CATEGORY, SHIFT_STATUS, VEHICLE_STATUS, directionLabel, formatAgo, formatTime, punctualityLabel,
} from '../martin-common/format';
import { martinRoutes } from '../martin-common/routes';

const MENU = [
  { label: 'Turnos', href: martinRoutes.adminShifts },
  { label: 'Red', href: martinRoutes.adminNetwork },
  { label: 'Flota', href: martinRoutes.adminFleet },
  { label: 'Incidencias', href: martinRoutes.adminIncidents() },
];

/**
 * ADM-04: monitoreo de la operación centrado en el mapa (inicio del administrador).
 * Vehículos en circulación con conductor, turno, línea, ubicación, solicitudes de parada,
 * estado e incidencias. Una ubicación atrasada se muestra atenuada con su última hora:
 * no significa ausencia del conductor ni fin del viaje.
 */
export default function AdminMonitorScreen() {
  const api = useMartinApi();
  const router = useRouter();
  const params = useLocalSearchParams();
  const [lineId, setLineId] = useState(null);
  const [lines, setLines] = useState([]);
  const [selectedTripId, setSelectedTripId] = useState(params.tripId ? Number(params.tripId) : null);
  const polling = usePolling(() => api.getOperations(lineId));

  useEffect(() => {
    api.getAdminLines().then(setLines).catch(() => setLines([]));
  }, [api]);
  useEffect(() => {
    polling.refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineId]);

  const ops = polling.data;
  const vehicles = useMemo(() => (ops ? ops.vehicles : []), [ops]);
  const selected = vehicles.find((v) => v.tripId === selectedTripId) || null;

  const markers = useMemo(() => {
    const list = vehicles
      .filter((v) => v.location.latitude !== null)
      .map((v) => ({
        key: `trip-${v.tripId}`,
        latitude: v.location.latitude,
        longitude: v.location.longitude,
        color: v.line.colorHex,
        label: v.vehicle.code.replace('VB-', ''),
        faded: v.location.locationStale,
        selected: v.tripId === selectedTripId,
        title: `${v.vehicle.code} · ${v.line.code}`,
        onPress: () => setSelectedTripId(v.tripId),
      }));
    if (selected) {
      selected.pendingStops.forEach((p) =>
        list.push({
          key: `stop-${p.tripStopId}`,
          latitude: p.latitude,
          longitude: p.longitude,
          color: colors.warning,
          label: String(p.requestCount),
          dark: true,
          small: true,
          title: `${p.sequence}. ${p.stopName} (${p.requestCount})`,
        }),
      );
    }
    return list;
  }, [vehicles, selected, selectedTripId]);

  const summary = ops ? ops.summary : null;

  return (
    <MapSheet
      initiallyExpanded={Boolean(params.tripId)}
      map={
        <MapCanvas
          markers={markers}
          fitKey={`${lineId}-${selectedTripId}-${vehicles.length}`}
          accessibilityLabel="Mapa de vehículos en circulación"
        />
      }
      overlay={
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
          <FilterChip label="Todas" active={lineId === null} onPress={() => setLineId(null)} />
          {lines.filter((l) => l.status !== 'disabled').map((l) => (
            <FilterChip key={l.id} label={l.code} color={l.colorHex} active={lineId === l.id} onPress={() => setLineId(l.id)} />
          ))}
        </ScrollView>
      }
      header={
        <>
          {summary ? (
            <View style={local.kpis}>
              <Kpi value={summary.activeTrips} label="En circulación" />
              <Kpi value={summary.staleLocations} label="GPS atrasado" warn={summary.staleLocations > 0} />
              <Kpi value={summary.lateShifts} label="Turnos sin iniciar" warn={summary.lateShifts > 0} />
              <Kpi value={summary.openIncidents} label="Incidencias" warn={summary.openIncidents > 0} />
            </View>
          ) : (
            <Text style={styles.muted}>{polling.loading ? 'Cargando operación…' : 'Sin datos'}</Text>
          )}
          <View style={local.menu}>
            {MENU.map((m) => (
              <Button key={m.label} title={m.label} compact variant="secondary" onPress={() => router.push(m.href)} />
            ))}
          </View>
        </>
      }
    >
      {polling.error ? <Banner text={polling.error.message} tone="warning" onRetry={polling.refresh} /> : null}
      {ops ? (
        <Text style={styles.muted}>
          Actualizado {formatTime(ops.generatedAt, true)} · se considera atrasado tras {ops.staleAfterSeconds} s sin GPS
        </Text>
      ) : null}
      {selected ? <VehicleDetail item={selected} onClose={() => setSelectedTripId(null)} router={router} /> : null}
      {vehicles.length === 0 && ops ? <Text style={styles.muted}>No hay vehículos en circulación.</Text> : null}
      {vehicles.filter((v) => v.tripId !== selectedTripId).map((v) => (
        <Pressable
          key={v.tripId}
          accessibilityRole="button"
          accessibilityLabel={`Ver ${v.vehicle.code}, línea ${v.line.code}`}
          onPress={() => setSelectedTripId(v.tripId)}
        >
          <Card>
            <View style={styles.row}>
              <Badge text={v.line.code} color={v.line.colorHex} />
              <Text style={styles.subtitle}>{v.vehicle.code}</Text>
              <Text style={styles.muted}>{v.driver.fullName}</Text>
            </View>
            <View style={styles.row}>
              <Badge
                text={v.location.latitude === null ? 'Sin GPS aún' : v.location.locationStale ? `GPS atrasado (${formatAgo(v.location.locationUpdatedAt)})` : 'GPS al día'}
                tone={v.location.locationStale ? 'warning' : 'success'}
              />
              {v.pendingStops.length ? <Badge text={`${v.pendingStops.length} paradas solicitadas`} tone="warning" /> : null}
              {v.incidents.length ? <Badge text={`${v.incidents.length} incidencias`} tone="danger" /> : null}
            </View>
          </Card>
        </Pressable>
      ))}
    </MapSheet>
  );
}

function VehicleDetail({ item, onClose, router }) {
  const punctuality = punctualityLabel(item.shift.punctuality);
  return (
    <Card style={{ borderWidth: 2, borderColor: item.line.colorHex }}>
      <View style={[styles.row, { justifyContent: 'space-between' }]}>
        <View style={styles.row}>
          <Badge text={item.line.code} color={item.line.colorHex} />
          <Text style={styles.subtitle}>{item.vehicle.code} · {item.vehicle.plate}</Text>
        </View>
        <Button title="Cerrar" compact variant="ghost" onPress={onClose} />
      </View>
      <Text style={styles.text}>{item.line.name} · {directionLabel(item.route.direction)}: {item.route.startLabel} → {item.route.endLabel}</Text>
      <Text style={styles.text}>
        Conductor: {item.driver.fullName}{item.driver.employeeCode ? ` (${item.driver.employeeCode})` : ''}
        {item.driver.phone ? ` · ${item.driver.phone}` : ''}
      </Text>
      <View style={styles.row}>
        <Badge text={`Turno ${SHIFT_STATUS[item.shift.status]}`} tone="success" />
        {punctuality ? <Badge text={punctuality.text} tone={punctuality.tone} /> : null}
        <Badge text={VEHICLE_STATUS[item.vehicle.status]} tone={item.vehicle.status === 'operational' ? 'success' : 'warning'} />
      </View>
      <Text style={styles.muted}>
        Viaje iniciado {formatTime(item.startedAt)} · turno {formatTime(item.shift.plannedStartAt)}–{formatTime(item.shift.plannedEndAt)}
      </Text>
      {item.location.latitude === null ? (
        <Banner tone="info" text="Aún no se recibe la primera lectura GPS de este viaje." />
      ) : item.location.locationStale ? (
        <Banner
          tone="warning"
          text={`Ubicación atrasada: última lectura ${formatTime(item.location.locationUpdatedAt, true)} (${formatAgo(item.location.locationUpdatedAt)}). No implica ausencia del conductor ni fin del viaje.`}
        />
      ) : (
        <Text style={styles.muted}>Última lectura GPS {formatTime(item.location.locationUpdatedAt, true)}</Text>
      )}
      <Text style={styles.subtitle}>Solicitudes de parada</Text>
      {item.pendingStops.length === 0 ? <Text style={styles.muted}>Sin solicitudes pendientes.</Text> : null}
      {item.pendingStops.map((p) => (
        <Text key={p.tripStopId} style={styles.text}>
          {p.sequence}. {p.stopName} — {p.requestCount} {p.requestCount === 1 ? 'solicitud' : 'solicitudes'}
        </Text>
      ))}
      {item.incidents.length ? <Text style={styles.subtitle}>Incidencias abiertas</Text> : null}
      {item.incidents.map((i) => (
        <Pressable key={i.id} accessibilityRole="button" onPress={() => router.push(martinRoutes.adminIncidents(i.id))}>
          <Text style={styles.text}>⚠️ {INCIDENT_CATEGORY[i.category]}: {i.description}</Text>
        </Pressable>
      ))}
      <View style={styles.row}>
        <Button title="Ficha del vehículo" compact variant="secondary" onPress={() => router.push(martinRoutes.adminVehicle(item.vehicle.id))} />
        <Button title="Editar turno" compact variant="ghost" onPress={() => router.push(martinRoutes.adminShiftForm(item.shift.id))} />
      </View>
    </Card>
  );
}

function Kpi({ value, label, warn }) {
  return (
    <View style={local.kpi} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={[local.kpiValue, warn && { color: colors.primary }]}>{value}</Text>
      <Text style={local.kpiLabel} numberOfLines={2}>{label}</Text>
    </View>
  );
}

function FilterChip({ label, color, active, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      accessibilityLabel={`Filtrar por ${label}`}
      onPress={onPress}
      style={[local.chip, active && { backgroundColor: color || colors.primary, borderColor: color || colors.primary }]}
    >
      <Text style={[local.chipText, active && { color: colors.white }]}>{label}</Text>
    </Pressable>
  );
}

const local = StyleSheet.create({
  kpis: { flexDirection: 'row', gap: spacing.sm },
  kpi: { flex: 1, backgroundColor: colors.background, borderRadius: radius.md, padding: spacing.sm, alignItems: 'center' },
  kpiValue: { fontSize: 20, fontWeight: '800', color: colors.text },
  kpiLabel: { fontSize: 11, color: colors.muted, textAlign: 'center' },
  menu: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: 40, paddingHorizontal: spacing.md, borderRadius: 999, justifyContent: 'center',
    backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, elevation: 3,
  },
  chipText: { fontWeight: '700', color: colors.text },
});
