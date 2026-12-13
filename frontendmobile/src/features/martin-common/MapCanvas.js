import { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { colors } from './theme';

export const ANTOFAGASTA = { latitude: -23.645, longitude: -70.4, latitudeDelta: 0.12, longitudeDelta: 0.08 };

/**
 * Mapa reutilizable de los modulos de Martin (conductor y administrador).
 * markers:   [{ key, latitude, longitude, color, label, faded, selected, title, onPress }]
 * polylines: [{ key, coordinates, color, width }]
 * fitKey:    cuando cambia, el mapa se ajusta para mostrar todas las coordenadas.
 */
export default function MapCanvas({
  markers = [], polylines = [], onPress, fitKey, style, accessibilityLabel = 'Mapa', initialRegion = ANTOFAGASTA,
}) {
  const ref = useRef(null);

  useEffect(() => {
    if (!ref.current || fitKey === undefined) return;
    const coordinates = [
      ...markers.map((m) => ({ latitude: m.latitude, longitude: m.longitude })),
      ...polylines.flatMap((p) => p.coordinates),
    ].filter((c) => Number.isFinite(c.latitude) && Number.isFinite(c.longitude));
    if (!coordinates.length) return;
    const timer = setTimeout(() => {
      ref.current?.fitToCoordinates(coordinates, {
        edgePadding: { top: 80, right: 50, bottom: 260, left: 50 },
        animated: true,
      });
    }, 300);
    return () => clearTimeout(timer);
    // Solo se reencuadra cuando cambia fitKey (no en cada consulta periodica).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  return (
    <MapView
      ref={ref}
      style={[StyleSheet.absoluteFill, style]}
      initialRegion={initialRegion}
      accessibilityLabel={accessibilityLabel}
      onPress={onPress ? (e) => onPress(e.nativeEvent.coordinate) : undefined}
      toolbarEnabled={false}
    >
      {polylines.map((p) =>
        p.coordinates.length > 1 ? (
          <Polyline key={p.key} coordinates={p.coordinates} strokeColor={p.color || colors.secondary} strokeWidth={p.width || 5} />
        ) : null,
      )}
      {markers.map((m) => (
        <Marker
          key={m.key}
          coordinate={{ latitude: m.latitude, longitude: m.longitude }}
          title={m.title}
          onPress={m.onPress}
          tracksViewChanges={false}
        >
          <View
            style={[
              styles.marker,
              { backgroundColor: m.color || colors.secondary },
              m.small && styles.small,
              m.faded && styles.faded,
              m.selected && styles.selected,
            ]}
          >
            {m.label ? <Text style={[styles.text, m.dark && { color: colors.text }]}>{m.label}</Text> : null}
          </View>
        </Marker>
      ))}
    </MapView>
  );
}

const styles = StyleSheet.create({
  marker: {
    minWidth: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.white,
    paddingHorizontal: 4,
  },
  small: { minWidth: 24, height: 24, borderRadius: 12 },
  faded: { opacity: 0.55, borderColor: colors.warning, borderStyle: 'dashed' },
  selected: { borderColor: colors.text, borderWidth: 3, transform: [{ scale: 1.15 }] },
  text: { color: colors.white, fontWeight: '800', fontSize: 11 },
});
