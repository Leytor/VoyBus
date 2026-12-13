import { StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

export const ANTOFAGASTA = { latitude: -23.645, longitude: -70.4, latitudeDelta: 0.12, longitudeDelta: 0.08 };

/** En web (solo pruebas) react-native-maps no esta disponible; la app objetivo es Android. */
export default function MapCanvas({ markers = [] }) {
  return (
    <View style={[StyleSheet.absoluteFill, styles.box]}>
      <Text style={styles.text}>Mapa disponible en la app Android ({markers.length} elementos).</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: 'center', justifyContent: 'center', backgroundColor: '#DDE3EA' },
  text: { color: colors.muted },
});
