import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '../martin-common/theme';

/**
 * Diseño "mapa protagonista" (observación docente, estilo seguimiento de entregas):
 * el mapa ocupa el espacio disponible por encima del panel inferior plegable.
 * Ambos tienen dimensiones independientes, sin superposición del panel. Respeta el área segura inferior de Android (barra de navegación).
 *
 * map:      elemento de mapa con espacio flexible medido
 * overlay:  elementos flotantes sobre el mapa (alertas, filtros)
 * header:   resumen siempre visible del panel (también con el panel plegado)
 * children: contenido desplegable del panel
 */
export default function DriverMapSheet({ map, overlay, header, children, initiallyExpanded = false, expandedHeight = '62%' }) {
  const insets = useSafeAreaInsets();
  const [expanded, setExpanded] = useState(initiallyExpanded);
  return (
    <View style={styles.root}>
      <View style={styles.mapArea} collapsable={false}>
        {map}
        {overlay ? <View style={styles.overlay} pointerEvents="none">{overlay}</View> : null}
      </View>
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.sm) }, expanded && { maxHeight: expandedHeight }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Plegar panel de información' : 'Desplegar panel de información'}
          onPress={() => setExpanded((v) => !v)}
          style={styles.handleArea}
          hitSlop={8}
        >
          <View style={styles.handle} />
          <Text style={styles.handleText}>{expanded ? 'Ocultar detalles ▾' : 'Ver detalles ▴'}</Text>
        </Pressable>
        <View style={styles.header}>{header}</View>
        {expanded ? (
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  mapArea: { flex: 1, minHeight: 100 },
  overlay: { position: 'absolute', top: spacing.sm, left: spacing.md, right: spacing.md, gap: spacing.sm, zIndex: 5 },
  sheet: {
    flexShrink: 1,
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: -2 },
  },
  handleArea: { alignItems: 'center', paddingTop: spacing.sm, paddingBottom: spacing.xs, minHeight: 40 },
  handle: { width: 44, height: 5, borderRadius: 3, backgroundColor: colors.border },
  handleText: { fontSize: 12, color: colors.muted, marginTop: 4 },
  header: { gap: spacing.xs, paddingBottom: spacing.sm },
  content: { gap: spacing.md, paddingBottom: spacing.lg },
});
