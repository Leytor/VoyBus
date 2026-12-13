'use strict';

const express = require('express');
const { asyncHandler, sendData, martinErrorHandler, badRequest, unauthorized } = require('../martin-common/http');
const { parseId } = require('../martin-common/validate');
const { actorOf: resolveActor } = require('../martin-common/support');
const { applyOperationsUpgrade } = require('../martin-common/operations.upgrade');
const { createNotificationsService } = require('./notifications.service');

/**
 * Bandejas de avisos dentro de la aplicacion. Montar bajo /api/v1.
 *  - /me/notifications      pasajero registrado o invitado (NTF-01)
 *  - /driver/notifications  conductor (NTF-02)
 *  - /admin/notifications   administrador (NTF-03)
 * Respuesta: { data: [{ id, type, title, body, createdAt, readAt, targetType, targetId }], meta: { unreadCount } }
 * Las consultas siempre se filtran por el actor autenticado.
 */
function createNotificationsRouter(deps) {
  applyOperationsUpgrade(deps.db);
  const service = createNotificationsService(deps);
  const actorOf = (req) => resolveActor(deps, req);
  const router = express.Router();

  function parseListQuery(query) {
    const limit = query.limit === undefined ? 50 : Number(query.limit);
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
      throw badRequest('VALIDATION_ERROR', 'limit debe ser un entero entre 1 y 100.', { limit: '1..100' });
    }
    return { limit, unreadOnly: query.unreadOnly === 'true' };
  }

  function recipientOf(req) {
    const actor = actorOf(req);
    if (actor.role === 'guest') {
      if (!actor.guestSessionId) throw unauthorized('La sesión de invitado no es válida.');
      return { guestSessionId: actor.guestSessionId };
    }
    return { userId: actor.userId };
  }

  const inboxes = [
    { prefix: '/me', roles: ['passenger', 'guest'], reconcile: (r) => service.reconcilePassenger(r) },
    { prefix: '/driver', roles: ['driver'], reconcile: (r) => service.reconcileDriver(r.userId) },
    { prefix: '/admin', roles: ['admin'], reconcile: () => service.reconcileAdmin() },
  ];

  for (const inbox of inboxes) {
    const guard = deps.auth.requireRole(...inbox.roles);
    router.get(
      `${inbox.prefix}/notifications`,
      guard,
      asyncHandler(async (req, res) => {
        const options = parseListQuery(req.query);
        const recipient = recipientOf(req);
        // Reconciliacion idempotente: crea avisos de estados actuales sin duplicar event_key.
        await deps.db.transaction(() => inbox.reconcile(recipient));
        const { items, unreadCount } = await service.list(recipient, options);
        sendData(res, items, 200, { unreadCount });
      }),
    );
    router.post(
      `${inbox.prefix}/notifications/:notificationId/read`,
      guard,
      asyncHandler(async (req, res) => {
        const id = parseId(req.params.notificationId, 'notificationId');
        sendData(res, await service.markRead(recipientOf(req), id));
      }),
    );
  }

  router.use(martinErrorHandler);
  return router;
}

module.exports = { createNotificationsRouter };
