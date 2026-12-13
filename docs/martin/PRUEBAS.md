# Pruebas de los módulos de Martín

```bash
cd backend && npm install && npm test
```

**Requisito:** Node.js 22.13 o superior, por `node:sqlite`. Cada prueba crea una base SQLite **en memoria** con:
- la copia idéntica de `schema.sql` v1.1 (se verifica su hash);
- un catálogo de prueba;
- el seed de Martín;
- un reloj controlable, para probar el GPS atrasado y la tolerancia.

La autenticación de `backend/test/martin/support/` es un doble de prueba; la app usa la de Gianny.

**Resultado (15-11-2026, Node 24.15, Express 5):** 35 pruebas, 35 aprobadas, 0 fallidas.

| Archivo | Requerimiento | Casos |
|---|---|---|
| `backend/test/martin/vehicles.test.js` | Visualización de vehículos | ≥ 10 vehículos en el seed; acceso público; solo viajes activos con posición; filtro por línea; finalizados ocultos; actualización de la posición; atraso > 30 s conservando la última posición; `lineId` inválido (400) |
| `backend/test/martin/veh01-trips.test.js` | VEH-01 | Asignación visible; 401/403; viaje sin turno iniciado; hora real e instantánea de paraderos; dos viajes simultáneos; conductor ajeno; vehículo fuera de servicio; validación GPS (formato, precisión, antigüedad, JSON mal formado); avance monótono sin lectura aislada; salto imposible; lectura desordenada; reintento idempotente; pérdida de GPS sin cerrar el viaje; fin de viaje (cierra solicitudes y vínculos, no el turno); no cerrar el turno con un viaje activo |
| `backend/test/martin/veh02-alerts.test.js` | VEH-02 | Agrupación con contador y orden del recorrido; un solo evento sonoro por paradero; contador sin nueva alerta; reconexión sin repetir; paradero superado retirado y `stop_passed`; transición `sent → next`; permisos; viaje finalizado |
| `backend/test/martin/adm03-shifts.test.js` | ADM-03 | 401/403; disponibilidad de conductores y vehículos; crear y verlo como conductor; solapamiento por conductor y por vehículo; turnos contiguos válidos; conductor deshabilitado; vehículo en mantenimiento o fuera de servicio; operativo con observaciones permitido; horario de viajes (fuera del turno, orden duplicado, superposición, formato); edición de tolerancia y horarios; conflicto al editar; cancelación; turno en curso no editable; tolerancia → atraso |
| `backend/test/martin/contract-and-seed.test.js` | Contrato y seed | Hash de `schema.sql`; seed idempotente que no borra el catálogo; error claro sin catálogo; avance sin geometría y fuera de ruta |

## Entrega 3

**Resultado (13-12-2026, Node 24.15, rama `MartinSolari` sobre `dev` f1bf2af):**
- `npm.cmd test`: **78 pruebas, 78 aprobadas, 0 fallidas**. Son las 46 anteriores (35 de Martín y 11 de Gianny) más 32 nuevas.
- `npx.cmd tsc --noEmit` en `frontendmobile`: sin errores.
- `npx.cmd expo export --platform android`: el bundle de Android compila con todas las rutas.

| Archivo | RF | Casos |
|---|---|---|
| `veh03-compliance.test.js` | VEH-03 | Inicio con estado de recepción: la observación es obligatoria si no está operativo; un bus fuera de servicio bloquea el viaje y avisa al administrador; no se registra dos veces la misma fase; justificación de atraso sin alterar las horas reales; `NOTHING_TO_JUSTIFY`; incidencia de vehículo o recorrido con turno activo; viaje de otro turno (422); permisos |
| `adm02-fleet.test.js` | ADM-02 | Alta de conductor con hash e inicio de sesión; código y correo duplicados; no se deshabilita a un conductor con turno activo; vehículo (patente normalizada, duplicados, capacidad); un `PATCH` no cambia el estado; cambio de estado con motivo e historial; efecto en ADM-03/VEH-01; incidencias y resolución; 401/403 |
| `adm01-network.test.js` | ADM-01 | Línea (código y color, duplicado); suspender avisa a favoritos; paradero dentro de la zona de servicio; no se desactiva un paradero en uso; recorrido con paraderos en orden y geometría derivada; reordenamiento; el viaje en curso conserva su trazado; visible de inmediato en la consulta pública de Gianny |
| `adm04-operations.test.js` | ADM-04 | Solo el administrador; bus con conductor, turno, línea, recorrido, ubicación, solicitudes, estado e incidencias; filtro por línea; GPS atrasado con la última hora sin cerrar el turno ni el viaje; viaje sin lecturas visible sin posición; los viajes finalizados desaparecen |
| `ntf-notifications.test.js` | NTF-01/02/03 | Permisos por bandeja; `stop_next` y `trip_finished_early` del invitado sin duplicados; `next` creado por el flujo del pasajero; incidencia; los invitados no reciben avisos de favoritos; un aviso ajeno devuelve 404; leer es idempotente; el cambio de turno indica qué cambió; cancelación; turno próximo; pérdida de GPS una vez por episodio; incidencia avisada a otros conductores del recorrido; turnos no iniciados tras la tolerancia y GPS atrasado sin duplicados; leer no cambia ningún estado |
| `e3-integration.test.js` | Migración e integración | La migración corre tres veces sobre una base poblada, sin cambiar el DDL de las 18 tablas; `app.js` y `auth.js` reales con administrador, conductor e invitado; ADM-02, VEH-03, NTF-01, ADM-04, ADM-01 y el fin de viaje con la limpieza del vínculo de Gianny; formato de error y 403 |

**Pendiente (no ejecutado):** no hay emulador ni teléfono en este entorno, por lo que las pantallas nuevas no se probaron en Android. Falta revisar en un dispositivo:
- mapa a pantalla completa con el panel plegable;
- modales de recepción y entrega;
- ordenamiento de paraderos tocando el mapa;
- campana de avisos;
- áreas seguras.

## Verificación manual previa a la integración

Se hizo con un entorno temporal de Martín, que no está en el repo: la versión web de la app, un servidor de prueba y el GPS simulado.

**Verificado:**
- **ADM-03:** se rechaza un turno superpuesto; se crea uno válido y el conductor lo ve.
- **VEH-01:** el turno pasa a "en curso" con el atraso calculado; el viaje no inicia sin permiso de ubicación.
- **VEH-02:** contador por paradero; aviso solo para el paradero nuevo y sin repetir.
- **Vehículos:** se ven sin sesión, con filtro por línea, detalle completo, actualización automática y "ubicación atrasada" cuando corresponde.

**Pendiente de probar en un teléfono real:** el GPS del dispositivo, el mapa (`react-native-maps`) y el sonido de la alerta.
