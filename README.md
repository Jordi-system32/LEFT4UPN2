# LEFT4UPN2 · LEFTUPN Punto Muerto

leftcito

Proyecto autónomo del juego en primera persona. Esta carpeta contiene su código, dependencias instaladas, mapa final JSON 20, modelos GLB, portadas, audio y workflow de GitHub Pages. No necesita las carpetas del editor ni del recorrido original.

## Abrir y ejecutar en VS Code

1. Abre la carpeta `LEFTUPN-Punto-Muerto` en VS Code.
2. Abre una terminal en esa carpeta.
3. Ejecuta `npm run dev` y abre la dirección local que muestre Vite (normalmente `http://127.0.0.1:5173`).

Las dependencias están incluidas para ejecutar el proyecto en esta computadora. Si clonas o copias esta carpeta a otra computadora, instala las dependencias una vez con `npm ci` y luego usa `npm run dev`.

Para compartir el servidor con otros equipos de la misma red, ejecuta `npm run dev:lan`; usa la dirección de red que indique Vite y permite el acceso en el firewall si Windows lo solicita.

Para compilar el sitio estático: `npm run build`. La carpeta `dist/` queda lista para hosting o GitHub Pages. El workflow de publicación está en `.github/workflows/deploy.yml`.

## Recursos

- `public/data/leftupn-mapa-visual.json`: mapa final fijo.
- `public/modelos/`: modelos GLB del mapa.
- `public/images/`: pantalla de inicio y pantalla de carga.
- `public/audio/`: sonidos del juego.
- `src/`: implementación del juego.
- `node_modules/`: dependencias instaladas para ejecutar localmente en esta computadora.
