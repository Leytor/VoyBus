# MEJ-01 — Verificación móvil de correo

Base: VoyBus_Entrega3_Integrado_v1 (PR #4). Cambios acotados al módulo de cuentas y formulario de verificación.

- Código numérico de seis dígitos, generado con `crypto.randomInt`, válido 10 minutos. Su resumen HMAC se almacena en `account_email_codes`, separado del token largo del enlace (60 minutos).
- Código asociado al correo; hasta cinco fallos por código. Bloqueo temporal de un minuto ante cinco fallos por correo. Una solicitud de reenvío de registro por minuto. Enlace y código comparten una operación de uso único; el reenvío invalida ambos valores anteriores.
- Para cambiar el correo desde el perfil, guardar el nuevo correo y verificar ese correo con el código recibido. Para reenviar un cambio de correo, guardar nuevamente el cambio desde el perfil. El botón de reenvío de la pantalla se refiere al registro.
- Migración aditiva automática al iniciar el backend. No ejecutar seeders ni eliminar la base de datos. Conservar `data/account-secret.key` o el valor existente de `ACCOUNT_SECRET_KEY` para mantener la configuración TOTP.
- Los enlaces emitidos antes del parche conservan su validez original. Para obtener un código corto, solicitar un nuevo mensaje. Recuperación de contraseña y TOTP no se modifican.
- Bandeja local de demostración: `node scripts/read-demo-mail.js correo@voybus.local` desde `backend`. SMTP real sigue sin verificarse.

## Verificación realizada

`npm test`: 92/92 (incluye cuatro nuevas pruebas de servicio para código corto, expiración, intentos, reenvío, consumo compartido y cambio de correo). TypeScript `tsc --noEmit`: sin errores. Entorno Node 22.16.0, dependencias de un archivo previo con package-lock.json idénticos. Pendiente prueba visual en Expo Go/Android y SMTP real.

## Aplicación

Copiar las carpetas del parche sobre el repositorio integrado actualizado; reiniciar backend y Expo. No contiene dependencias, configuración .env, datos ni claves. Probar con una cuenta nueva ficticia o un reenvío para una cuenta sin verificar; solicitar un nuevo código, verificarlo en el teléfono, iniciar sesión. No mostrar claves TOTP, tokens largos o credenciales reales en el video.
