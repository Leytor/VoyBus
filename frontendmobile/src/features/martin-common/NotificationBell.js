import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMartinApi } from './MartinApiContext';
import { usePolling } from './usePolling';
import { martinRoutes } from './routes';
import { colors } from './theme';

/**
 * Acceso a la bandeja de avisos con el número de no leídos (NTF-02 / NTF-03).
 * Consulta cada 15 s solo con la pantalla visible (RNF-16: sin procesos en segundo plano).
 */
export default function NotificationBell({ inbox, tint = colors.white }) {
  const api = useMartinApi();
  const router = useRouter();
  const polling = usePolling(() => api.getNotifications(inbox), { intervalMs: 15000 });
  const unread = polling.data?.meta?.unreadCount || 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={unread ? `Avisos, ${unread} sin leer` : 'Avisos'}
      onPress={() => router.push(martinRoutes.notifications)}
      hitSlop={10}
      style={styles.button}
    >
      <Text style={[styles.icon, { color: tint }]}>🔔</Text>
      {unread ? (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  icon: { fontSize: 20 },
  badge: {
    position: 'absolute',
    top: 4,
    right: 2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.warning,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeText: { fontSize: 11, fontWeight: '800', color: colors.text },
});
