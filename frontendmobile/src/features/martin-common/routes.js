// Rutas de Expo Router donde se montan las pantallas de Martin (archivos en src/app/{admin,driver,vehicles,notifications}).
export const martinRoutes = {
  vehicles: '/vehicles',
  notifications: '/notifications',
  driverHome: '/driver',
  driverTrip: (tripId) => `/driver/trip/${tripId}`,
  // ADM-04: el inicio del administrador es el mapa de monitoreo.
  adminHome: '/admin',
  adminMonitor: (tripId) => (tripId ? `/admin?tripId=${tripId}` : '/admin'),
  adminShifts: '/admin/shifts',
  adminShiftForm: (shiftId) => (shiftId ? `/admin/shift?shiftId=${shiftId}` : '/admin/shift'),
  adminNetwork: '/admin/network',
  adminLine: (lineId) => (lineId ? `/admin/line?lineId=${lineId}` : '/admin/line'),
  adminRoute: ({ routeId, lineId } = {}) =>
    routeId ? `/admin/route?routeId=${routeId}` : `/admin/route?lineId=${lineId}`,
  adminStop: (stopId) => (stopId ? `/admin/stop?stopId=${stopId}` : '/admin/stop'),
  adminFleet: '/admin/fleet',
  adminDriver: (driverId) => (driverId ? `/admin/driver?driverId=${driverId}` : '/admin/driver'),
  adminVehicle: (vehicleId) => (vehicleId ? `/admin/vehicle?vehicleId=${vehicleId}` : '/admin/vehicle'),
  adminIncidents: (incidentId) => (incidentId ? `/admin/incidents?incidentId=${incidentId}` : '/admin/incidents'),
};
