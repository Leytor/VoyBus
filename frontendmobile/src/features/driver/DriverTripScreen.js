import { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { usePolling } from '../martin-common/usePolling';
import { Badge, Banner, Button, Card, ScreenState, confirmAction, styles } from '../martin-common/ui';
import { colors, spacing } from '../martin-common/theme';
import { directionLabel, formatTime } from '../martin-common/format';
import { martinRoutes } from '../martin-common/routes';
import { useTripGps } from './useTripGps';
import { useStopAlerts } from './useStopAlerts';
import TripMap from './TripMap';
import MapSheet from './DriverMapSheet';
import { IncidentModal } from './complianceModals';

/**
 * Viaje en curso del conductor.
 * VEH-01: comparte GPS, muestra estado de la ubicacion y permite finalizar.
 * VEH-02: alertas de parada agrupadas por paradero, en orden del recorrido.
 * Entrega 3: el mapa domina la pantalla; datos y acciones en un panel inferior plegable.
 * VEH-03: incidencias del vehiculo o del recorrido sin salir del viaje.
 */
export default function DriverTripScreen() {
  useScreenAwake();
  const { tripId: tripIdParam } = useLocalSearchParams();
  const tripId = Number(tripIdParam);
  const api = useMartinApi();
  const router = useRouter();
  const [route, setRoute] = useState(null);
  const [cameraCommand, setCameraCommand] = useState(null);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState(null);
  const [incidentOpen, setIncidentOpen] = useState(false);
  const [incidentSent, setIncidentSent] = useState(false);

  const shifts = usePolling(() => api.getDriverShifts());
  const planned = useMemo(
    () => (shifts.data || []).flatMap((s) => s.trips.map((t) => ({ ...t, vehicle: s.vehicle, shiftId: s.id }))).find((t) => t.trip && t.trip.tripId === tripId),
    [shifts.data, tripId],
  );
  const isActive = Boolean(planned && planned.trip.status === 'active');
  const gps = useTripGps(tripId, { enabled: isActive });
  const alerts = useStopAlerts(tripId, { enabled: isActive });

  useEffect(() => {
    if (!planned || route) return;
    api.getRoute(planned.routeId).then(setRoute).catch(() => setRoute({ geometry: [], stops: [] }));
  }, [api, planned, route]);

  const lastPassed = gps.lastPassedSequence ?? (planned ? planned.trip.lastPassedSequence : 0);
  const requested = useMemo(() => new Set(alerts.pending.map((p) => p.sequence)), [alerts.pending]);
  const nextStop = route && route.stops ? route.stops.find((s) => s.sequence > lastPassed) : null;

  async function finishTrip() {
    const ok = await confirmAction(
      'Finalizar viaje',
      'Se cerrarán las solicitudes pendientes y los pasajeros quedarán desvinculados. El turno sigue activo.',
    );
    if (!ok) return;
    setFinishing(true);
    setFinishError(null);
    try {
      await api.finishTrip(tripId);
      router.replace(martinRoutes.driverHome);
    } catch (error) {
      setFinishError(error.message);
    } finally {
      setFinishing(false);
    }
  }

  if (!planned) {
    return (
      <View style={styles.screen}>
        <ScreenState
          loading={shifts.loading}
          error={shifts.error}
          onRetry={shifts.refresh}
          empty
          emptyText="No se encontró este viaje entre tus turnos."
        />
      </View>
    );
  }

  if (!isActive) {
    return (
      <View style={[styles.screen, styles.content]}>
        <Banner text="Este viaje ya no está en curso." tone="info" />
        <Button title="Volver a mis turnos" onPress={() => router.replace(martinRoutes.driverHome)} />
      </View>
    );
  }

  const pendingCount = alerts.pending.reduce((sum, p) => sum + p.requestCount, 0);
  return (
    <View style={styles.screen}>
      <MapSheet
        map={
          <TripMap
            key={tripId}
            geometry={route ? route.geometry : []}
            stops={route ? route.stops : []}
            lastPassedSequence={lastPassed}
            requestedSequences={requested}
            position={gps.position}
            lineColor={planned.line.colorHex}
            cameraCommand={cameraCommand}
          />
        }
        overlay={
          <>
            {alerts.banner ? (
              <View style={local.alertBanner} accessibilityRole="alert" accessibilityLiveRegion="assertive">
                <Text style={local.alertText}>🔔 {alerts.banner.text}</Text>
              </View>
            ) : null}
            <GpsStatus gps={gps} compact />
          </>
        }
        header={
          <>
            <View style={styles.row}>
              <Badge text={planned.line.code} color={planned.line.colorHex} />
              <Text style={styles.subtitle} numberOfLines={1}>
                {directionLabel(planned.direction)} → {planned.endLabel}
              </Text>
            </View>
            <Text style={local.nextStop} numberOfLines={2}>
              {nextStop ? `Próximo: ${nextStop.sequence}. ${nextStop.name}` : 'Último paradero del recorrido'}
            </Text>
            <View style={styles.row}>
              <Badge
                text={pendingCount ? `${pendingCount} ${pendingCount === 1 ? 'solicitud' : 'solicitudes'} de parada` : 'Sin solicitudes'}
                tone={pendingCount ? 'warning' : 'neutral'}
              />
              <Text style={styles.muted}>Bus {planned.vehicle.code}</Text>
            </View>
            {Platform.OS !== 'web' ? (
              <View style={[styles.row, { flexWrap: 'wrap' }]}>
                <Button title="Mi ubicación" compact variant="secondary" disabled={!gps.position} onPress={() => setCameraCommand({ kind: 'position' })} />
                <Button title="Ver recorrido" compact variant="ghost" disabled={!route || !(route.geometry?.length || route.stops?.length)} onPress={() => setCameraCommand({ kind: 'route' })} />
              </View>
            ) : null}
          </>
        }
      >
        <Card>
          <Text style={styles.text}>
            {planned.line.name}: {planned.startLabel} → {planned.endLabel}
          </Text>
          <Text style={styles.muted}>
            Vehículo {planned.vehicle.code} · inicio real {formatTime(planned.trip.startedAt, true)}
          </Text>
        </Card>

        <GpsStatus gps={gps} />

        <Card>
          <Text style={styles.subtitle}>Paradas solicitadas</Text>
          {alerts.error ? <Banner text={alerts.error.message} tone="warning" /> : null}
          {alerts.pending.length === 0 ? (
            <Text style={styles.muted}>Sin solicitudes pendientes.</Text>
          ) : (
            alerts.pending.map((stop) => (
              <View key={stop.tripStopId} style={local.pendingRow}>
                <Text style={styles.text}>
                  {stop.sequence}. {stop.stopName}
                </Text>
                <Badge text={`${stop.requestCount} ${stop.requestCount === 1 ? 'solicitud' : 'solicitudes'}`} tone="warning" />
              </View>
            ))
          )}
          <Text style={styles.muted}>
            {alerts.updatedAt ? `Actualizado ${formatTime(alerts.updatedAt.toISOString(), true)}` : ''}
          </Text>
        </Card>

        {incidentSent ? <Banner text="Incidencia enviada al administrador." tone="success" /> : null}
        <Button title="Informar incidencia" variant="secondary" onPress={() => setIncidentOpen(true)} />
        <Banner text={finishError} />
        <Button title="Finalizar viaje" variant="danger" loading={finishing} onPress={finishTrip} />
      </MapSheet>
      <IncidentModal
        visible={incidentOpen}
        onCancel={() => setIncidentOpen(false)}
        onSubmit={async (body) => {
          await api.reportIncident(planned.shiftId, { ...body, shiftTripId: planned.shiftTripId });
          setIncidentOpen(false);
          setIncidentSent(true);
        }}
      />
    </View>
  );
}

/** Mantiene la pantalla encendida durante el viaje (solo movil; si falla, no interrumpe). */
function useScreenAwake() {
  useEffect(() => {
    if (Platform.OS === 'web') return undefined;
    const tag = 'voybus-driver-trip';
    activateKeepAwakeAsync(tag).catch(() => undefined);
    return () => {
      deactivateKeepAwake(tag).catch(() => undefined);
    };
  }, []);
}

function GpsStatus({ gps, compact = false }) {
  if (gps.permission === 'denied') {
    return <Banner text="La ubicación está desactivada. Habilítala en la configuración del teléfono para compartir tu posición." />;
  }
  let text;
  let tone;
  if (gps.secondsWithoutUpdate === null) {
    text = 'Esperando la primera lectura GPS…';
    tone = 'info';
  } else if (gps.stale) {
    text = `Ubicación atrasada: última actualización hace ${gps.secondsWithoutUpdate} s (${formatTime(gps.lastAcceptedAt.toISOString(), true)}).`;
    tone = 'warning';
  } else {
    text = `GPS activo · última actualización hace ${gps.secondsWithoutUpdate} s`;
    tone = 'success';
  }
  // Sobre el mapa solo se muestra el aviso cuando hay un problema (atraso o espera).
  if (compact && tone === 'success') return null;
  return (
    <View pointerEvents="none" style={{ gap: spacing.xs }}>
      <Banner text={text} tone={tone} />
      {gps.sendError ? <Banner text={`Última lectura no enviada: ${gps.sendError.message}`} tone="warning" /> : null}
    </View>
  );
}

const local = StyleSheet.create({
  alertBanner: {
    backgroundColor: colors.warning,
    borderRadius: 12,
    padding: spacing.md,
    borderWidth: 2,
    borderColor: colors.primaryDark,
  },
  alertText: { color: colors.text, fontWeight: '800', fontSize: 16 },
  nextStop: { fontSize: 18, fontWeight: '800', color: colors.text },
  pendingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
});
