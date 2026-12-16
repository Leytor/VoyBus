# MEJ-02 — Recuperación de contraseña con código de seis dígitos

Base: Entrega 3 Integrado v1 + parche MEJ-01 (PR #5). Aplicar sobre esa versión. No requiere cambios de dependencias, .env, ni reinicializar la base de datos.

## Cambios
- Solicitud de recuperación: respuesta genérica para correos válidos, máximo una solicitud por minuto por correo.
- Código numérico generado con `crypto.randomInt`, seis dígitos incluyendo ceros iniciales, vigencia de 10 minutos, máximo cinco intentos incorrectos por código. El enlace mantiene su token aleatorio de 256 bits y vigencia de 30 minutos.
- Se reutiliza `account_email_codes`, con HMAC en un dominio separado de la verificación de correo. Cada operación está ligada a su propósito y correo actual. Reenviar invalida el código y enlace anteriores; utilizar cualquiera invalida ambos. Los enlaces de recuperación emitidos antes de MEJ-02 (sin correo asociado) deben solicitarse nuevamente.
- Al cambiar la contraseña se conservan las medidas previas de revocación de sesiones y desafíos. La configuración 2FA se mantiene.
- Pantalla móvil con teclado numérico y campo de seis dígitos; el enlace sigue siendo utilizable en navegador.

## Pruebas
Ejecutadas localmente con Node 22.16.0: `npm test` en backend (97/97), `node node_modules/typescript/bin/tsc --noEmit` en frontendmobile (sin errores). Cinco pruebas nuevas de cuentas: uso único y revocación; límite de intentos; vencimiento/reenvío/enlace; separación de propósito y 2FA; rechazo de recuperación ligada al correo anterior y enlaces antiguos. No se ejecutó la interfaz Android ni se verificó SMTP real.

## Verificación manual
1. Solicitar recuperación de una cuenta de demostración verificada.
2. En backend ejecutar `node --env-file=.env scripts/read-demo-mail.js demo.final@voybus.local` (ajustar correo). Copiar el código de recuperación del mensaje más reciente, no el de registro.
3. Introducir los seis dígitos en la app, establecer una contraseña distinta, ingresar con ella y completar 2FA si está activada.
4. Para mantener la contraseña común de la demostración, cambiarla voluntariamente a la contraseña inicial, si corresponde. Se revoca la sesión; ingresar nuevamente.

La bandeja local es solo para demostración. Para producción deben evaluarse SMTP, HTTPS, controles antiabuso adicionales y gestión segura de secretos.
