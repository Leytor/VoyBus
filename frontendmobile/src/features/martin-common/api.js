// Cliente HTTP de los modulos de Martin, segun CONTRATO_API v1.1.
// La URL base y el token los entrega la app final (configuracion y sesion de Gianny).

const REQUEST_TIMEOUT_MS = 10000;

export class ApiRequestError extends Error {
  constructor({ status, code, message, details }) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.details = details || {};
  }
}

export function createMartinApi({ baseUrl, getToken }) {
  const root = String(baseUrl || '').replace(/\/+$/, '');

  async function request(method, path, { body, auth = true, withMeta = false } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (auth && getToken) {
      const token = await getToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let response;
    try {
      response = await fetch(`${root}${path}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch {
      throw new ApiRequestError({
        status: 0,
        code: 'NETWORK_ERROR',
        message: 'Servidor no disponible. Revisa tu conexión e inténtalo de nuevo.',
      });
    } finally {
      clearTimeout(timer);
    }

    let json = null;
    try {
      json = await response.json();
    } catch {
      json = null;
    }
    if (!response.ok) {
      const error = (json && json.error) || {};
      throw new ApiRequestError({
        status: response.status,
        code: error.code || `HTTP_${response.status}`,
        message: error.message || 'Ocurrió un error inesperado.',
        details: error.details,
      });
    }
    if (withMeta) return { data: json ? json.data : null, meta: (json && json.meta) || {} };
    return json ? json.data : null;
  }

  const query = (params) => {
    const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
    return entries.length ? `?${entries.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}` : '';
  };

  return {
    // --- Vehiculos (publico)
    getActiveVehicles: (lineId) => request('GET', `/vehicles/active${query({ lineId })}`, { auth: false }),

    // --- Conductor (VEH-01, VEH-02)
    getDriverShifts: () => request('GET', '/driver/shifts'),
    // VEH-03: { condition, notes } = estado en que se recibe / entrega el vehiculo.
    startShift: (shiftId, handover) => request('POST', `/driver/shifts/${shiftId}/start`, { body: handover || {} }),
    finishShift: (shiftId, handover) => request('POST', `/driver/shifts/${shiftId}/finish`, { body: handover || {} }),
    recordVehicleCondition: (shiftId, body) => request('POST', `/driver/shifts/${shiftId}/vehicle-condition`, { body }),
    addShiftJustification: (shiftId, body) => request('POST', `/driver/shifts/${shiftId}/justification`, { body }),
    reportIncident: (shiftId, body) => request('POST', `/driver/shifts/${shiftId}/incidents`, { body }),
    startTrip: (shiftTripId) => request('POST', `/driver/shift-trips/${shiftTripId}/start`),
    sendLocation: (tripId, sample) => request('POST', `/driver/trips/${tripId}/locations`, { body: sample }),
    finishTrip: (tripId) => request('POST', `/driver/trips/${tripId}/finish`),
    getStopAlerts: (tripId) => request('GET', `/driver/trips/${tripId}/stop-alerts`),
    markAlertSeen: (eventId) => request('POST', `/driver/alert-events/${eventId}/seen`),

    // --- Administracion (ADM-03)
    getAdminDrivers: () => request('GET', '/admin/drivers'),
    getAdminVehicles: () => request('GET', '/admin/vehicles'),
    getAdminShifts: (params = {}) => request('GET', `/admin/shifts${query(params)}`),
    createShift: (body) => request('POST', '/admin/shifts', { body }),
    updateShift: (shiftId, body) => request('PATCH', `/admin/shifts/${shiftId}`, { body }),
    getAdminShift: (shiftId) => request('GET', `/admin/shifts/${shiftId}`),

    // --- ADM-02 conductores, vehiculos e incidencias
    getAdminDriver: (id) => request('GET', `/admin/drivers/${id}`),
    createDriver: (body) => request('POST', '/admin/drivers', { body }),
    updateDriver: (id, body) => request('PATCH', `/admin/drivers/${id}`, { body }),
    getAdminVehicle: (id) => request('GET', `/admin/vehicles/${id}`),
    createVehicle: (body) => request('POST', '/admin/vehicles', { body }),
    updateVehicle: (id, body) => request('PATCH', `/admin/vehicles/${id}`, { body }),
    changeVehicleStatus: (id, body) => request('POST', `/admin/vehicles/${id}/status`, { body }),
    getIncidents: (params = {}) => request('GET', `/admin/incidents${query(params)}`),
    resolveIncident: (id, body) => request('POST', `/admin/incidents/${id}/resolve`, { body }),

    // --- ADM-01 red
    getAdminLines: () => request('GET', '/admin/lines'),
    getAdminLine: (id) => request('GET', `/admin/lines/${id}`),
    createLine: (body) => request('POST', '/admin/lines', { body }),
    updateLine: (id, body) => request('PATCH', `/admin/lines/${id}`, { body }),
    getAdminRoute: (id) => request('GET', `/admin/routes/${id}`),
    createRoute: (body) => request('POST', '/admin/routes', { body }),
    updateRoute: (id, body) => request('PATCH', `/admin/routes/${id}`, { body }),
    replaceRouteStops: (id, body) => request('PUT', `/admin/routes/${id}/stops`, { body }),
    getAdminStops: (params = {}) => request('GET', `/admin/stops${query(params)}`),
    getAdminStop: (id) => request('GET', `/admin/stops/${id}`),
    createStop: (body) => request('POST', '/admin/stops', { body }),
    updateStop: (id, body) => request('PATCH', `/admin/stops/${id}`, { body }),

    // --- ADM-04 monitoreo
    getOperations: (lineId) => request('GET', `/admin/operations${query({ lineId })}`),

    // --- NTF-01/02/03: inbox = 'me' (pasajero/invitado) | 'driver' | 'admin'
    getNotifications: (inbox) => request('GET', `/${inbox}/notifications${query({ limit: 50 })}`, { withMeta: true }),
    markNotificationRead: (inbox, id) => request('POST', `/${inbox}/notifications/${id}/read`),

    // --- Catalogo (endpoints publicos de Gianny, RED-01)
    getLines: () => request('GET', `/lines${query({ page: 1, pageSize: 100 })}`, { auth: false }),
    getLineRoutes: (lineId) => request('GET', `/lines/${lineId}/routes`, { auth: false }),
    getRoute: (routeId) => request('GET', `/routes/${routeId}`, { auth: false }),
  };
}
