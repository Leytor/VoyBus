# Entrega 3 — módulos de Martín

Rama `MartinSolari`, creada desde `dev` (`f1bf2af`). Sigue el acuerdo técnico de la Entrega 3 y el contrato v1.1.

| RF | Nombre | Backend | App |
|---|---|---|---|
| VEH-03 | Estado del vehículo y cumplimiento del turno | `driver/shiftCompliance.service.js`, `driver/driver.service.js` | `driver/DriverShiftsScreen.js`, `driver/complianceModals.js`, `driver/DriverTripScreen.js` |
| ADM-01 | Líneas, recorridos y paraderos | `admin/network.service.js` | `admin/NetworkScreen.js`, `LineFormScreen.js`, `RouteFormScreen.js`, `StopFormScreen.js` |
| ADM-02 | Conductores y vehículos | `admin/fleet.service.js` | `admin/FleetScreen.js`, `DriverFormScreen.js`, `VehicleFormScreen.js`, `IncidentsScreen.js` |
| ADM-04 | Monitoreo de la operación | `admin/operations.service.js` | `admin/AdminMonitorScreen.js` (inicio del administrador, centrado en el mapa) |
| NTF-01/02/03 | Avisos a pasajero, conductor y administrador | `notifications/` | `notifications/`, `martin-common/NotificationBell.js`, `app/notifications/index.tsx` |

**No se modificó ningún archivo prohibido:** `app.js`, `auth.js`, `transport.js`, `travel.js`, `db.js`, `schema.sql`, `index.tsx`, `_layout.tsx`, `AuthContext.tsx`, `lib/api.ts`, las pantallas del pasajero y la copia del contrato del test con su hash.
- `hashPassword` se usa importándolo de `services/auth.js`, sin editar ese archivo.
- Los títulos de las rutas nuevas se fijan desde cada pantalla con `<Stack.Screen options>`.

## 1. Base de datos: migración idempotente

`backend/src/modules/martin-common/operations.upgrade.js` se ejecuta al montar `createMartinRouter` y en el seed.
- Usa solo `CREATE TABLE/INDEX IF NOT EXISTS` e `INSERT OR IGNORE`.
- No hace `DROP`, no borra datos y no altera las 18 tablas del contrato.

| Tabla | Uso |
|---|---|
| `notifications` | Bandeja de avisos. `event_key UNIQUE` evita duplicados (`<evento>:user:<id>` o `:guest:<id>`). Tiene índices por destinatario. |
| `driver_profiles` | Código único y teléfono del conductor. Los conductores existentes reciben `CON-0001`, etc. |
| `vehicle_status_history` | Auditoría de estados del bus: anterior → nuevo, motivo, autor, origen (`admin`, `driver_handover`, `driver_incident`) y turno. |
| `shift_vehicle_conditions` | Estado en que se recibe (`start`) y entrega (`end`) el bus. Una fila por fase y turno; la observación es obligatoria si no está operativo. |
| `shift_justifications` | Motivo de atraso (`late_start`) o de término anticipado (`early_finish`). **No cambia las horas reales.** |
| `incidents` | Incidencias del vehículo o del recorrido y su resolución. |
| `trip_route_snapshots` | Trazado del recorrido al iniciar el viaje: editar un recorrido no altera los viajes en curso. |
| `admin_audit_log` | Quién cambió qué en líneas, recorridos, paraderos, conductores, vehículos, turnos e incidencias. |

La prueba `e3-integration.test.js` comprueba lo siguiente:
- la migración puede correr tres veces sobre una base ya poblada;
- el DDL de las 18 tablas queda idéntico;
- no se pierden datos.

## 2. Endpoints nuevos (`/api/v1`)

Respuestas `{ data }` (los avisos traen además `meta.unreadCount`) y errores `{ error: { code, message, details } }`. Sin sesión → 401; con otro rol → 403.

| Método y ruta | RF | Notas |
|---|---|---|
| `POST /driver/shifts/:id/start` · `/finish` | VEH-03 | Cuerpo opcional `{ condition, notes }`, guardado en la misma transacción. La app siempre lo envía. |
| `POST /driver/shifts/:id/vehicle-condition` | VEH-03 | `{ phase, condition, notes }`. 409 si ya se registró esa fase. |
| `POST /driver/shifts/:id/justification` | VEH-03 | `{ kind: late_start\|early_finish, reason }`. 409 `NOTHING_TO_JUSTIFY` si no hubo atraso o término anticipado. |
| `POST /driver/shifts/:id/incidents` | VEH-03 | `{ category: vehicle\|route, description, shiftTripId?, vehicleStatus? }`. Solo con turno activo. |
| `GET/POST/PATCH /admin/lines[/:id]` | ADM-01 | Suspender una línea avisa a quienes la tienen en favoritos (NTF-01). |
| `GET/POST/PATCH /admin/stops[/:id]` | ADM-01 | Valida la zona de servicio. 409 `STOP_IN_USE` al desactivar un paradero usado por un recorrido habilitado. |
| `GET/POST/PATCH /admin/routes[/:id]`, `PUT /admin/routes/:id/stops` | ADM-01 | De 2 a 80 paraderos en orden. Sin geometría, el trazado se arma con los paraderos. |
| `GET/POST/PATCH /admin/drivers[/:id]` | ADM-02 | Contraseña con `hashPassword` y cuenta con `role='driver'`. 409 al deshabilitar a un conductor con un turno activo. |
| `GET/POST/PATCH /admin/vehicles[/:id]` | ADM-02 | El `PATCH` no cambia el estado; para eso está `/status`. 409 al deshabilitar un bus en viaje. |
| `POST /admin/vehicles/:id/status`, `GET .../status-history` | ADM-02 | El motivo es obligatorio. El cambio queda auditado y avisa al conductor. |
| `GET /admin/incidents[/:id]`, `POST /admin/incidents/:id/resolve` | ADM-02 | Resolver una incidencia es un extra: pide notas de resolución y queda auditado. |
| `GET /admin/operations?lineId=` | ADM-04 | Resumen e indicadores, y por cada bus: conductor, turno, puntualidad, línea, recorrido, ubicación (atrasada o no), solicitudes e incidencias. |
| `GET /admin/shifts/:id`, `GET /admin/audit-log?entityType=&entityId=` | ADM-03/02 | Extras de consulta. |
| `GET /me\|driver\|admin/notifications?unreadOnly=&limit=` | NTF | Bandeja por rol; `me` sirve a pasajeros e invitados. |
| `POST /me\|driver\|admin/notifications/:id/read` | NTF | Marca un aviso como leído. Devuelve 404 si el aviso es de otra persona. |

## 3. Avisos (NTF): cuándo se generan

El motor es único (`notifications.service.js`) y los avisos se guardan **dentro de la aplicación**: no hay push ni procesos en segundo plano. Se generan de dos maneras:
1. **Durante la operación**, en la misma transacción: avance GPS, fin de viaje, incidencia, cambio de turno, cambio de estado del bus o suspensión de una línea.
2. **Por reconciliación idempotente** al consultar la bandeja o el monitoreo. Así se detecta lo que depende del tiempo (turno próximo, turno no iniciado, GPS atrasado) o lo que hace el flujo de Gianny (una solicitud que pasa a `next`).

| Destinatario | Tipo | Disparador | Deduplicación |
|---|---|---|---|
| Pasajero/invitado vinculado | `stop_next` | Su paradero solicitado es el siguiente | Una vez por solicitud |
| Pasajero/invitado vinculado | `trip_finished_early` | El conductor finaliza el viaje antes de su paradero | Una vez por solicitud |
| Pasajero/invitado vinculado | `incident` | Incidencia en su viaje o su recorrido | Una vez por incidencia |
| Pasajero con la línea en favoritos | `line_suspended` | El administrador suspende la línea (los invitados no tienen favoritos) | Una vez por cada suspensión |
| Conductor | `shift_assigned` / `shift_changed` | Turno nuevo, cambio o cancelación. El texto indica **qué cambió** | Una vez por cambio auditado |
| Conductor | `shift_upcoming` | Faltan 60 min o menos para el inicio | Una vez por turno |
| Conductor | `vehicle_status` | Cambia el estado de su bus | Una vez por cambio |
| Conductor | `gps_lost` | Más de 30 s sin GPS durante el viaje | Una vez por episodio (por última lectura) |
| Conductor del mismo recorrido | `incident` | Otro conductor informa una incidencia del recorrido | Una vez por incidencia |
| Administrador | `incident_new` | Incidencia nueva | Una vez por incidencia |
| Administrador | `vehicle_out_of_service` | Un conductor deja el bus fuera de servicio | Una vez por cambio |
| Administrador | `shift_not_started` | Turno sin iniciar después de la tolerancia | Una vez por turno |
| Administrador | `gps_stale` | GPS atrasado. El texto aclara que **no implica incumplimiento del conductor** | Una vez por episodio |

Leer un aviso **no cambia** turnos, viajes ni solicitudes (está probado).

## 4. App móvil

**Mapa protagonista**, como pide la observación docente:
- `martin-common/MapSheet.js` deja el mapa a pantalla completa y pone un panel inferior plegable que respeta el área segura de Android.
- `martin-common/MapCanvas.js` es el mapa reutilizable, con una variante `.web.js` solo para pruebas.

**Conductor:**
- *Mis turnos* (`/driver`):
  - el turno se inicia y finaliza con el modal del estado del bus;
  - hay botones para informar una incidencia y para justificar un atraso o un término anticipado (solo cuando corresponde);
  - se ve el resumen de recepción y entrega;
  - la campana muestra los avisos sin leer.
- *Viaje en curso* (`/driver/trip/:id`):
  - el mapa ocupa toda la pantalla;
  - las alertas de parada y del GPS flotan sobre el mapa sin bloquearlo;
  - el panel muestra el próximo paradero y las solicitudes;
  - la incidencia se informa sin salir del viaje.

**Administrador:** su inicio pasa a ser el **monitoreo** (`/admin`).
- El mapa muestra los buses con el color de su línea; los que tienen el GPS atrasado aparecen atenuados.
- Al seleccionar un bus se ven sus paraderos solicitados.
- Hay filtros por línea sobre el mapa.
- Los indicadores y el menú (Turnos, Red, Flota, Incidencias) están en el panel inferior.

Los formularios CRUD usan la pantalla completa:
- `/admin/network`, `/admin/line`, `/admin/route`: el orden de los paraderos se arma con ↑ ↓ ✕ o tocando el mapa.
- `/admin/stop`: se ubica tocando el mapa.
- `/admin/fleet`, `/admin/driver`, `/admin/vehicle` (con estado e historial), `/admin/incidents`, `/admin/shifts`.

**Avisos** (`/notifications`): una sola ruta para todos los roles.
- Se consulta cada 10 s solo con la pantalla visible.
- Al abrir un aviso se marca como leído y la app lleva a la pantalla relacionada. En el caso del pasajero, navega a las pantallas de Gianny sin modificarlas.
- **Gianny agrega el enlace a `/notifications` en el inicio del pasajero.**

## 5. Cómo probar

```powershell
cd backend; npm.cmd install; npm.cmd test
```

```powershell
cd frontendmobile; npm.cmd install; npx.cmd tsc --noEmit
```

**Demo:**

```powershell
cd backend; npm.cmd run db:seed; npm.cmd run db:seed:martin; npm.cmd start
```

```powershell
cd frontendmobile; npx.cmd expo start --android
```

Cuentas de demostración:
- Las del seed de Gianny: `admin@voybus.local` y `pasajero@voybus.local`.
- Las del seed de Martín: `conductor1.demo@voybus.local` … `conductor5.demo@voybus.local` (códigos `COND-001` a `COND-005`). La contraseña de demo (solo para datos ficticios) figura en `docs/INTEGRACION_GITHUB_DESKTOP.md`.

## 6. Para probar juntos después del merge con Gianny

1. Agregar en el inicio del pasajero el acceso a `/notifications` (por ejemplo, la campana `NotificationBell inbox="me"` de `features/notifications`).
2. Si ACC-06 agrega preferencias de avisos, el motor debe consultarlas antes de `insert` (punto único: `notifications.service.js → insert`).
3. ACC-07 (historial) puede leer `trips`, `trip_links` y `stop_requests`. Los avisos `trip_finished_early` ya enlazan al viaje.
4. Si ACC-03/04 revocan sesiones, la bandeja responde 401 y la app vuelve a `/sign-in` (`RequireRole`).
5. Repetir `npm.cmd test` con las dos ramas fusionadas. `e3-integration.test.js` usa el `app.js` y el `auth.js` reales.

## 7. Evidencia de RNF a mi cargo (01, 05, 06, 08, 11, 12, 13, 16)

El texto oficial de cada RNF está en la ERS, que no está en el repositorio. Antes de la entrega final hay que cotejar cada fila con su redacción y su métrica de la ERS adaptada por el CEO. La tabla resume la evidencia que aporta el código.

| RNF | Evidencia en esta rama |
|---|---|
| RNF-01 | El monitoreo y la ubicación se actualizan cada 5 s. El GPS se considera atrasado a los 30 s y se marca sin perder la última posición (`adm04-operations`, `veh01-trips`). La red editada queda visible de inmediato en las consultas públicas (`adm01-network`, `e3-integration`). |
| RNF-05 | El estado se conserva en SQLite con transacciones. La migración es idempotente y no destructiva, y el seed también es idempotente (`e3-integration`, `contract-and-seed`). La pérdida de GPS no cierra el viaje (`adm04`, `veh01`). |
| RNF-06 | Los roles se validan en cada endpoint: 401 sin sesión y 403 con otro rol (todas las suites E3). Las contraseñas de conductor se guardan con `scrypt` vía `hashPassword` y el cambio de contraseña se audita como `***`. Un aviso ajeno devuelve 404. |
| RNF-08 | Hay auditoría de estados del bus (`vehicle_status_history`) y de cambios administrativos (`admin_audit_log`) con autor, fecha y motivo (`adm02-fleet`, `adm01-network`). |
| RNF-11 | Los errores siguen un formato uniforme y los mensajes de validación por campo se muestran en los formularios (`useSubmit`). No se exponen detalles internos: un error no controlado devuelve 500 con un mensaje genérico. |
| RNF-12 | Los objetivos táctiles miden 40–48 px o más y tienen etiquetas de accesibilidad en botones, chips, campana y avisos. Las alertas usan `accessibilityRole="alert"`, la app respeta el área segura de Android y usa la paleta aprobada. |
| RNF-13 | El código está organizado en módulos: servicio, router y pruebas por RF, con un motor de avisos común. Hay 78 pruebas automáticas y `tsc` pasa sin errores. La documentación está en `docs/martin/`. |
| RNF-16 | No hay procesos en segundo plano: la consulta periódica solo corre con la pantalla visible y la app en primer plano (`usePolling`). El GPS se envía solo durante el viaje y la pantalla se mantiene encendida solo en el viaje del conductor. |

## 8. Decisiones (ver también `PROPUESTAS_CAMBIO.md`, P10–P16)

- El estado de recepción y entrega es opcional en la API por compatibilidad con la Entrega 2, pero la app siempre lo pide.
- El conductor solo puede **empeorar** el estado del bus. Mejorarlo corresponde al administrador.
- Los conductores creados por el administrador quedan con `verified_at`, porque no pasan por el registro público.
- Un paradero no se puede desactivar mientras esté en un recorrido habilitado.
- Los viajes en curso conservan el trazado con que partieron (`trip_route_snapshots`).
