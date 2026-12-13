import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { usePolling } from '../martin-common/usePolling';
import { Badge, Banner, Button, Card, Field, ScreenState, styles } from '../martin-common/ui';
import { Tabs } from '../martin-common/controls';
import { spacing } from '../martin-common/theme';
import { martinRoutes } from '../martin-common/routes';

export const LINE_STATUS = { active: 'Activa', suspended: 'Suspendida', disabled: 'Deshabilitada' };
export const LINE_STATUS_TONE = { active: 'success', suspended: 'warning', disabled: 'neutral' };

/**
 * ADM-01: red de transporte editable (líneas con sus recorridos, y paraderos).
 * Los cambios quedan visibles de inmediato en las consultas públicas de RED-01/RED-02.
 */
export default function NetworkScreen() {
  const api = useMartinApi();
  const router = useRouter();
  const [tab, setTab] = useState('lines');
  const [search, setSearch] = useState('');
  const polling = usePolling(
    () => (tab === 'lines' ? api.getAdminLines() : api.getAdminStops({ search: search || undefined })),
    { intervalMs: 30000 },
  );
  const items = polling.data || [];

  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={items}
      keyExtractor={(i) => `${tab}-${i.id}`}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={{ gap: spacing.sm }}>
          <Tabs
            tabs={[{ value: 'lines', label: 'Líneas' }, { value: 'stops', label: 'Paraderos' }]}
            value={tab}
            onChange={(v) => { setTab(v); setTimeout(polling.refresh, 0); }}
          />
          {tab === 'lines' ? (
            <Button title="Nueva línea" onPress={() => router.push(martinRoutes.adminLine())} />
          ) : (
            <>
              <Field label="Buscar paradero" value={search} onChangeText={setSearch} onSubmitEditing={polling.refresh}
                placeholder="Código o nombre" returnKeyType="search" />
              <Button title="Nuevo paradero" onPress={() => router.push(martinRoutes.adminStop())} />
            </>
          )}
          {polling.error && polling.data ? <Banner text={polling.error.message} tone="warning" /> : null}
        </View>
      }
      ListEmptyComponent={
        <ScreenState loading={polling.loading && !polling.data} error={!polling.data ? polling.error : null}
          onRetry={polling.refresh} empty emptyText={tab === 'lines' ? 'No hay líneas.' : 'No hay paraderos.'} />
      }
      renderItem={({ item }) =>
        tab === 'lines' ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Editar línea ${item.code}`}
            onPress={() => router.push(martinRoutes.adminLine(item.id))}>
            <Card>
              <View style={styles.row}>
                <Badge text={item.code} color={item.colorHex} />
                <Text style={styles.subtitle}>{item.name}</Text>
              </View>
              <View style={styles.row}>
                <Badge text={LINE_STATUS[item.status]} tone={LINE_STATUS_TONE[item.status]} />
                <Text style={styles.muted}>{item.routesCount} recorridos</Text>
              </View>
            </Card>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={`Editar paradero ${item.name}`}
            onPress={() => router.push(martinRoutes.adminStop(item.id))}>
            <Card>
              <View style={styles.row}>
                <Text style={styles.subtitle}>{item.code}</Text>
                <Text style={styles.text}>{item.name}</Text>
              </View>
              <View style={styles.row}>
                <Badge text={item.active ? 'Activo' : 'Desactivado'} tone={item.active ? 'success' : 'neutral'} />
                <Text style={styles.muted}>En {item.routesCount} recorridos habilitados</Text>
              </View>
            </Card>
          </Pressable>
        )
      }
    />
  );
}
