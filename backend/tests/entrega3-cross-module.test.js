const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');
const request = require('supertest');
const { applySchema } = require('../src/lib/db');
const { buildApp } = require('../src/app');
const { seed } = require('../scripts/seed');

test('Entrega 3: favoritos y preferencias ACC controlan avisos NTF-01 mediante API real', async () => {
  const db = applySchema(new DatabaseSync(':memory:'));
  db.exec('PRAGMA foreign_keys=ON');
  seed(db);
  const api = request(buildApp(db));
  try {
    const login = async email => ({Authorization: 'Bearer ' + (await api.post('/api/v1/auth/login').send({email,password:'VoyBus2026!'}).expect(200)).body.data.token});
    const passenger = await login('pasajero@voybus.local');
    const admin = await login('admin@voybus.local');
    const guest = {Authorization: 'Bearer ' + (await api.post('/api/v1/auth/guest').expect(201)).body.data.token};
    await api.put('/api/v1/me/favorite-lines/1').set(passenger).expect(200);
    await api.put('/api/v1/me/favorite-lines/2').set(passenger).expect(200);
    const p = (await api.get('/api/v1/me/preferences').set(passenger).expect(200)).body.data;
    await api.put('/api/v1/me/preferences').set(passenger).send({...p,notificationTypes:{...p.notificationTypes,favorites:false}}).expect(200);
    await api.patch('/api/v1/admin/lines/1').set(admin).send({status:'suspended'}).expect(200);
    let inbox = (await api.get('/api/v1/me/notifications').set(passenger).expect(200)).body;
    assert.equal(inbox.data.filter(n=>n.type==='line_suspended').length,0);
    await api.patch('/api/v1/admin/lines/1').set(admin).send({status:'active'}).expect(200);
    await api.put('/api/v1/me/preferences').set(passenger).send(p).expect(200);
    await api.patch('/api/v1/admin/lines/2').set(admin).send({status:'suspended'}).expect(200);
    inbox = (await api.get('/api/v1/me/notifications').set(passenger).expect(200)).body;
    const notice=inbox.data.find(n=>n.type==='line_suspended');
    assert.equal(notice.targetId,2);
    assert.equal(inbox.data.filter(n=>n.type==='line_suspended').length,1);
    const next=(await api.get('/api/v1/me/notifications').set(passenger).expect(200)).body;
    assert.equal(next.data.filter(n=>n.type==='line_suspended').length,1);
    await api.post(`/api/v1/me/notifications/${notice.id}/read`).set(guest).expect(404);
    await api.post(`/api/v1/me/notifications/${notice.id}/read`).set(passenger).expect(200);
    assert.equal((await api.get('/api/v1/me/notifications').set(passenger).expect(200)).body.meta.unreadCount,0);
    assert.equal((await api.get('/api/v1/me/notifications').set(guest).expect(200)).body.data.length,0);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  } finally { db.close(); }
});
