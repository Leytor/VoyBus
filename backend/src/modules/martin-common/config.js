'use strict';

/**
 * Parametros tecnicos acordados en el contrato v1.1 (no son umbrales de la ERS).
 * Se pueden sobrescribir con variables de entorno o pasando `config` al montar
 * los routers.
 */
const DEFAULT_CONFIG = Object.freeze({
  // Consulta automatica en pantallas visibles (README del contrato: 5 s).
  pollIntervalMs: 5000,
  // Ubicacion atrasada tras 30 s sin una lectura nueva valida.
  staleAfterSeconds: 30,
  // Ventana para iniciar un turno antes de su hora planificada.
  shiftEarlyStartMinutes: 120,
  // Avisos (NTF): anticipacion del aviso de turno y ventana de revision del admin.
  notifications: {
    shiftReminderMinutes: 60,
    adminLookbackHours: 12,
  },
  // ADM-01: zona de servicio para validar coordenadas de paraderos (region de Antofagasta).
  serviceArea: { minLatitude: -24.6, maxLatitude: -22.0, minLongitude: -71.0, maxLongitude: -69.0 },
  gps: {
    // Lecturas con peor precision se rechazan y no cuentan como validas.
    maxAccuracyMeters: 100,
    // Lecturas demasiado antiguas o del futuro (reloj del telefono) se rechazan.
    maxSampleAgeSeconds: 120,
    maxFutureSkewSeconds: 120,
    // Saltos imposibles para un bus urbano (~160 km/h) se rechazan.
    maxSpeedMetersPerSecond: 45,
    // Distancia maxima a la linea del recorrido para considerar una lectura fiable.
    maxLateralMeters: 60,
    // Hay que avanzar este margen mas alla del paradero para darlo por superado.
    passMarginMeters: 15,
    // Cantidad de lecturas consecutivas que deben confirmar el avance (histeresis).
    confirmSamples: 2,
    // Las lecturas usadas para confirmar deben estar dentro de esta ventana.
    confirmWindowSeconds: 120,
    // Retroceso tolerado al proyectar sobre la ruta (ruido GPS).
    backtrackMeters: 50,
  },
});

function readNumberEnv(name) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function resolveConfig(overrides = {}) {
  const fromEnv = {
    pollIntervalMs: readNumberEnv('VOYBUS_POLL_INTERVAL_MS'),
    staleAfterSeconds: readNumberEnv('VOYBUS_GPS_STALE_SECONDS'),
  };
  const merged = {
    ...DEFAULT_CONFIG,
    gps: { ...DEFAULT_CONFIG.gps },
    notifications: { ...DEFAULT_CONFIG.notifications },
    serviceArea: { ...DEFAULT_CONFIG.serviceArea },
  };
  const area = String(process.env.VOYBUS_SERVICE_AREA || '').split(',').map(Number);
  if (area.length === 4 && area.every(Number.isFinite)) {
    const [minLatitude, maxLatitude, minLongitude, maxLongitude] = area;
    merged.serviceArea = { minLatitude, maxLatitude, minLongitude, maxLongitude };
  }
  for (const [key, value] of Object.entries(fromEnv)) {
    if (value !== undefined) merged[key] = value;
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (['gps', 'notifications', 'serviceArea'].includes(key) && value) merged[key] = { ...merged[key], ...value };
    else if (value !== undefined) merged[key] = value;
  }
  return merged;
}

module.exports = { DEFAULT_CONFIG, resolveConfig };
