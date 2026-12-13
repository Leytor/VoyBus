'use strict';

/**
 * Utilidades compartidas por los modulos de Entrega 3 de Martin:
 * actor de la sesion, auditoria, ubicacion atrasada y validacion de textos.
 */
const { badRequest } = require('./http');

/**
 * Actor de la sesion. `auth.getActor` (app.js de Gianny) entrega { userId, role };
 * para invitados se toma ademas `guestSessionId` de `req.actor`, que ya fija el
 * middleware compartido. No se crea una segunda autenticacion.
 */
function actorOf(deps, req) {
  const base = deps.auth.getActor(req) || {};
  const raw = req.actor || {};
  const role = base.role || raw.role;
  const userId = role === 'guest' ? null : (base.userId ?? raw.userId ?? raw.id ?? null);
  const guestSessionId = role === 'guest' ? (base.guestSessionId ?? raw.guestSessionId ?? null) : null;
  return { userId, role, guestSessionId };
}

/** Registro de auditoria: quien, cuando y que cambio. Devuelve el id del registro. */
async function recordAudit(db, { entityType, entityId, action, actorUserId = null, changes = {}, at }) {
  const result = await db.run(
    `INSERT INTO admin_audit_log (entity_type, entity_id, action, actor_user_id, changes_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [entityType, entityId, action, actorUserId, JSON.stringify(changes), at],
  );
  return Number(result.lastInsertRowid);
}

/** Ubicacion atrasada: sin lectura o con lectura mas antigua que `staleAfterSeconds`. */
function isLocationStale(sampledAt, nowMs, staleAfterSeconds) {
  if (!sampledAt) return true;
  return nowMs - Date.parse(sampledAt) > staleAfterSeconds * 1000;
}

/**
 * Texto obligatorio u opcional con largo acotado. Devuelve el texto recortado
 * o null (si es opcional y viene vacio). Lanza 400 VALIDATION_ERROR.
 */
function text(value, field, { required = true, min = 1, max = 500 } = {}) {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    if (required) throw badRequest('VALIDATION_ERROR', `El campo "${field}" es obligatorio.`, { [field]: 'Campo obligatorio.' });
    return null;
  }
  if (typeof value !== 'string') {
    throw badRequest('VALIDATION_ERROR', `El campo "${field}" debe ser texto.`, { [field]: 'Debe ser texto.' });
  }
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw badRequest('VALIDATION_ERROR', `El campo "${field}" debe tener entre ${min} y ${max} caracteres.`, {
      [field]: `Entre ${min} y ${max} caracteres.`,
    });
  }
  return trimmed;
}

/** Asegura que el cuerpo sea un objeto JSON. */
function bodyObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('VALIDATION_ERROR', 'El cuerpo de la petición debe ser un objeto JSON.');
  }
  return body;
}

/** Diferencias campo a campo { campo: { from, to } } (solo lo que cambio). */
function diff(before, after) {
  const changes = {};
  for (const key of Object.keys(after)) {
    if (after[key] === undefined) continue;
    const from = before[key] === undefined ? null : before[key];
    if (JSON.stringify(from) !== JSON.stringify(after[key])) changes[key] = { from, to: after[key] };
  }
  return changes;
}

/** Hora local para textos de avisos (zona configurable; por defecto Chile continental). */
function localTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('es-CL', {
      timeZone: process.env.VOYBUS_TIMEZONE || 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false,
    });
  } catch {
    return `${iso.slice(11, 16)} UTC`;
  }
}

module.exports = { actorOf, recordAudit, isLocationStale, text, bodyObject, diff, localTime };
