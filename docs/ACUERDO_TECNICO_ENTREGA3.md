# VoyBus — Acuerdo técnico cerrado para Entrega 3

**Base verificada:** archivo `VoyBus-dev (1).zip`, proyecto `VoyBus-dev`, frontend/backend `1.2.0` (no se dispone del SHA de Git en el ZIP). Ambos integrantes deben iniciar desde **el mismo commit de `dev`**. Este documento fija decisiones técnicas del equipo; **no sustituye la ERS**. No marca ningún RF nuevo como completado.

## 1. Alcance validado y reparto definitivo

**Cambios aprobados por el CEO:** RED-02 se reserva para paraderos y RED-03 para vehículos; Android; ACC-01/02 mediante correo y contraseña, sin Google, Apple ni teléfono, conservando invitado; adaptar referencias comerciales en RNF sin eliminar verificaciones aplicables. No hay aprobación para quitar verificación de correo, 2FA u otros criterios.

**Gianny (siete RF):** ACC-01 registro, ACC-02 login, ACC-03 logout, ACC-04 recuperar/cambiar contraseña, ACC-05 perfil, ACC-06 preferencias, ACC-07 historial. Se asigna el módulo de cuentas completo a una persona para evitar que dos ramas cambien al mismo tiempo `auth.js`, `app.js`, `AuthContext.tsx` y los usuarios.

**Martín (siete RF):** VEH-03 estado de vehículo y turno; ADM-01 líneas/recorridos/paraderos; ADM-02 conductores/vehículos; ADM-04 monitoreo; NTF-01 avisos al pasajero; NTF-02 avisos al conductor; NTF-03 avisos al administrador. Las tres NTF quedan juntas por compartir infraestructura de eventos, deduplicación, persistencia y lectura.

**Nueve RF anteriores:** RED-01, RED-02 paraderos, RED-03 vehículos, VIA-01/02/03, VEH-01/02 y ADM-03: conservar y pasar pruebas de regresión. Cantidad de RF final: 23, salvo modificaciones nuevas expresamente aprobadas.

**RNF:** verificación compartida. Gianny lidera RNF-02,03,04,07,09,10,14,15; Martín RNF-01,05,06,08,11,12,13,16. "Lidera" significa reunir evidencia, no monopolizar la implementación.

## 2. Estructura confirmada del ZIP

- Backend CommonJS, Express 5, Node.js **>=22.13** y `node:sqlite` (`backend/src/lib/db.js`). `backend/src/app.js` monta primero la API de Gianny, luego `createMartinRouter({ db:createNodeSqliteAdapter(db), auth:... })` bajo `/api/v1`.
- `backend/database/schema.sql` tiene **18 tablas**; `users` ya tiene `email`, `password_hash`, `role`, `enabled`, `verified_at`; `user_sessions`, `guest_sessions`; `lines`, `stops`, `routes`, `route_stops`, `favorite_stops`; `vehicles`, `shifts`, `shift_trips`, `trips`, `trip_stops`, `trip_locations`, `trip_links`, `stop_requests`, `driver_alert_events`, `driver_alert_deliveries`.
- `backend/src/services/auth.js` emite tokens opacos almacenados mediante hash SHA-256, contraseñas con `scrypt`, middleware de roles y revocación. `backend/src/app.js` ya tiene `/auth/login`, `/auth/guest`, `/auth/logout`, `/auth/me`, catálogo y solicitudes.
- Código de Martín bajo `backend/src/modules/{martin.routes.js,admin,driver,vehicles,martin-common}`; `createMartinRouter` permite montar nuevos routers sin editar `app.js`.
- Frontend Expo SDK 58 y Expo Router: `frontendmobile/src/contexts/AuthContext.tsx`, `src/lib/api.ts`, `src/app/_layout.tsx`, `src/app/index.tsx` y las pantallas originales de pasajero; pantallas de Martín en `src/features/{admin,driver,vehicles}`.
- `backend/test/martin/contract-and-seed.test.js` exige SHA fijo del **esquema de pruebas v1.1**. No modificar las copias contractuales para forzar que pase el test: crear nuevas tablas/migraciones de manera separada.

## 3. Propiedad de archivos: no editar la zona de la otra persona

**Solo Gianny:**
- `backend/src/app.js`, `backend/src/services/auth.js`, `backend/src/services/account*`, nuevo `backend/src/modules/accounts/**` (si lo requiere), `backend/src/lib/db.js`.
- Migración idempotente de cuentas, p. ej. `backend/src/services/accounts.upgrade.js`, invocada al construir la app y probada también sobre DB ya poblada; cambios de autenticación, historial, favoritos y preferencias.
- `frontendmobile/src/contexts/AuthContext.tsx`, `src/lib/api.ts`, `src/lib/types.ts`, `src/app/_layout.tsx`, `src/app/index.tsx`, `src/app/sign-in.tsx`, `src/app/{register,profile,preferences,history,forgot-password,...}` y todas las vistas existentes de **pasajero** (exploración, `trip`, mapa principal).

**Solo Martín:**
- `backend/src/modules/martin.routes.js`, `backend/src/modules/{admin,driver,vehicles,notifications,martin-common}/**`; su migración idempotente `backend/src/modules/martin-common/operations.upgrade.js` (se aplica en `createMartinRouter` antes de usar sus routers).
- `frontendmobile/src/features/{admin,driver,vehicles,notifications}/**`; nuevas rutas `frontendmobile/src/app/{admin,driver,vehicles,notifications}/**` (no editar rutas de pasajero ya existentes). Componentes comunes específicos de Martín en `src/features/martin-common/`.

**Integración controlada:** Martín no modifica `app.js`, `auth.js`, `AuthContext.tsx`, `_layout.tsx`, `index.tsx`, `schema.sql` ni las pantallas pasajero. Gianny no modifica `martin.routes.js`, `driver.service.js`, ni los servicios administrativos. El enrutamiento automático por archivos de Expo Router reconocerá las pantallas nuevas de Martín. Gianny añadirá enlaces a ellas desde `index.tsx` y títulos desde `_layout.tsx` en la integración, usando las rutas fijas del punto 5. Se verificará en Expo Go.

## 4. Convenciones no negociables

- Todo servicio bajo `/api/v1`; JSON `camelCase` y SQLite `snake_case`; fecha/hora almacenada en ISO UTC.
- Éxito HTTP `{ "data": ... }` y error `{ "error": { "code": "...", "message": "...", "details": {} } }`. No revelar contraseñas, secretos TOTP, tokens, emails ajenos ni detalles internos.
- Roles exactos `passenger`, `driver`, `admin`, `guest`; el registro público crea **solo** `passenger`.
- Tokens de sesión actuales se mantienen; no reemplazar por JWT ni crear una segunda tabla de sesiones. El login sin 2FA conserva `{data:{token,expiresAt,user:{id,role,fullName}}}`.
- Las comprobaciones de permisos y reglas de negocio se hacen **en backend**; las pantallas solo mejoran el UX. Rechazar roles incorrectos 403 y sesiones inválidas 401. No permitir que pasajeros editen vehículos ni que conductores cambien asignaciones administrativas.
- No reemplazar SQLite; no borrar datos existentes. DDL nuevo idempotente (`CREATE TABLE IF NOT EXISTS`) y `ALTER TABLE` condicionado a columnas no presentes. Las migraciones tienen que funcionar tanto en base vacía como ya poblada. No modificar `backend/database/schema.sql` ni la copia de contrato fijada por SHA del test, excepto por acuerdo posterior tras integración.
- Cambios transaccionales cuando actualicen varias tablas. Dedupe de avisos y auditoría de cambios. Mantener pruebas de los nueve RF existentes.
- Variables en inglés, comentarios en español. No comprometer `.env` real, contraseñas ni claves de servicios. Añadir `.env.example` sin secretos si hace falta.
- La app final es Android. No eliminar 2FA o verificación de correo: siguen en ACC-01/02. Cualquier condición no ejecutable se documenta como **parcial**, nunca como completa.

## 5. Endpoints nuevos reservados: no inventar nombres incompatibles

### Gianny — identidad, cuenta, perfil

- `POST /api/v1/auth/register`: `{fullName,email,password,passwordConfirmation,acceptPrivacy}` -> `{data:{userId,email,verificationRequired:true}}` (201; nunca token de admin/driver).
- `POST /api/v1/auth/verify-email`: `{token}` -> `{data:{verified:true}}`; guardar **hash** del token, expiración y un solo uso; medio de envío SMTP configurable o equivalente verificable. No describir un archivo local de prueba como correo entregado.
- `POST /api/v1/auth/login`: `{email,password}` -> sesión existente si no 2FA; si tiene 2FA activado -> `{data:{twoFactorRequired:true,challengeToken,expiresAt}}` **sin token de sesión definitivo**.
- `POST /api/v1/auth/2fa/verify`: `{challengeToken,code}` -> `{data:{token,expiresAt,user:{id,role,fullName}}}`. Challenge de corta vida y un uso; no permitir saltar el segundo factor con `/auth/me`.
- `POST /api/v1/auth/2fa/setup` protegido -> `{data:{otpauthUri,qr...}}` sin activar el segundo factor todavía; `POST /api/v1/auth/2fa/confirm` `{code}` para activarlo tras verificar un TOTP auténtico de seis dígitos; permitir desactivación autenticada con factor vigente.
- `POST /api/v1/auth/password/forgot`: `{email}` -> respuesta indistinguible exista o no cuenta (no enumeración); genera token de recuperación de uso único y duración corta, solo para correo verificado.
- `POST /api/v1/auth/password/reset`: `{token,newPassword,newPasswordConfirmation}` -> confirmación y revocación de sesiones pertinentes.
- `POST /api/v1/me/password`: `{currentPassword,newPassword,newPasswordConfirmation}` (pasajero registrado, protegida).
- `GET|PATCH /api/v1/me/profile`: datos propios de nombre/alias/avatar/correo y estado de verificación; email nuevo no sustituye el anterior hasta verificarse; alias único sin espacios y <=15 alfanuméricos; previsualización avatar en frontend; salida con cambios no guardados solicita confirmación.
- `GET|PUT /api/v1/me/preferences`: idioma dentro de opciones realmente soportadas; tema `light|dark|system`; preferencias notificaciones y privacidad con valores seguros por defecto, aplicar visualmente al instante.
- `GET /api/v1/me/history?lineId=&from=&to=&page=&pageSize=`: consulta exclusivamente `trip_links.user_id = req.actor.id`, incluye línea, recorrido, paradero, estado, motivo de cierre, fecha y detalle; nunca inferir "bajada confirmada" de una solicitud. Persistir historial tras desactivar líneas/paraderos.
- `GET|PUT|DELETE /api/v1/me/favorite-lines` y `/api/v1/me/favorite-lines/:lineId`: favoritos de **líneas**, necesarios para NTF-01; solo registrado. Mantener favoritos de **paraderos** que ya existen.
- `/auth/logout` y `/auth/me` mantienen sus rutas y comportamiento previos; añadir confirmación y limpieza de acceso privado en UI, incluso sin conexión.

### Martín — operaciones y avisos

- `POST|PATCH /api/v1/admin/lines[/:lineId]`, `POST|PATCH /api/v1/admin/routes[/:routeId]`, `POST|PATCH /api/v1/admin/stops[/:stopId]` (crear, editar y activar/desactivar; `POST|PUT /api/v1/admin/routes/:routeId/stops` reordena paraderos de manera atómica; entrada con datos de recorrido, días/horas, geometría cuando proceda).
- `POST|PATCH /api/v1/admin/drivers[/:driverId]`; `POST|PATCH /api/v1/admin/vehicles[/:vehicleId]` (mantener `GET /admin/drivers`, `GET /admin/vehicles`, `GET/POST/PATCH /admin/shifts` existentes). Proteger creación de conductor y contraseñas con `hashPassword` de `backend/src/services/auth.js` **sin editar ese archivo**.
- `GET /api/v1/admin/vehicles/:vehicleId/status-history`, `POST /api/v1/admin/vehicles/:vehicleId/status` (auditoría fecha, responsable y motivo).
- `POST /api/v1/driver/shifts/:shiftId/vehicle-condition` (entrada/salida y observaciones; no sobrescribir `actual_start_at/actual_end_at` originales); `POST /api/v1/driver/shifts/:shiftId/justification` (atraso / salida anticipada); `POST /api/v1/driver/shifts/:shiftId/incidents` y `GET /api/v1/admin/incidents`.
- `GET /api/v1/admin/operations` agrega viajes activos, GPS con `locationUpdatedAt`, `locationStale`, solicitudes pendientes, turno, conductor, vehículo, estado e incidencias. Solo admin; no marcar ausente por pérdida GPS y no mostrar terminados como circulando.
- Notificaciones **en la aplicación** (no prometer push con app cerrada): `GET /api/v1/me/notifications` (pasajero registrado o invitado), `GET /api/v1/driver/notifications`, `GET /api/v1/admin/notifications`. Las tres devuelven `{data:[{id,type,title,body,createdAt,readAt,targetType,targetId}]}` ordenadas recientes; `POST /api/v1/{me|driver|admin}/notifications/:id/read` marca leído sin alterar entidades de negocio. Consultas siempre filtradas por actor autenticado.
- Eventos NTF-01: siguiente paradero solicitado; viaje terminado antes del destino; incidencia en recorrido; suspensión de línea favorita. Invitados: **solo** avisos de su viaje. NTF-02: proximidad turno, cambios de asignación, incidencias, GPS o conexión, estado del vehículo. NTF-03: turno vencido+tolerancia, incidencias, vehículo fuera de servicio, GPS atrasado. Evitar duplicados por evento/destinatario persistente; leer no resuelve incidencia.
- El módulo de NTF **consulta** `favorite_lines` definido por Gianny; no debe editar `transport.js` ni el código de favoritos. Debe funcionar si esa tabla aún no existe en pruebas de rama aislada mediante un fixture de prueba compatible con DDL fijado abajo.

**Ruta nueva reservada para la vista de notificaciones de Martín:** `frontendmobile/src/app/notifications/index.tsx`. Esta pantalla atiende a `passenger`, `guest`, `driver`, `admin` con UI según rol. `Gianny` crea el enlace a `/notifications` en la home y declara el título en `_layout.tsx` durante la integración. Martín sí puede crear links dentro de sus pantallas de conductor y administrador.

## 6. Tablas de enlace convenidas

**Gianny crea** `favorite_lines` con la estructura exacta:
```sql
CREATE TABLE IF NOT EXISTS favorite_lines (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  line_id INTEGER NOT NULL REFERENCES lines(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (user_id, line_id)
);
```

**Martín crea** `notifications` con la estructura exacta, empleando un `event_key` único de destino específico (por ejemplo `line_suspended:4:user:17`):
```sql
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  recipient_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  recipient_guest_session_id INTEGER REFERENCES guest_sessions(id) ON DELETE CASCADE,
  event_key TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  target_type TEXT,
  target_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  read_at TEXT,
  CHECK ((recipient_user_id IS NOT NULL AND recipient_guest_session_id IS NULL) OR
         (recipient_user_id IS NULL AND recipient_guest_session_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_time ON notifications(recipient_user_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_guest_time ON notifications(recipient_guest_session_id,created_at DESC);
```

El resto de tablas nuevas (perfiles/OTP de Gianny, incidencias/auditorías/conductor de Martín) **pertenece a su respectivo módulo** y puede diseñarlas internamente sin comunicación, siempre que respete claves foráneas a las 18 tablas existentes y las dos tablas de enlace descritas.

## 7. Diseño visual acordado

La solicitud docente «centralizar mapa» significa **dar protagonismo al mapa, ocupando la mayor parte de la experiencia de uso**, como seguimiento de Uber Eats; no significa solo refactorizar componentes. Pasajero: mapa en la vista principal y durante el viaje, filtros y acciones en panel inferior. Conductor: mapa visible durante viaje y alertas no bloqueantes. Administrador: mapa principal en monitoreo, formularios CRUD pueden usar pantalla completa. Mantener navegación accesible y áreas seguras de Android. «Reducir información y centralizarla en admin»: mover los detalles operativos avanzados al rol administrador, sin ocultar datos obligatorios de pasajero/conductor.

**Responsables visuales:** Gianny edita home/pasajero; Martín conductor/admin. Martín no edita home ni el layout global; Gianny integra enlace `/notifications`.

## 8. Reglas para trabajo independiente sin consultas

1. Actualizar su rama desde el mismo commit `dev` antes de empezar; no trabajar directamente en `dev` ni sobrescribir una carpeta ajena.
2. Implementar exactamente sus **siete RF** con todas las condiciones de la ERS; no ampliar alcance arbitrariamente.
3. Si algo de la ERS no tiene correspondencia clara, aplicar una interpretación conservadora que **no elimine la condición** y documentar la decisión; nunca inventar aprobación del cliente.
4. Para su integración, añadir scripts/migraciones y tests propios sin editar los archivos congelados de la otra persona. Los nuevos endpoints de Martín se montan desde `martin.routes.js`; los de Gianny desde `app.js`.
5. Verificar registro/login/roles (Gianny) y avisos de pasajero/invitado (Martín) con fixtures propios; tras fusionar ejecutar flujo real extremo a extremo.
6. Las ramas deben conservar datos existentes y aprobar al menos el suite `npm.cmd test` del backend y `npx.cmd tsc --noEmit` del frontend (instalar dependencias si están ausentes). No afirmar pruebas ejecutadas si no se pudieron ejecutar.
7. Dejar README/datos DEMO y comandos de prueba. En la ERS final marcar aprobaciones del CEO; documentar corrección RNF, conservar sus criterios medibles, y evidenciar cada RF/RNF.
8. Integración: PR de cada uno hacia `dev`, ejecutar suite y prueba Expo Go; después PR `dev` -> `main` y registrar SHA final para evaluación.

## 9. Dependencias y límites importantes

- **El login actual no verifica `users.verified_at` ni 2FA.** Gianny debe implementarlos antes de declarar ACC-02 completo.
- **El logout actual no pide confirmación en la home y no impide por sí mismo regresar visualmente a una pantalla privada.** Gianny debe corregirlo.
- **Solo existe `favorite_stops`, no `favorite_lines`.** Gianny agrega esta entidad; Martín la usa para avisos de suspensión de líneas.
- **Los cambios de viaje/solicitud se realizan también en `backend/src/services/travel.js`**, que pertenece a Gianny. Martín crea avisos NTF-01 principalmente desde eventos que controla (`driver.service` al progresar/finalizar viaje; `admin` cuando se suspende línea). Si hace falta un punto adicional en el flujo de Gianny, debe evitar modificarlo: registrar avisos de forma idempotente al leer `/me/notifications` según estado actual de viaje y solicitudes.
- **No hay notificaciones push obligatorias en las tarjetas de NTF**, que hablan de avisos dentro de la aplicación. Implementar bandeja interna y polling es una decisión compatible y más realista para la entrega.
- **La ERS exige 2FA y verificación de correo**; ni Google/Apple ni soporte iOS forman parte del alcance aprobado. La distribución equitativa en cantidad no implica equilibrio exacto de esfuerzo.
