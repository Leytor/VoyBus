'use strict';

/**
 * SOLO PRUEBAS (Entrega 3): utilidades para simular pasajeros e invitados como
 * los crearia el modulo de Gianny (VIA-01/VIA-02), sin usar su servicio.
 */
const crypto = require('node:crypto');
const { setup } = require('../helpers');
const { createFavoriteLinesFixture, addFavoriteLine } = require('./favoriteLinesFixture');

async function setupE3() {
  const ctx = await setup();
  await createFavoriteLinesFixture(ctx.db);
  const adminToken = await ctx.login('admin.demo@voybus.local');
  const idOf = async (sql, params) => (await ctx.db.get(sql, params)).id;

  /** Sesion de invitado real (token) + su id en guest_sessions. */
  async function guest() {
    const res = await ctx.api.post('/api/v1/auth/guest').expect(200);
    const row = await ctx.db.get('SELECT id FROM guest_sessions ORDER BY id DESC LIMIT 1');
    return { token: res.body.data.token, guestSessionId: row.id };
  }

  /** Vinculo vigente de un pasajero (userId) o invitado (guestSessionId) al viaje. */
  async function link(tripId, { userId = null, guestSessionId = null }) {
    const res = await ctx.db.run('INSERT INTO trip_links (trip_id, user_id, guest_session_id) VALUES (?, ?, ?)', [
      tripId, userId, guestSessionId,
    ]);
    return res.lastInsertRowid;
  }

  /** Solicitud de parada `sent` hacia el paradero `sequence` del viaje. */
  async function request(tripId, linkId, sequence) {
    const stop = await ctx.db.get('SELECT id FROM trip_stops WHERE trip_id = ? AND sequence = ?', [tripId, sequence]);
    const res = await ctx.db.run(
      `INSERT INTO stop_requests (trip_id, trip_link_id, trip_stop_id, status, idempotency_key) VALUES (?, ?, ?, 'sent', ?)`,
      [tripId, linkId, stop.id, crypto.randomUUID()],
    );
    return res.lastInsertRowid;
  }

  const as = (token) => ctx.auth(token);
  const admin = {
    get: (path) => ctx.api.get(`/api/v1${path}`).set(as(adminToken)),
    post: (path, body) => ctx.api.post(`/api/v1${path}`).set(as(adminToken)).send(body),
    patch: (path, body) => ctx.api.patch(`/api/v1${path}`).set(as(adminToken)).send(body),
    put: (path, body) => ctx.api.put(`/api/v1${path}`).set(as(adminToken)).send(body),
  };

  async function inbox(prefix, token) {
    const res = await ctx.api.get(`/api/v1${prefix}/notifications`).set(as(token)).expect(200);
    return res.body;
  }

  return {
    ...ctx, adminToken, admin, idOf, guest, link, request, inbox,
    addFavoriteLine: (userId, lineId) => addFavoriteLine(ctx.db, userId, lineId),
  };
}

module.exports = { setupE3 };
