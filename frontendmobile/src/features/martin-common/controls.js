import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, spacing } from './theme';

/** Grupo de opciones tipo "chip" (selección simple o multiple), con tamaño táctil accesible. */
export function ChipGroup({ label, options, value, onChange, multi = false }) {
  const selected = (v) => (multi ? (value || []).includes(v) : value === v);
  const toggle = (v) => {
    if (!multi) return onChange(v);
    const current = value || [];
    return onChange(current.includes(v) ? current.filter((x) => x !== v) : [...current, v]);
  };
  return (
    <View style={{ gap: spacing.xs }}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.wrap}>
        {options.map((o) => (
          <Pressable
            key={String(o.value)}
            accessibilityRole={multi ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: selected(o.value) }}
            accessibilityLabel={o.label}
            onPress={() => toggle(o.value)}
            style={[styles.chip, selected(o.value) && { backgroundColor: o.color || colors.primary, borderColor: o.color || colors.primary }]}
          >
            <Text style={[styles.chipText, selected(o.value) && { color: colors.white }]}>{o.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function ToggleRow({ label, value, onChange, hint }) {
  return (
    <View style={styles.toggle}>
      <View style={{ flex: 1 }}>
        <Text style={styles.label}>{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        value={Boolean(value)}
        onValueChange={onChange}
        trackColor={{ true: colors.success, false: colors.border }}
      />
    </View>
  );
}

/** Hoja modal inferior para formularios cortos (estado del bus, incidencia, motivo). */
export function SheetModal({ visible, title, onClose, children }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Cerrar" />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]}>
        <Text style={styles.title}>{title}</Text>
        <ScrollView contentContainerStyle={{ gap: spacing.md }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
      </View>
    </Modal>
  );
}

/** Pestañas simples para alternar listas (Líneas/Paraderos, Conductores/Vehículos). */
export function Tabs({ tabs, value, onChange }) {
  return (
    <View style={styles.tabs} accessibilityRole="tablist">
      {tabs.map((t) => (
        <Pressable
          key={t.value}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === t.value }}
          onPress={() => onChange(t.value)}
          style={[styles.tab, value === t.value && styles.tabActive]}
        >
          <Text style={[styles.tabText, value === t.value && styles.tabTextActive]}>{t.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  hint: { fontSize: 12, color: colors.muted },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minHeight: 40,
    paddingHorizontal: spacing.md,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    justifyContent: 'center',
  },
  chipText: { color: colors.text, fontWeight: '600' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    maxHeight: '85%',
    gap: spacing.md,
  },
  title: { fontSize: 18, fontWeight: '700', color: colors.text },
  tabs: { flexDirection: 'row', backgroundColor: colors.white, borderRadius: radius.md, padding: 4, gap: 4 },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm },
  tabActive: { backgroundColor: colors.primary },
  tabText: { fontWeight: '700', color: colors.text },
  tabTextActive: { color: colors.white },
});
