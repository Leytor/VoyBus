# Entrega 3 — integración para pruebas

## Base y cambios

Base: contenido fuente de `VoyBus(1).zip`, entregado por Gianny como `dev` tras el PR #3; se incorporaron los cambios de `VoyBus_Gianny_Entrega3_v1.zip` respecto a `VoyBus-dev (1).zip`. No hubo colisiones de contenido en los archivos cambiados por Gianny antes de los ajustes explícitos de integración. Se conservaron las rutas y pruebas de Martín.

- Campana `NotificationBell inbox="me"` en el encabezado del pasajero/invitado con sesión; ruta común `/notifications` protegida por sesión.
- Preferencias ACC-06 aplicadas en el punto de creación de avisos del pasajero: `trip` para `stop_next` y `trip_finished_early`, `incidents` para `incident`, `favorites` para `line_suspended`. Las alertas operativas de otros roles e invitados no se suprimen. Los avisos ya guardados no se borran. Al reactivar una categoría, la reconciliación puede mostrar un evento aún vigente.
- Inicio del administrador centrado directamente en el mapa de monitoreo, con campana y acceso a perfil (donde se cierra sesión). Rutas administrativas protegidas por rol. El conductor conserva su acceso a turnos y viaje.
- El esquema de las 18 tablas originales no se modifica; se mantienen las migraciones aditivas de ambos bloques. Los archivos de datos del ZIP de origen no se incluyen; la carpeta de pruebas crea una base nueva mediante seed.

## Arranque en Windows

Extraer el ZIP completo en una carpeta aparte, sin sobreescribir el repositorio. Node.js >=22.13. Las dependencias declaradas y sus locks son iguales a las de `dev`; se pueden copiar las carpetas `node_modules` correspondientes desde la instalación de Windows de `dev` o instalar con `npm.cmd ci`.

Terminal 1, backend:

```powershell
cd backend
npm.cmd ci
npm.cmd run db:seed
npm.cmd run db:seed:martin
npm.cmd start
```

Si se copiaron las dependencias, omitir `npm.cmd ci`. Si el puerto 3000 está ocupado, detener el servidor anterior antes de iniciar. Comprobar `http://localhost:3000/health`.

Terminal 2, frontend:

```powershell
cd frontendmobile
npm.cmd ci
ipconfig
```

Crear `frontendmobile/.env` con `EXPO_PUBLIC_API_URL=http://TU_IPV4:3000`. Luego `npx.cmd expo start --clear --lan`. Escanear desde Expo Go en Android conectado a la misma red. Si se copiaron las dependencias, omitir la instalación. Usar la versión de Expo Go compatible con el SDK del repositorio.

Cuentas ficticias (password de seed `VoyBus2026!`): `pasajero@voybus.local`, `admin@voybus.local`, `conductor1.demo@voybus.local`. No reutilizar contraseñas reales.

## Primera comprobación

1. Inicio: mapa y paraderos, botones de consulta, sin mensajes de error.
2. Pasajero: iniciar sesión, comprobar campana y apertura de Avisos, perfil y cierre de sesión; comprobar que Atrás no vuelva a perfil privado.
3. Admin: login muestra monitoreo con mapa y menú Turnos, Red, Flota, Incidencias. Perfil y campana en el encabezado.
4. Conductor: acceso a Mis turnos; comprobar un turno vigente creado por el seed.

Después ejecutar las pruebas individuales de `ENTREGA3_GIANNY.md` y `martin/ENTREGA3.md`, y registrar resultados contra las tarjetas ERS. La guía de Gianny documenta el modo de correo local y los comandos para leer tokens; sus resultados anteriores son históricos, no el resultado de integración.

## Evidencia ejecutada en el entorno de integración

- Node.js 22.16.0, dependencias del ZIP recibido, `npm test`: 88 pruebas aprobadas, 0 fallos, 0 omitidas. Incluye las 78 pruebas reportadas por Martín, 9 pruebas de cuentas y 1 nueva prueba cruzada de favoritos, suspensión de línea, preferencias, deduplicación y autorización de avisos.
- `node node_modules/typescript/bin/tsc --noEmit` en frontend: sin errores.
- En una base temporal vacía se ejecutaron `db:seed` y `db:seed:martin`: 12 vehículos, 5 conductores demo, 4 turnos nuevos. Se inició `src/server.js`, `/health` respondió OK y las tres cuentas consultaron su endpoint (`/me/notifications`, `/admin/operations`, `/driver/shifts`) con HTTP 200.
- El test de Martín comprueba integración con invitado, creación de conductor, turnos, solicitud, alertas, cierre de viaje y controles de rol usando la aplicación real.
- No se compiló un APK ni se ejecutó Expo Go en Android. Tampoco se comprobó entrega SMTP por Internet; el modo por defecto utiliza bandeja local de prueba. La galería de perfil, cobertura completa de tema/idioma, GPS físico y evidencias RNF deben verificarse según la ERS vigente. Las etiquetas RNF de documentos anteriores deben cotejarse con las tarjetas reales y no usarse como certificación de cumplimiento.

## GitHub

El parche contiene solo archivos nuevos/modificados respecto al `dev` recibido, sin eliminaciones. Probar primero el paquete completo. Cuando se verifique, actualizar la rama GiannyParedes desde `dev`, copiar el parche sobre su clon, revisar diff, hacer commit y PR a dev. No copiar encima de cambios posteriores sin revisarlos. No publicar `main` hasta comprobar integración. Si se desea conservar datos anteriores, respaldar `backend/data` con el servidor detenido y conservar su clave TOTP; no es necesario para las pruebas con datos ficticios.
