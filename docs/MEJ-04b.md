# MEJ-04b — Diagnóstico y ajuste de mapa nativo del conductor

Aplicar sobre MEJ-03/04. Reemplaza exclusivamente TripMap.js (más esta nota). Mantiene GPS, backend, base de datos y demás roles intactos.

- MapView directo con posición absoluta, como MapCanvas del administrador, sin contenedor adicional.
- Región inicial fija de Antofagasta, como el mapa de administración; filtra coordenadas no válidas.
- La cámara deja de depender de que se dispare onLayout del mapa además de onMapReady; onMapLoaded también habilita la cámara.
- Registra en consola de Expo el tamaño, los eventos nativos de inicialización y la aplicación de comandos, sin registrar coordenadas.

Validado por análisis de sintaxis JSX y transpilación TypeScript, no por ejecución Android. Si continúa en blanco, comprobar el mapa del administrador en la misma sesión y recopilar mensajes `[VoyBus mapa conductor]` y captura. No implica que la causa raíz esté demostrada.
