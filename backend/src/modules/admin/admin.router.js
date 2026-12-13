'use strict';

const express = require('express');
const { asyncHandler, sendData, martinErrorHandler, badRequest, notFound } = require('../martin-common/http');
const { parseId, parseOptionalId } = require('../martin-common/validate');
const { actorOf: resolveActor } = require('../martin-common/support');
const { loadShift } = require('../martin-common/shifts.repository');
const { createShiftsService } = require('./shifts.service');
const { createFleetService } = require('./fleet.service');
const { createNetworkService } = require('./network.service');
const { createOperationsService } = require('./operations.service');

/**
 * Endpoints de administracion. Montar bajo /api/v1. Todos exigen rol `admin`
 * (401 sin sesion, 403 con otro rol), aplicado por ruta para no interferir con
 * las rutas de Gianny en el mismo prefijo.
 *
 *  ADM-01 lineas/recorridos/paraderos · ADM-02 conductores/vehiculos/incidencias
 *  ADM-03 turnos · ADM-04 monitoreo
 */
function createAdminRouter(deps) {
  const shifts = createShiftsService(deps);
  const fleet = createFleetService(deps);
  const network = createNetworkService(deps);
  const operations = createOperationsService(deps);
  const onlyAdmin = deps.auth.requireRole('admin');
  const json = express.json({ limit: '50kb' });
  const actorOf = (req) => resolveActor(deps, req);
  const router = express.Router();

  const get = (path, handler) => router.get(path, onlyAdmin, asyncHandler(handler));
  const write = (method, path, handler, status = 200) =>
    router[method](path, onlyAdmin, json, asyncHandler(async (req, res) => sendData(res, await handler(req), status)));

  // ------------------------------------------------------- ADM-02 conductores
  get('/admin/drivers', async (req, res) => sendData(res, await fleet.listDrivers()));
  get('/admin/drivers/:driverId', async (req, res) => sendData(res, await fleet.getDriver(parseId(req.params.driverId, 'driverId'))));
  write('post', '/admin/drivers', (req) => fleet.createDriver(actorOf(req), req.body), 201);
  write('patch', '/admin/drivers/:driverId', (req) =>
    fleet.updateDriver(actorOf(req), parseId(req.params.driverId, 'driverId'), req.body));

  // -------------------------------------------------------- ADM-02 vehiculos
  get('/admin/vehicles', async (req, res) => sendData(res, await fleet.listVehicles()));
  get('/admin/vehicles/:vehicleId', async (req, res) =>
    sendData(res, await fleet.getVehicleDetail(parseId(req.params.vehicleId, 'vehicleId'))));
  write('post', '/admin/vehicles', (req) => fleet.createVehicle(actorOf(req), req.body), 201);
  write('patch', '/admin/vehicles/:vehicleId', (req) =>
    fleet.updateVehicle(actorOf(req), parseId(req.params.vehicleId, 'vehicleId'), req.body));
  get('/admin/vehicles/:vehicleId/status-history', async (req, res) =>
    sendData(res, await fleet.getStatusHistory(parseId(req.params.vehicleId, 'vehicleId'))));
  write('post', '/admin/vehicles/:vehicleId/status', (req) =>
    fleet.changeStatus(actorOf(req), parseId(req.params.vehicleId, 'vehicleId'), req.body), 201);

  // ----------------------------------------------------- ADM-02 incidencias
  get('/admin/incidents', async (req, res) => sendData(res, await fleet.listIncidents(req.query)));
  get('/admin/incidents/:incidentId', async (req, res) =>
    sendData(res, await fleet.getIncident(parseId(req.params.incidentId, 'incidentId'))));
  write('post', '/admin/incidents/:incidentId/resolve', (req) =>
    fleet.resolveIncident(actorOf(req), parseId(req.params.incidentId, 'incidentId'), req.body));

  // ----------------------------------------------------------- ADM-01 red
  get('/admin/lines', async (req, res) => sendData(res, await network.listLines()));
  get('/admin/lines/:lineId', async (req, res) => sendData(res, await network.getLine(parseId(req.params.lineId, 'lineId'))));
  write('post', '/admin/lines', (req) => network.createLine(actorOf(req), req.body), 201);
  write('patch', '/admin/lines/:lineId', (req) => network.updateLine(actorOf(req), parseId(req.params.lineId, 'lineId'), req.body));

  get('/admin/routes', async (req, res) => sendData(res, await network.listRoutes(req.query)));
  get('/admin/routes/:routeId', async (req, res) => sendData(res, await network.getRoute(parseId(req.params.routeId, 'routeId'))));
  write('post', '/admin/routes', (req) => network.createRoute(actorOf(req), req.body), 201);
  write('patch', '/admin/routes/:routeId', (req) =>
    network.updateRoute(actorOf(req), parseId(req.params.routeId, 'routeId'), req.body));
  for (const method of ['post', 'put']) {
    write(method, '/admin/routes/:routeId/stops', (req) =>
      network.replaceRouteStops(actorOf(req), parseId(req.params.routeId, 'routeId'), req.body));
  }

  get('/admin/stops', async (req, res) => sendData(res, await network.listStops(req.query)));
  get('/admin/stops/:stopId', async (req, res) => sendData(res, await network.getStop(parseId(req.params.stopId, 'stopId'))));
  write('post', '/admin/stops', (req) => network.createStop(actorOf(req), req.body), 201);
  write('patch', '/admin/stops/:stopId', (req) => network.updateStop(actorOf(req), parseId(req.params.stopId, 'stopId'), req.body));

  // ------------------------------------------------------- ADM-04 monitoreo
  get('/admin/operations', async (req, res) =>
    sendData(res, await operations.getOperations({ lineId: parseOptionalId(req.query.lineId, 'lineId') })));

  // ---------------------------------------------------------- ADM-03 turnos
  get('/admin/shifts', async (req, res) => {
    const query = {
      from: req.query.from,
      to: req.query.to,
      driverUserId: parseOptionalId(req.query.driverUserId, 'driverUserId'),
      vehicleId: parseOptionalId(req.query.vehicleId, 'vehicleId'),
    };
    sendData(res, await shifts.listShifts(query));
  });
  get('/admin/shifts/:shiftId', async (req, res) => {
    const shift = await loadShift(deps.db, deps.clock.now(), parseId(req.params.shiftId, 'shiftId'));
    if (!shift) throw notFound('SHIFT_NOT_FOUND', 'El turno no existe.');
    sendData(res, shift);
  });
  write('post', '/admin/shifts', (req) => shifts.createShift(actorOf(req), req.body), 201);
  write('patch', '/admin/shifts/:shiftId', (req) =>
    shifts.updateShift(actorOf(req), parseId(req.params.shiftId, 'shiftId'), req.body));

  // ------------------------------------------------ historial de cambios
  get('/admin/audit-log', async (req, res) => {
    const types = ['line', 'route', 'stop', 'driver', 'vehicle', 'shift', 'incident'];
    if (!types.includes(req.query.entityType)) {
      throw badRequest('VALIDATION_ERROR', 'Tipo de entidad no válido.', { entityType: types.join(' | ') });
    }
    const entityId = parseId(req.query.entityId, 'entityId');
    const rows = await deps.db.all(
      `SELECT a.*, u.full_name AS actor_name FROM admin_audit_log a LEFT JOIN users u ON u.id = a.actor_user_id
        WHERE a.entity_type = ? AND a.entity_id = ? ORDER BY a.id DESC LIMIT 100`,
      [req.query.entityType, entityId],
    );
    sendData(res, rows.map((r) => ({
      id: r.id, entityType: r.entity_type, entityId: r.entity_id, action: r.action,
      actor: r.actor_user_id ? { id: r.actor_user_id, fullName: r.actor_name } : null,
      changes: JSON.parse(r.changes_json), createdAt: r.created_at,
    })));
  });

  router.use(martinErrorHandler);
  return router;
}

module.exports = { createAdminRouter };
