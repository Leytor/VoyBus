import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { usePolling } from '../martin-common/usePolling';
import { Badge, Banner, Button, Card, ScreenState, styles } from '../martin-common/ui';
import { Tabs } from '../martin-common/controls';
import { spacing } from '../martin-common/theme';
import { VEHICLE_STATUS } from '../martin-common/format';
import { martinRoutes } from '../martin-common/routes';

const STATUS_TONE = { operational: 'success', operational_with_notes: 'warning', maintenance: 'info', out_of_service: 'danger' };

/** ADM-02: conductores y vehículos (alta, edición, habilitación y estado operativo). */
export default function FleetScreen() {
  const api = useMartinApi();
  const router = useRouter();
  const [tab, setTab] = useState('vehicles');
  const polling = usePolling(() => (tab === 'drivers' ? api.getAdminDrivers() : api.getAdminVehicles()), { intervalMs: 15000 });
  const items = polling.data || [];

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(i) => `${tab}-${i.id}`}
      ListHeaderComponent={
        <View style={{ gap: spacing.sm }}>
          <Tabs tabs={[{ value: 'vehicles', label: 'Vehículos' }, { value: 'drivers', label: 'Conductores' }]}
            value={tab} onChange={(v) => { setTab(v); setTimeout(polling.refresh, 0); }} />
          <Button
            title={tab === 'drivers' ? 'Nuevo conductor' : 'Nuevo vehículo'}
            onPress={() => router.push(tab === 'drivers' ? martinRoutes.adminDriver() : martinRoutes.adminVehicle())}
          />
          {polling.error && polling.data ? <Banner text={polling.error.message} tone="warning" /> : null}
        </View>
      }
      ListEmptyComponent={
        <ScreenState loading={polling.loading && !polling.data} error={!polling.data ? polling.error : null}
          onRetry={polling.refresh} empty emptyText="Sin registros." />
      }
      renderItem={({ item }) =>
        tab === 'drivers' ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Editar conductor ${item.fullName}`}
            onPress={() => router.push(martinRoutes.adminDriver(item.id))}>
            <Card>
              <View style={styles.row}>
                <Text style={styles.subtitle}>{item.fullName}</Text>
                <Badge text={item.enabled ? 'Habilitado' : 'Deshabilitado'} tone={item.enabled ? 'success' : 'neutral'} />
              </View>
              <Text style={styles.muted}>{item.employeeCode || 'Sin código'}{item.phone ? ` · ${item.phone}` : ''}</Text>
            </Card>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={`Ver vehículo ${item.code}`}
            onPress={() => router.push(martinRoutes.adminVehicle(item.id))}>
            <Card>
              <View style={styles.row}>
                <Text style={styles.subtitle}>{item.code}</Text>
                <Text style={styles.muted}>{item.plate} · {item.capacity} pasajeros</Text>
              </View>
              <View style={styles.row}>
                <Badge text={VEHICLE_STATUS[item.status]} tone={STATUS_TONE[item.status]} />
                {!item.enabled ? <Badge text="Deshabilitado" /> : null}
                {item.openIncidents ? <Badge text={`${item.openIncidents} incidencias`} tone="danger" /> : null}
              </View>
            </Card>
          </Pressable>
        )
      }
    />
  );
}

export { STATUS_TONE };
