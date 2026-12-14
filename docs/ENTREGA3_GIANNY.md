# VoyBus Entrega 3 — bloque Gianny, primera versión para pruebas

Base: `VoyBus-dev (1).zip`. Alcance: ACC-01 a ACC-07, mapas del pasajero, favoritos de líneas. No contiene la implementación final de Martín. Se mantiene `schema.sql` y se aplica migración aditiva `backend/src/modules/accounts/upgrade.js` en cada inicio. No se borran datos.

## Arranque en Windows

Desde la raíz del proyecto, abrir dos terminales PowerShell. Requiere Node.js >=22.13. No ejecutar `db:init` para borrar datos; hacer copia de `backend/data` (incluida clave TOTP) con el servidor detenido si se reutiliza una BD.

Terminal backend:

```powershell
cd backend
npm.cmd ci
npm.cmd run db:seed
npm.cmd start
```

El seed crea únicamente registros demo faltantes; no cambia contraseñas existentes. Si ya tienes dependencias y datos, basta `npm.cmd start`.

Terminal frontend:

```powershell
cd frontendmobile
npm.cmd ci
ipconfig
```

Crear `frontendmobile/.env` con `EXPO_PUBLIC_API_URL=http://TU_IPV4:3000` y ejecutar `npx.cmd expo start --clear`. Teléfono y PC en la misma red. Cuenta existente: `pasajero@voybus.local`, `VoyBus2026!` (si no se ha modificado).

## Plan de prueba secuencial en Android

1. **ACC-03**: ingresar como pasajero, Perfil > Cerrar sesión, cancelar; después confirmar. Comprobar que Atrás no vuelve a perfil/historial. Repetir sin conexión, comprobar cierre local y reconectar. El servidor revoca cuando hay conectividad; el token se elimina del dispositivo inmediatamente.
2. **ACC-01/02**: crear una cuenta ficticia nueva (ej. `prueba3@voybus.local`, contraseña `Prueba123!`), rechazar privacidad sin aceptar, contraseña inválida y duplicado. Antes de verificar, login debe mostrar instrucciones. En una tercera terminal en `backend`: `node scripts/read-demo-mail.js prueba3@voybus.local`. Abrir el enlace en el navegador del PC o copiar token en Verificar correo. Después login debe funcionar. Probar credenciales inválidas, espera tras 5 fallos, invitado.
3. **2FA**: Perfil > Verificación en dos pasos. Registrar QR desde otro dispositivo o clave manual en una app autenticadora (TOTP SHA1, 6 dígitos, 30 s). Confirmar código. Cerrar sesión y esperar siguiente código (no se permite reutilizar el código de activación). Ingresar contraseña y verificar que no accede sin segundo factor. Probar código inválido, luego válido. No incluir el secreto en capturas de entrega.
4. **ACC-04**: Perfil > Cambiar contraseña; probar actual incorrecta y confirmación distinta, luego nueva válida. Se cierran sesiones; verificar acceso con contraseña nueva. En Recuperar contraseña solicitar enlace, leer bandeja local, abrir enlace del PC o pegar token en la app; comprobar segundo uso rechazado.
5. **ACC-05**: editar nombre, alias, foto tomada con cámara y previsualizar antes de guardar. Probar alias con espacios/duplicado y descartar cambios al volver. Cambiar correo: el anterior sigue vigente hasta abrir enlace del nuevo. Guardar línea en su detalle y paradero; retirar ambos desde perfil.
6. **ACC-06**: elegir claro/oscuro/automático, revisar pantallas pasajero, reiniciar y confirmar persistencia; guardar preferencias de avisos y privacidad. Idioma soportado: español. No se publica historial de cuentas. Aplicación efectiva de preferencias en avisos requiere integrar el motor NTF de Martín.
7. **ACC-07**: desde otra terminal backend, `npm.cmd run demo:trip` (VB-010); vincular como pasajero registrado, solicitar paradero futuro, avanzar con script `npm.cmd run demo:progress -- 2` (avanzar a la secuencia 2) o `npm.cmd run demo:progress -- finish` (terminar viaje), consultar Historial, filtrar por línea/fecha y abrir detalle. Comprobar otra cuenta no ve estos viajes. El mapa de inicio consulta paraderos y vehículos activos; el mapa de Mi viaje consulta instantánea de paraderos y última posición. No confundir desplazamiento simulado con GPS físico.

## Correo real vs. demo

Por defecto se guarda cada mensaje en `backend/data/mail-outbox/`, accesible solo en el equipo del backend. Esto permite verificar tokens auténticos de un solo uso, pero **no es envío de correo por Internet**. No subir esta carpeta al repositorio. Para SMTP real instalar en backend `npm.cmd install --no-save nodemailer` y establecer en PowerShell, antes de arrancar:

```powershell
$env:SMTP_URL='smtps://USUARIO:CLAVE@SERVIDOR:465'
$env:MAIL_FROM='VoyBus <correo-autorizado@dominio.cl>'
$env:PUBLIC_API_URL='https://URL-DEL-BACKEND'
npm.cmd start
```

Usar un SMTP autorizado y HTTPS en un despliegue real. No pegar secretos en Git. Para Expo Go local se usa la bandeja demo y HTTP LAN. Las claves TOTP se cifran AES-256-GCM usando `ACCOUNT_SECRET_KEY` (64 hex) o un archivo generado `backend/data/account-secret.key`; conservarlo en copia de seguridad, no compartirlo. En producción usar gestión de secretos y controles de rate-limit/SMTP/HTTPS adecuados.

## Evidencia y límites

- Pruebas ejecutadas en Node 22.16: `node --test tests/*.test.js test/martin/contract-and-seed.test.js` — 24/24 (9 nuevas, 11 preexistentes, 4 de contrato). Servicios reales SQLite en memoria; verificación y recuperación con bandeja local. Revisión de sintaxis de 32 archivos TS/TSX: 0 errores. No equivale a compilación TypeScript ni prueba Android.
- No se pudieron instalar dependencias desde este entorno, por lo que no se ejecutó `npm test` completo ni API HTTP/Expo. En PC ejecutar `npm.cmd test` y en frontend `npm.cmd run check` después de instalar dependencias. Registrar errores reales, no atribuir pruebas no realizadas.
- ACC-01/04: SMTP real no configurado ni verificado. ACC-05: foto por cámara con previsualización; selector de galería no incluido. ACC-06: un idioma soportado (español); tema aplicado en UI del pasajero/cuentas, falta comprobar Android y módulos de Martín; preferencias de aviso persistidas, falta aplicar al motor de NTF; opción de privacidad persistida con historial siempre privado; no hay contenido explícito en el dominio. Estos criterios no deben declararse completos sin las pruebas correspondientes.
- El mapa se centra en home, recorrido y viaje activo. Formularios y búsquedas conservan sus pantallas. Martín es responsable de sus vistas y avisos; al integrar añadir enlace a `/notifications` y aplicar los tipos de aviso de `account_profiles.notification_types` (trip/incidents/favorites). No se modificaron los archivos `martin.routes.js`, `src/modules/admin`, `driver`, `vehicles` ni `frontendmobile/src/features`.
- RNF: la seguridad, persistencia, ejecución reproducible y privacidad tienen evidencia parcial en tests; compatibilidad Android, accesibilidad, experiencia, portabilidad y documentación final requieren comprobaciones y trazabilidad contra ERS vigente. No declarar los 16 RNF completos.

## Integración

Usar rama GiannyParedes actualizada desde el mismo dev. El ZIP completo es para probar en carpeta aparte; para Git usar el parche de archivos modificados sobre la base, revisar diff, commit y PR. No copiar el proyecto completo sobre el código nuevo de Martín. El esquema SQL compartido original permanece intacto. Se crea `favorite_lines` conforme al contrato. Las tablas `account_profiles`, `account_tokens` y `account_attempts` pertenecen al módulo ACC. La ruta nueva `GET /me/trip-map` usa solo el viaje activo del actor. Mantener la API y datos anteriores.
