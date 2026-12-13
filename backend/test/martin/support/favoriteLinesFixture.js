'use strict';

/**
 * SOLO PRUEBAS — tabla `favorite_lines` con el DDL EXACTO del acuerdo tecnico
 * (seccion 6). En la app la crea la migracion de cuentas de Gianny; aqui se usa
 * para probar NTF-01 en la rama aislada de Martin.
 */
const FAVORITE_LINES_DDL = `CREATE TABLE IF NOT EXISTS favorite_lines (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  line_id INTEGER NOT NULL REFERENCES lines(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, line_id)
)`;

async function createFavoriteLinesFixture(db) {
  await db.run(FAVORITE_LINES_DDL, []);
}

async function addFavoriteLine(db, userId, lineId) {
  await db.run('INSERT OR IGNORE INTO favorite_lines (user_id, line_id) VALUES (?, ?)', [userId, lineId]);
}

module.exports = { createFavoriteLinesFixture, addFavoriteLine, FAVORITE_LINES_DDL };
