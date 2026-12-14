# VoyBus — Entrega 3 integrada

Proyecto integrado sobre el `dev` recibido después del PR #3 de Martín, con el bloque ACC-01 a ACC-07 de Gianny, mapas de pasajero y conexión de las notificaciones. No incluye historial Git ni datos de ejecución.

- [Guía de arranque y verificación integrada](docs/ENTREGA3_INTEGRADA.md)
- [Pruebas de cuentas y configuración de correo](docs/ENTREGA3_GIANNY.md)
- [Módulos de operación y avisos](docs/martin/ENTREGA3.md)
- [Contrato técnico](docs/ACUERDO_TECNICO_ENTREGA3.md)

Node.js >=22.13. Frontend Expo, backend Express y base SQLite con migraciones aditivas. El seed utiliza datos ficticios. No se deben publicar `.env`, bases SQLite, bandejas de correo o claves TOTP.

Verificación de integración: 88/88 pruebas del backend y TypeScript sin errores; arranque HTTP real con base nueva y consulta por los tres roles comprobados. Falta validación en Expo Go/Android y verificación de todos los criterios RF/RNF de la ERS final. No equivale a certificar los 39 requisitos.
