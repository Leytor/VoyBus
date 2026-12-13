'use strict';

/** Textos visibles de estados (los valores en BD y JSON se mantienen en ingles). */
const VEHICLE_STATUS_LABEL = Object.freeze({
  operational: 'Operativo',
  operational_with_notes: 'Operativo con observaciones',
  maintenance: 'En mantenimiento',
  out_of_service: 'Fuera de servicio',
});

const VEHICLE_STATUSES = Object.keys(VEHICLE_STATUS_LABEL);
/** Estados que permiten asignar turnos e iniciar viajes (ADM-03 / VEH-01). */
const ASSIGNABLE_VEHICLE_STATUS = ['operational', 'operational_with_notes'];
/** Estados que el conductor puede declarar al recibir o entregar el bus (VEH-03). */
const HANDOVER_CONDITIONS = ['operational', 'operational_with_notes', 'out_of_service'];

const FIELD_LABEL = Object.freeze({
  driverUserId: 'conductor',
  vehicleId: 'vehículo',
  plannedStartAt: 'inicio',
  plannedEndAt: 'término',
  toleranceMinutes: 'tolerancia',
  plannedTrips: 'viajes/recorridos',
});

module.exports = {
  VEHICLE_STATUS_LABEL,
  VEHICLE_STATUSES,
  ASSIGNABLE_VEHICLE_STATUS,
  HANDOVER_CONDITIONS,
  FIELD_LABEL,
};
