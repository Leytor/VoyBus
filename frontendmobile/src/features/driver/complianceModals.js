import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Banner, Button, Field, styles } from '../martin-common/ui';
import { ChipGroup, SheetModal } from '../martin-common/controls';
import { HANDOVER_OPTIONS, detailsText } from '../martin-common/format';

const errorText = (error) => [error.message, detailsText(error)].filter(Boolean).join('\n');

/**
 * VEH-03: estado en que el conductor recibe (start) o entrega (end) el vehículo.
 * La observación es obligatoria si no está "Operativo".
 */
export function HandoverModal({ visible, phase, vehicleCode, onCancel, onSubmit }) {
  const [condition, setCondition] = useState('operational');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (visible) { setCondition('operational'); setNotes(''); setError(null); }
  }, [visible]);

  const needsNotes = condition !== 'operational';
  async function submit() {
    if (needsNotes && notes.trim().length < 3) {
      setError('Describe el problema del vehículo (mínimo 3 caracteres).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ condition, notes: notes.trim() || undefined });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetModal
      visible={visible}
      onClose={onCancel}
      title={phase === 'start' ? `Recepción del bus ${vehicleCode}` : `Entrega del bus ${vehicleCode}`}
    >
      <Text style={styles.muted}>
        {phase === 'start'
          ? 'Indica en qué estado recibes el vehículo. Se registrará la hora real de inicio del turno.'
          : 'Indica en qué estado entregas el vehículo. Se registrará la hora real de término del turno.'}
      </Text>
      <ChipGroup label="Estado del vehículo" options={HANDOVER_OPTIONS} value={condition} onChange={setCondition} />
      {condition === 'out_of_service' ? (
        <Banner tone="warning" text="Un bus fuera de servicio no podrá iniciar viajes. Se avisará al administrador." />
      ) : null}
      <Field
        label={needsNotes ? 'Observación (obligatoria)' : 'Observación (opcional)'}
        value={notes}
        onChangeText={setNotes}
        multiline
        maxLength={500}
        placeholder="Ej.: espejo derecho suelto"
      />
      <Banner text={error} />
      <Button title={phase === 'start' ? 'Iniciar turno' : 'Finalizar turno'} loading={busy} onPress={submit} />
      <Button title="Cancelar" variant="ghost" onPress={onCancel} />
    </SheetModal>
  );
}

const CATEGORY_OPTIONS = [
  { value: 'vehicle', label: 'Del vehículo' },
  { value: 'route', label: 'Del recorrido' },
];
const STATUS_OPTIONS = [
  { value: '', label: 'Sin cambio' },
  { value: 'operational_with_notes', label: 'Con observaciones' },
  { value: 'out_of_service', label: 'Fuera de servicio' },
];

/** VEH-03: incidencia del vehículo o del recorrido durante el turno (queda para el administrador). */
export function IncidentModal({ visible, onCancel, onSubmit }) {
  const [category, setCategory] = useState('vehicle');
  const [description, setDescription] = useState('');
  const [vehicleStatus, setVehicleStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (visible) { setCategory('vehicle'); setDescription(''); setVehicleStatus(''); setError(null); }
  }, [visible]);

  async function submit() {
    if (description.trim().length < 5) {
      setError('Describe la incidencia (mínimo 5 caracteres).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ category, description: description.trim(), vehicleStatus: vehicleStatus || undefined });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetModal visible={visible} onClose={onCancel} title="Informar incidencia">
      <ChipGroup label="Tipo" options={CATEGORY_OPTIONS} value={category} onChange={setCategory} />
      <Field label="Descripción" value={description} onChangeText={setDescription} multiline maxLength={500}
        placeholder={category === 'route' ? 'Ej.: calle cortada por obras' : 'Ej.: puerta trasera no cierra'} />
      {category === 'vehicle' ? (
        <ChipGroup label="¿Cambia el estado del bus?" options={STATUS_OPTIONS} value={vehicleStatus} onChange={setVehicleStatus} />
      ) : null}
      <Banner text={error} />
      <Button title="Enviar incidencia" loading={busy} onPress={submit} />
      <Button title="Cancelar" variant="ghost" onPress={onCancel} />
    </SheetModal>
  );
}

/** VEH-03: justificación de atraso o término anticipado; no cambia las horas reales. */
export function JustificationModal({ visible, kind, onCancel, onSubmit }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    if (visible) { setReason(''); setError(null); }
  }, [visible]);

  async function submit() {
    if (reason.trim().length < 5) {
      setError('Escribe el motivo (mínimo 5 caracteres).');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit({ kind, reason: reason.trim() });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <SheetModal visible={visible} onClose={onCancel}
      title={kind === 'late_start' ? 'Justificar atraso' : 'Justificar término anticipado'}>
      <Text style={styles.muted}>Las horas reales registradas se conservan; la justificación queda como antecedente.</Text>
      <Field label="Motivo" value={reason} onChangeText={setReason} multiline maxLength={500} />
      <Banner text={error} />
      <Button title="Guardar justificación" loading={busy} onPress={submit} />
      <Button title="Cancelar" variant="ghost" onPress={onCancel} />
    </SheetModal>
  );
}
