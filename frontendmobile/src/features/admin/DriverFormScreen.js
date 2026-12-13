import { useEffect, useState } from 'react';
import { ScrollView, Text } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMartinApi } from '../martin-common/MartinApiContext';
import { Banner, Button, Card, Field, ScreenState, styles } from '../martin-common/ui';
import { ToggleRow } from '../martin-common/controls';
import { useSubmit } from '../martin-common/useSubmit';

/**
 * ADM-02: alta y edición de conductores. La contraseña inicial la define el administrador
 * (el backend la guarda con hash); el registro público nunca crea conductores.
 */
export default function DriverFormScreen() {
  const { driverId: idParam } = useLocalSearchParams();
  const driverId = idParam ? Number(idParam) : null;
  const api = useMartinApi();
  const router = useRouter();
  const [form, setForm] = useState({ fullName: '', email: '', employeeCode: '', phone: '', password: '', enabled: true });
  const [loading, setLoading] = useState(Boolean(driverId));
  const [loadError, setLoadError] = useState(null);
  const save = useSubmit();
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!driverId) return;
    api.getAdminDriver(driverId)
      .then((d) => setForm({ fullName: d.fullName, email: d.email, employeeCode: d.employeeCode || '', phone: d.phone || '', password: '', enabled: d.enabled }))
      .catch(setLoadError)
      .finally(() => setLoading(false));
  }, [api, driverId]);

  async function submit() {
    const body = { fullName: form.fullName, email: form.email, employeeCode: form.employeeCode, phone: form.phone || null };
    if (form.password) body.password = form.password;
    if (driverId) body.enabled = form.enabled;
    const saved = await save.submit(() => (driverId ? api.updateDriver(driverId, body) : api.createDriver(body)));
    if (saved) router.back();
  }

  if (loading || loadError) return <ScreenState loading={loading} error={loadError} />;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Card>
        <Field label="Nombre completo" value={form.fullName} onChangeText={set('fullName')} maxLength={80}
          error={save.fieldErrors.fullName} />
        <Field label="Correo" value={form.email} onChangeText={set('email')} keyboardType="email-address"
          autoCapitalize="none" error={save.fieldErrors.email} />
        <Field label="Código de conductor" value={form.employeeCode} onChangeText={set('employeeCode')}
          autoCapitalize="characters" maxLength={20} error={save.fieldErrors.employeeCode} />
        <Field label="Teléfono (opcional)" value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad"
          maxLength={20} error={save.fieldErrors.phone} />
        <Field
          label={driverId ? 'Nueva contraseña (opcional)' : 'Contraseña inicial'}
          value={form.password}
          onChangeText={set('password')}
          secureTextEntry
          autoCapitalize="none"
          error={save.fieldErrors.password}
        />
        <Text style={styles.muted}>Mínimo 8 caracteres con letras y números. Entrégala al conductor por un canal seguro.</Text>
        {driverId ? (
          <ToggleRow label="Conductor habilitado" value={form.enabled} onChange={set('enabled')}
            hint="Un conductor deshabilitado no puede iniciar sesión ni recibir turnos." />
        ) : null}
        <Banner text={save.error} />
        <Button title={driverId ? 'Guardar cambios' : 'Crear conductor'} loading={save.busy} onPress={submit} />
      </Card>
    </ScrollView>
  );
}
