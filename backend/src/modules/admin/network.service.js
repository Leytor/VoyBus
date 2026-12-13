'use strict';

/**
 * ADM-01: gestion de lineas, recorridos y paraderos.
 *
 *  - Crear, editar y activar/desactivar sin DELETE destructivo de datos referenciados.
 *  - Codigos de linea y de paradero unicos (409).
 *  - Recorrido: linea, sentido, dias y horario, paraderos ordenados (inicio y termino),
 *    y geometria (si no se envia, se arma con las coordenadas de los paraderos).
 *  - Lo desactivado no se puede usar en nuevas asignaciones (ADM-03 y VEH-01 ya
 *    validan `routes.enabled`, `lines.status` y aqui `stops.active`).
 *  - Los viajes en curso no cambian: usan `trip_stops` y `trip_route_snapshots`.
 *  - Mismas tablas que leen las consultas publicas RED-01/RED-02 de Gianny: los
 *    cambios se ven de inmediato en /lines, /routes/:id y /stops.
 */
const { badRequest, conflict, notFound, unprocessable } = require('../martin-common/http');
const { bodyObject, diff, recordAudit, text } = require('../martin-common/support');
const { parseOptionalId } = require('../martin-common/validate');
const { applyOperationsUpgrade } = require('../martin-common/operations.upgrade');
const { createNotificationsService } = require('../notifications/notifications.service');

const LINE_CODE = /^[A-Z0-9-]{2,16}$/;
const STOP_CODE = /^[A-Z0-9-]{2,16}$/;
const COLOR = /^#[0-9A-Fa-f]{6}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const LINE_STATUSES = ['active', 'suspended', 'disabled'];
const DIRECTIONS = ['outbound', 'inbound'];
const MAX_GEOMETRY_POINTS = 500;
const MAX_ROUTE_STOPS = 80;

function validationError(errors) {
  if (Object.keys(errors).length) throw badRequest('VALIDATION_ERROR', 'Hay campos con formato inválido.', errors);
}

function mapLine(row) {
  return {
    id: row.id, code: row.code, name: row.name, colorHex: row.color_hex, status: row.status,
    routesCount: row.routes_count === undefined ? undefined : Number(row.routes_count),
  };
}

function mapStop(row) {
  return {
    id: row.id, code: row.code, name: row.name, latitude: row.latitude, longitude: row.longitude,
    active: row.active === 1,
    routesCount: row.routes_count === undefined ? undefined : Number(row.routes_count),
  };
}

function createNetworkService({ db, clock, config }) {
  applyOperationsUpgrade(db);
  const notifications = createNotificationsService({ db, clock, config });
  const nowIso = () => clock.now().toISOString();
  const area = config.serviceArea;

  // ------------------------------------------------------------------ lineas

  async function listLines() {
    const rows = await db.all(
      `SELECT l.*, (SELECT COUNT(*) FROM routes r WHERE r.line_id = l.id) AS routes_count FROM lines l ORDER BY l.code`,
    );
    return rows.map(mapLine);
  }

  async function getLine(lineId) {
    const row = await db.get('SELECT * FROM lines WHERE id = ?', [lineId]);
    if (!row) throw notFound('LINE_NOT_FOUND', 'La línea no existe.');
    return { ...mapLine(row), routes: await listRoutes({ lineId }) };
  }

  function parseLine(raw, { partial }) {
    const body = bodyObject(raw);
    const errors = {};
    const out = {};
    const has = (k) => body[k] !== undefined;
    if (has('code') || !partial) {
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      if (!LINE_CODE.test(code)) errors.code = 'De 2 a 16 letras, números o guiones.';
      else out.code = code;
    }
    if (has('name') || !partial) {
      try { out.name = text(body.name, 'name', { min: 3, max: 80 }); } catch { errors.name = 'Entre 3 y 80 caracteres.'; }
    }
    if (has('colorHex') || !partial) {
      if (typeof body.colorHex !== 'string' || !COLOR.test(body.colorHex)) errors.colorHex = 'Color hexadecimal #RRGGBB.';
      else out.colorHex = body.colorHex.toUpperCase();
    }
    if (has('status')) {
      if (!LINE_STATUSES.includes(body.status)) errors.status = LINE_STATUSES.join(' | ');
      else out.status = body.status;
    }
    validationError(errors);
    return out;
  }

  async function assertLineCodeFree(code, excludeId = 0) {
    if (code && await db.get('SELECT id FROM lines WHERE code = ? AND id <> ?', [code, excludeId])) {
      throw conflict('LINE_CODE_TAKEN', 'Ya existe una línea con ese código.', { field: 'code' });
    }
  }

  async function createLine(actor, raw) {
    const input = parseLine(raw, { partial: false });
    const id = await db.transaction(async () => {
      await assertLineCodeFree(input.code);
      const result = await db.run('INSERT INTO lines (code, name, color_hex, status) VALUES (?, ?, ?, ?)', [
        input.code, input.name, input.colorHex, input.status || 'active',
      ]);
      const lineId = Number(result.lastInsertRowid);
      await recordAudit(db, { entityType: 'line', entityId: lineId, action: 'created', actorUserId: actor.userId, changes: input, at: nowIso() });
      return lineId;
    });
    return getLine(id);
  }

  async function updateLine(actor, lineId, raw) {
    const input = parseLine(raw, { partial: true });
    if (!Object.keys(input).length) throw badRequest('VALIDATION_ERROR', 'No se indicaron cambios.');
    await db.transaction(async () => {
      const row = await db.get('SELECT * FROM lines WHERE id = ?', [lineId]);
      if (!row) throw notFound('LINE_NOT_FOUND', 'La línea no existe.');
      await assertLineCodeFree(input.code, lineId);
      const current = mapLine(row);
      const next = {
        code: input.code ?? current.code, name: input.name ?? current.name,
        colorHex: input.colorHex ?? current.colorHex, status: input.status ?? current.status,
      };
      await db.run('UPDATE lines SET code = ?, name = ?, color_hex = ?, status = ? WHERE id = ?', [
        next.code, next.name, next.colorHex, next.status, lineId,
      ]);
      const changes = diff(current, next);
      const statusChanged = changes.status !== undefined;
      const auditId = await recordAudit(db, {
        entityType: 'line', entityId: lineId,
        action: statusChanged && next.status === 'suspended' ? 'suspended' : 'updated',
        actorUserId: actor.userId, changes, at: nowIso(),
      });
      // NTF-01: aviso a quienes tienen la linea como favorita (un episodio por suspension).
      if (statusChanged && next.status === 'suspended') await notifications.emitLineSuspended(lineId, String(auditId));
    });
    return getLine(lineId);
  }

  // --------------------------------------------------------------- paraderos

  async function listStops(query = {}) {
    const search = typeof query.search === 'string' ? `%${query.search.trim().slice(0, 80)}%` : '%';
    const includeInactive = query.includeInactive !== 'false';
    const rows = await db.all(
      `SELECT s.*, (SELECT COUNT(*) FROM route_stops rs JOIN routes r ON r.id = rs.route_id
                     WHERE rs.stop_id = s.id AND r.enabled = 1) AS routes_count
         FROM stops s
        WHERE (s.code LIKE ? OR s.name LIKE ?) AND (? = 1 OR s.active = 1)
        ORDER BY s.code LIMIT 500`,
      [search, search, includeInactive ? 1 : 0],
    );
    return rows.map(mapStop);
  }

  async function getStop(stopId) {
    const row = await db.get('SELECT * FROM stops WHERE id = ?', [stopId]);
    if (!row) throw notFound('STOP_NOT_FOUND', 'El paradero no existe.');
    const routes = await db.all(
      `SELECT r.id, r.direction, r.enabled, l.code AS line_code, rs.sequence
         FROM route_stops rs JOIN routes r ON r.id = rs.route_id JOIN lines l ON l.id = r.line_id
        WHERE rs.stop_id = ? ORDER BY l.code, r.direction`,
      [stopId],
    );
    return {
      ...mapStop(row),
      routes: routes.map((r) => ({ routeId: r.id, direction: r.direction, enabled: r.enabled === 1, lineCode: r.line_code, sequence: r.sequence })),
    };
  }

  /** Validacion geografica: numeros finitos, rangos y zona de servicio configurada. */
  function validCoordinate(lat, lng) {
    return typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng) &&
      lat >= area.minLatitude && lat <= area.maxLatitude && lng >= area.minLongitude && lng <= area.maxLongitude;
  }

  function parseStop(raw, { partial }) {
    const body = bodyObject(raw);
    const errors = {};
    const out = {};
    const has = (k) => body[k] !== undefined;
    if (has('code') || !partial) {
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      if (!STOP_CODE.test(code)) errors.code = 'De 2 a 16 letras, números o guiones.';
      else out.code = code;
    }
    if (has('name') || !partial) {
      try { out.name = text(body.name, 'name', { min: 3, max: 80 }); } catch { errors.name = 'Entre 3 y 80 caracteres.'; }
    }
    if (has('latitude') || has('longitude') || !partial) {
      if (!has('latitude') || !has('longitude')) errors.location = 'Envía latitud y longitud juntas.';
      else if (!validCoordinate(body.latitude, body.longitude)) {
        errors.location = `Coordenadas fuera de la zona de servicio (lat ${area.minLatitude}..${area.maxLatitude}, ` +
          `lng ${area.minLongitude}..${area.maxLongitude}).`;
      } else {
        out.latitude = body.latitude;
        out.longitude = body.longitude;
      }
    }
    if (has('active')) {
      if (typeof body.active !== 'boolean') errors.active = 'Debe ser verdadero o falso.';
      else out.active = body.active;
    }
    validationError(errors);
    return out;
  }

  async function assertStopCodeFree(code, excludeId = 0) {
    if (code && await db.get('SELECT id FROM stops WHERE code = ? AND id <> ?', [code, excludeId])) {
      throw conflict('STOP_CODE_TAKEN', 'Ya existe un paradero con ese código.', { field: 'code' });
    }
  }

  async function createStop(actor, raw) {
    const input = parseStop(raw, { partial: false });
    const id = await db.transaction(async () => {
      await assertStopCodeFree(input.code);
      const result = await db.run('INSERT INTO stops (code, name, latitude, longitude, active) VALUES (?, ?, ?, ?, ?)', [
        input.code, input.name, input.latitude, input.longitude, input.active === false ? 0 : 1,
      ]);
      const stopId = Number(result.lastInsertRowid);
      await recordAudit(db, { entityType: 'stop', entityId: stopId, action: 'created', actorUserId: actor.userId, changes: input, at: nowIso() });
      return stopId;
    });
    return getStop(id);
  }

  async function updateStop(actor, stopId, raw) {
    const input = parseStop(raw, { partial: true });
    if (!Object.keys(input).length) throw badRequest('VALIDATION_ERROR', 'No se indicaron cambios.');
    await db.transaction(async () => {
      const row = await db.get('SELECT * FROM stops WHERE id = ?', [stopId]);
      if (!row) throw notFound('STOP_NOT_FOUND', 'El paradero no existe.');
      await assertStopCodeFree(input.code, stopId);
      if (input.active === false && row.active === 1) {
        const used = await db.all(
          `SELECT r.id, l.code AS line_code FROM route_stops rs JOIN routes r ON r.id = rs.route_id
             JOIN lines l ON l.id = r.line_id WHERE rs.stop_id = ? AND r.enabled = 1`,
          [stopId],
        );
        if (used.length) {
          throw conflict('STOP_IN_USE', 'El paradero forma parte de recorridos habilitados; quítalo de ellos antes de desactivarlo.', {
            routes: used.map((r) => ({ routeId: r.id, lineCode: r.line_code })),
          });
        }
      }
      const current = mapStop(row);
      const next = {
        code: input.code ?? current.code, name: input.name ?? current.name,
        latitude: input.latitude ?? current.latitude, longitude: input.longitude ?? current.longitude,
        active: input.active ?? current.active,
      };
      await db.run('UPDATE stops SET code = ?, name = ?, latitude = ?, longitude = ?, active = ? WHERE id = ?', [
        next.code, next.name, next.latitude, next.longitude, next.active ? 1 : 0, stopId,
      ]);
      await recordAudit(db, { entityType: 'stop', entityId: stopId, action: 'updated', actorUserId: actor.userId, changes: diff(current, next), at: nowIso() });
    });
    return getStop(stopId);
  }

  // -------------------------------------------------------------- recorridos

  async function listRoutes({ lineId = null } = {}) {
    const rows = await db.all(
      `SELECT r.*, l.code AS line_code, l.name AS line_name, l.color_hex, l.status AS line_status,
              (SELECT COUNT(*) FROM route_stops rs WHERE rs.route_id = r.id) AS stops_count
         FROM routes r JOIN lines l ON l.id = r.line_id
        WHERE (? IS NULL OR r.line_id = ?) ORDER BY l.code, r.direction, r.id`,
      [lineId, lineId],
    );
    return rows.map(mapRouteSummary);
  }

  function mapRouteSummary(r) {
    return {
      id: r.id,
      lineId: r.line_id,
      line: { id: r.line_id, code: r.line_code, name: r.line_name, colorHex: r.color_hex, status: r.line_status },
      direction: r.direction,
      startLabel: r.start_label,
      endLabel: r.end_label,
      serviceDays: JSON.parse(r.service_days_json),
      startTimeLocal: r.start_time_local,
      endTimeLocal: r.end_time_local,
      enabled: r.enabled === 1,
      stopsCount: Number(r.stops_count || 0),
    };
  }

  async function getRoute(routeId) {
    const r = await db.get(
      `SELECT r.*, l.code AS line_code, l.name AS line_name, l.color_hex, l.status AS line_status,
              (SELECT COUNT(*) FROM route_stops rs WHERE rs.route_id = r.id) AS stops_count
         FROM routes r JOIN lines l ON l.id = r.line_id WHERE r.id = ?`,
      [routeId],
    );
    if (!r) throw notFound('ROUTE_NOT_FOUND', 'El recorrido no existe.');
    const stops = await db.all(
      `SELECT rs.sequence, s.id, s.code, s.name, s.latitude, s.longitude, s.active
         FROM route_stops rs JOIN stops s ON s.id = rs.stop_id WHERE rs.route_id = ? ORDER BY rs.sequence`,
      [routeId],
    );
    const activeTrips = await db.get(
      `SELECT COUNT(*) AS n FROM trips t JOIN shift_trips st ON st.id = t.shift_trip_id
        WHERE st.route_id = ? AND t.status = 'active'`,
      [routeId],
    );
    return {
      ...mapRouteSummary(r),
      geometry: JSON.parse(r.geometry_json),
      stops: stops.map((s) => ({ sequence: s.sequence, ...mapStop(s) })),
      activeTrips: Number(activeTrips.n),
    };
  }

  function parseGeometry(value, errors) {
    if (!Array.isArray(value) || value.length < 2 || value.length > MAX_GEOMETRY_POINTS) {
      errors.geometry = `Entre 2 y ${MAX_GEOMETRY_POINTS} puntos { latitude, longitude }.`;
      return undefined;
    }
    const points = value.map((p) => (p && typeof p === 'object' ? { latitude: p.latitude, longitude: p.longitude } : {}));
    if (points.some((p) => !validCoordinate(p.latitude, p.longitude))) {
      errors.geometry = 'Hay puntos de la geometría fuera de la zona de servicio.';
      return undefined;
    }
    return points;
  }

  function parseStopIds(value, errors) {
    if (!Array.isArray(value) || value.length < 2 || value.length > MAX_ROUTE_STOPS) {
      errors.stopIds = `Selecciona entre 2 y ${MAX_ROUTE_STOPS} paraderos en orden.`;
      return undefined;
    }
    if (value.some((id) => !Number.isSafeInteger(id) || id < 1)) {
      errors.stopIds = 'Los paraderos deben ser identificadores numéricos.';
      return undefined;
    }
    if (new Set(value).size !== value.length) {
      errors.stopIds = 'Un paradero no puede repetirse en el mismo recorrido.';
      return undefined;
    }
    return value;
  }

  function parseRoute(raw, { partial }) {
    const body = bodyObject(raw);
    const errors = {};
    const out = {};
    const has = (k) => body[k] !== undefined;
    if (!partial) {
      if (!Number.isSafeInteger(body.lineId) || body.lineId < 1) errors.lineId = 'Línea obligatoria.';
      else out.lineId = body.lineId;
    } else if (has('lineId')) errors.lineId = 'La línea de un recorrido no se puede cambiar; crea otro recorrido.';
    if (has('direction') || !partial) {
      if (!DIRECTIONS.includes(body.direction)) errors.direction = 'outbound (ida) | inbound (regreso).';
      else out.direction = body.direction;
    }
    if (has('serviceDays') || !partial) {
      const days = body.serviceDays;
      if (!Array.isArray(days) || !days.length || days.some((d) => !Number.isSafeInteger(d) || d < 1 || d > 7) ||
          new Set(days).size !== days.length) {
        errors.serviceDays = 'Días 1 (lunes) a 7 (domingo), sin repetir.';
      } else out.serviceDays = days.slice().sort((a, b) => a - b);
    }
    for (const key of ['startTimeLocal', 'endTimeLocal']) {
      if (has(key) || !partial) {
        if (typeof body[key] !== 'string' || !TIME.test(body[key])) errors[key] = 'Hora HH:MM.';
        else out[key] = body[key];
      }
    }
    if (out.startTimeLocal && out.endTimeLocal && out.startTimeLocal === out.endTimeLocal) {
      errors.endTimeLocal = 'El término debe ser distinto del inicio.';
    }
    for (const key of ['startLabel', 'endLabel']) {
      if (has(key)) {
        try { out[key] = text(body[key], key, { min: 2, max: 80 }); } catch { errors[key] = 'Entre 2 y 80 caracteres.'; }
      }
    }
    if (has('stopIds') || !partial) out.stopIds = parseStopIds(body.stopIds, errors);
    if (has('geometry')) out.geometry = parseGeometry(body.geometry, errors);
    if (has('enabled')) {
      if (typeof body.enabled !== 'boolean') errors.enabled = 'Debe ser verdadero o falso.';
      else out.enabled = body.enabled;
    }
    validationError(errors);
    return out;
  }

  /** Paraderos activos en el orden recibido; 422 si alguno no existe o esta desactivado. */
  async function loadStopsInOrder(stopIds) {
    const marks = stopIds.map(() => '?').join(',');
    const rows = await db.all(`SELECT * FROM stops WHERE id IN (${marks})`, stopIds);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const missing = stopIds.filter((id) => !byId.has(id));
    if (missing.length) throw unprocessable('STOP_NOT_FOUND', 'Hay paraderos que no existen.', { stopIds: missing });
    const inactive = stopIds.filter((id) => byId.get(id).active !== 1);
    if (inactive.length) {
      throw unprocessable('STOP_INACTIVE', 'Un paradero desactivado no puede asignarse a un recorrido.', { stopIds: inactive });
    }
    return stopIds.map((id) => byId.get(id));
  }

  async function writeRouteStops(routeId, stops) {
    // Reemplazo atomico (dentro de la transaccion del llamador). trip_stops no depende de route_stops.
    await db.run('DELETE FROM route_stops WHERE route_id = ?', [routeId]);
    for (let i = 0; i < stops.length; i += 1) {
      await db.run('INSERT INTO route_stops (route_id, stop_id, sequence) VALUES (?, ?, ?)', [routeId, stops[i].id, i + 1]);
    }
  }

  const geometryFromStops = (stops) => stops.map((s) => ({ latitude: s.latitude, longitude: s.longitude }));

  async function assertRouteUnique(lineId, direction, startLabel, endLabel, excludeId = 0) {
    const dup = await db.get(
      `SELECT id FROM routes WHERE line_id = ? AND direction = ? AND start_label = ? AND end_label = ? AND id <> ?`,
      [lineId, direction, startLabel, endLabel, excludeId],
    );
    if (dup) throw conflict('ROUTE_DUPLICATED', 'La línea ya tiene un recorrido con ese sentido, inicio y término.', { routeId: dup.id });
  }

  async function createRoute(actor, raw) {
    const input = parseRoute(raw, { partial: false });
    const id = await db.transaction(async () => {
      const line = await db.get('SELECT id, status FROM lines WHERE id = ?', [input.lineId]);
      if (!line) throw unprocessable('LINE_NOT_FOUND', 'La línea no existe.');
      if (line.status === 'disabled') throw unprocessable('LINE_DISABLED', 'No se pueden agregar recorridos a una línea deshabilitada.');
      const stops = await loadStopsInOrder(input.stopIds);
      const startLabel = input.startLabel || stops[0].name;
      const endLabel = input.endLabel || stops[stops.length - 1].name;
      await assertRouteUnique(input.lineId, input.direction, startLabel, endLabel);
      const result = await db.run(
        `INSERT INTO routes (line_id, direction, start_label, end_label, service_days_json, start_time_local,
                             end_time_local, geometry_json, enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [input.lineId, input.direction, startLabel, endLabel, JSON.stringify(input.serviceDays), input.startTimeLocal,
          input.endTimeLocal, JSON.stringify(input.geometry || geometryFromStops(stops)), input.enabled === false ? 0 : 1],
      );
      const routeId = Number(result.lastInsertRowid);
      await writeRouteStops(routeId, stops);
      await recordAudit(db, {
        entityType: 'route', entityId: routeId, action: 'created', actorUserId: actor.userId, at: nowIso(),
        changes: { ...input, geometry: input.geometry ? `${input.geometry.length} puntos` : 'desde paraderos' },
      });
      return routeId;
    });
    return getRoute(id);
  }

  async function updateRoute(actor, routeId, raw) {
    const input = parseRoute(raw, { partial: true });
    if (!Object.keys(input).length) throw badRequest('VALIDATION_ERROR', 'No se indicaron cambios.');
    await db.transaction(async () => {
      const current = await getRoute(routeId);
      let stops = null;
      if (input.stopIds) stops = await loadStopsInOrder(input.stopIds);
      if (input.enabled === true && current.line.status === 'disabled') {
        throw unprocessable('LINE_DISABLED', 'Activa la línea antes de habilitar el recorrido.');
      }
      const next = {
        direction: input.direction ?? current.direction,
        serviceDays: input.serviceDays ?? current.serviceDays,
        startTimeLocal: input.startTimeLocal ?? current.startTimeLocal,
        endTimeLocal: input.endTimeLocal ?? current.endTimeLocal,
        startLabel: input.startLabel ?? (stops ? stops[0].name : current.startLabel),
        endLabel: input.endLabel ?? (stops ? stops[stops.length - 1].name : current.endLabel),
        enabled: input.enabled ?? current.enabled,
      };
      if (next.startTimeLocal === next.endTimeLocal) {
        throw badRequest('VALIDATION_ERROR', 'El término debe ser distinto del inicio.', { endTimeLocal: 'Distinto del inicio.' });
      }
      await assertRouteUnique(current.lineId, next.direction, next.startLabel, next.endLabel, routeId);
      const geometry = input.geometry || (stops ? geometryFromStops(stops) : current.geometry);
      await db.run(
        `UPDATE routes SET direction = ?, service_days_json = ?, start_time_local = ?, end_time_local = ?,
                           start_label = ?, end_label = ?, geometry_json = ?, enabled = ?
          WHERE id = ?`,
        [next.direction, JSON.stringify(next.serviceDays), next.startTimeLocal, next.endTimeLocal, next.startLabel,
          next.endLabel, JSON.stringify(geometry), next.enabled ? 1 : 0, routeId],
      );
      if (stops) await writeRouteStops(routeId, stops);
      const changes = diff(
        { ...current, stopIds: current.stops.map((s) => s.id) },
        { ...next, stopIds: input.stopIds },
      );
      if (input.geometry) changes.geometry = { from: `${current.geometry.length} puntos`, to: `${geometry.length} puntos` };
      await recordAudit(db, { entityType: 'route', entityId: routeId, action: 'updated', actorUserId: actor.userId, changes, at: nowIso() });
    });
    return getRoute(routeId);
  }

  /** POST|PUT /admin/routes/:routeId/stops { stopIds, geometry? }: reordenamiento atomico. */
  async function replaceRouteStops(actor, routeId, raw) {
    const body = bodyObject(raw);
    const payload = { stopIds: body.stopIds };
    if (body.geometry !== undefined) payload.geometry = body.geometry;
    return updateRoute(actor, routeId, payload);
  }

  return {
    listLines, getLine, createLine, updateLine,
    listStops, getStop, createStop, updateStop,
    listRoutes: (query = {}) => listRoutes({ lineId: parseOptionalId(query.lineId, 'lineId') }),
    getRoute, createRoute, updateRoute, replaceRouteStops,
  };
}

module.exports = { createNetworkService };
