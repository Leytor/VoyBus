import { martinRoutes } from '../martin-common/routes';

export const INBOX_BY_ROLE = { passenger: 'me', guest: 'me', driver: 'driver', admin: 'admin' };

const TYPE_ICON = {
  stop_next: '🚏',
  trip_finished_early: '⏹️',
  incident: '⚠️',
  incident_new: '⚠️',
  line_suspended: '⛔',
  shift_assigned: '🗓️',
  shift_changed: '🗓️',
  shift_upcoming: '⏰',
  shift_not_started: '⏰',
  vehicle_status: '🚌',
  vehicle_out_of_service: '🚌',
  gps_lost: '📡',
  gps_stale: '📡',
};

export function iconFor(type) {
  return TYPE_ICON[type] || '🔔';
}

/**
 * Pantalla a la que lleva cada aviso según el rol. Las pantallas de pasajero son de
 * Gianny (/trip, /lines/[id]); aquí solo se navega a ellas, no se modifican.
 */
export function targetHref(role, notice) {
  const { targetType, targetId } = notice;
  if (!targetType) return null;
  if (role === 'passenger' || role === 'guest') {
    if (targetType === 'trip') return '/trip';
    if (targetType === 'line' && targetId) return `/lines/${targetId}`;
    return null;
  }
  if (role === 'driver') {
    if (targetType === 'trip' && targetId) return martinRoutes.driverTrip(targetId);
    return martinRoutes.driverHome;
  }
  if (role === 'admin') {
    if (targetType === 'incident') return martinRoutes.adminIncidents(targetId);
    if (targetType === 'shift') return martinRoutes.adminShiftForm(targetId);
    if (targetType === 'vehicle') return martinRoutes.adminVehicle(targetId);
    if (targetType === 'trip') return martinRoutes.adminMonitor(targetId);
    if (targetType === 'line') return martinRoutes.adminLine(targetId);
  }
  return null;
}
