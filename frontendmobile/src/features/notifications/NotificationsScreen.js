import { useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { usePolling } from '../martin-common/usePolling';
import { Banner, Button, ScreenState, styles as ui } from '../martin-common/ui';
import { colors, radius, spacing } from '../martin-common/theme';
import { formatAgo } from '../martin-common/format';
import { INBOX_BY_ROLE, iconFor, targetHref } from './notificationTargets';

/**
 * NTF-01 (pasajero/invitado), NTF-02 (conductor) y NTF-03 (administrador):
 * bandeja de avisos dentro de la app. Se consulta cada 10 s solo con la pantalla
 * visible (sin notificaciones push ni procesos en segundo plano: RNF-16).
 * Abrir un aviso lo marca como leído y lleva a la pantalla relacionada.
 */
export default function NotificationsScreen({ role }) {
  const inbox = INBOX_BY_ROLE[role];
  const api = useMartinApi();
  const router = useRouter();
  const polling = usePolling(() => api.getNotifications(inbox), { intervalMs: 10000 });
  const [error, setError] = useState(null);
  const items = polling.data?.data || [];
  const unread = polling.data?.meta?.unreadCount || 0;

  async function open(notice) {
    setError(null);
    try {
      if (!notice.readAt) await api.markNotificationRead(inbox, notice.id);
      const href = targetHref(role, notice);
      if (href) router.push(href);
      else await polling.refresh();
    } catch (e) {
      setError(e.message);
    }
  }

  async function markAll() {
    setError(null);
    try {
      for (const n of items.filter((i) => !i.readAt)) {
        await api.markNotificationRead(inbox, n.id);
      }
      await polling.refresh();
    } catch (e) {
      setError(e.message);
    }
  }

  return (
    <FlatList
      style={ui.screen}
      contentContainerStyle={ui.content}
      data={items}
      keyExtractor={(n) => String(n.id)}
      ListHeaderComponent={
        <View style={{ gap: spacing.sm }}>
          <View style={ui.row}>
            <Text style={ui.title}>Avisos</Text>
            <Text style={ui.muted}>{unread ? `${unread} sin leer` : 'Todo leído'}</Text>
          </View>
          {unread ? <Button title="Marcar todo como leído" compact variant="ghost" onPress={markAll} /> : null}
          <Banner text={error} />
          {polling.error && polling.data ? <Banner text={polling.error.message} tone="warning" /> : null}
        </View>
      }
      ListEmptyComponent={
        <ScreenState
          loading={polling.loading && !polling.data}
          error={!polling.data ? polling.error : null}
          onRetry={polling.refresh}
          empty
          emptyText="No tienes avisos por ahora."
        />
      }
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${item.readAt ? '' : 'No leído. '}${item.title}. ${item.body}`}
          onPress={() => open(item)}
          style={({ pressed }) => [local.item, !item.readAt && local.unread, pressed && { opacity: 0.85 }]}
        >
          <Text style={local.icon}>{iconFor(item.type)}</Text>
          <View style={{ flex: 1, gap: 2 }}>
            <View style={ui.row}>
              <Text style={[local.title, !item.readAt && { fontWeight: '800' }]}>{item.title}</Text>
            </View>
            <Text style={ui.text}>{item.body}</Text>
            <Text style={ui.muted}>{formatAgo(item.createdAt)}</Text>
          </View>
          {!item.readAt ? <View style={local.dot} accessibilityElementsHidden /> : null}
        </Pressable>
      )}
    />
  );
}

const local = StyleSheet.create({
  item: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    marginBottom: spacing.sm,
    borderLeftWidth: 4,
    borderLeftColor: colors.border,
    minHeight: 64,
  },
  unread: { borderLeftColor: colors.primary },
  icon: { fontSize: 22 },
  title: { fontSize: 15, color: colors.text, fontWeight: '600' },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary, marginTop: 6 },
});
