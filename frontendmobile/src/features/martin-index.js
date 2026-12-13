// Punto de entrada unico del frontend de Martin para la integracion.
// La app final de Gianny monta estas pantallas en sus rutas de Expo Router
// (ver docs/martin/INTEGRACION.md) y envuelve la app con MartinApiProvider.

export { createMartinApi, ApiRequestError } from './martin-common/api';
export { MartinApiProvider, useMartinApi } from './martin-common/MartinApiContext';
export { martinRoutes } from './martin-common/routes';

export { default as ActiveVehiclesScreen } from './vehicles/ActiveVehiclesScreen';
export { default as DriverShiftsScreen } from './driver/DriverShiftsScreen';
export { default as DriverTripScreen } from './driver/DriverTripScreen';
export { default as AdminShiftsScreen } from './admin/AdminShiftsScreen';
export { default as ShiftFormScreen } from './admin/ShiftFormScreen';

// Entrega 3: VEH-03, ADM-01, ADM-02, ADM-04 y avisos NTF-01/02/03.
export { default as AdminMonitorScreen } from './admin/AdminMonitorScreen';
export { default as NetworkScreen } from './admin/NetworkScreen';
export { default as LineFormScreen } from './admin/LineFormScreen';
export { default as RouteFormScreen } from './admin/RouteFormScreen';
export { default as StopFormScreen } from './admin/StopFormScreen';
export { default as FleetScreen } from './admin/FleetScreen';
export { default as DriverFormScreen } from './admin/DriverFormScreen';
export { default as VehicleFormScreen } from './admin/VehicleFormScreen';
export { default as IncidentsScreen } from './admin/IncidentsScreen';
export { NotificationsScreen, NotificationBell } from './notifications';
