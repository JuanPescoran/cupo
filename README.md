# Cupo

Talleres con pocos lugares: creas el taller, compartes el enlace y la gente se inscribe. **Nunca entra más gente de la que cabe.**

> **In English:** Cupo is a sign-up app for small workshops. Organizers create a workshop and share a link; people enroll without an account, get a personal link, and join a waiting list when it is full. Capacity is enforced inside a SQLite write transaction, so concurrent requests cannot oversell. Server-rendered TypeScript on Node 24 with **zero runtime dependencies**: `npm start`.

| Panel del organizador | Inscripción | Bajar cupos |
|---|---|---|
| ![Panel con quién está dentro, en espera y canceló](docs/capturas/panel-computadora.png) | ![Formulario de inscripción en un celular](docs/capturas/inscripcion-celular.png) | ![Confirmación antes de bajar los cupos](docs/capturas/confirmar-celular.png) |

## Arrancar

Necesitas [Node.js](https://nodejs.org/) 24.7 o superior. No hay que instalar nada más:

```sh
npm start
```

Abre <http://localhost:3000>, crea tu cuenta y tu primer taller. Los datos quedan en `data/cupo.db`.

**Para que otras personas de tu red usen el enlace**, escucha en toda la red y abre Cupo con la dirección que se imprime al arrancar (no con `localhost`):

```sh
HOST=0.0.0.0 npm start                  # Linux y macOS
$env:HOST="0.0.0.0"; npm start          # Windows PowerShell
```

En la red local va por `http`, sin cifrar. Para publicarlo en internet hace falta ponerlo detrás de un servidor con HTTPS.

| Variable | Para qué | Por defecto |
|---|---|---|
| `PORT` | Puerto | `3000` |
| `HOST` | Dirección en la que escucha | `127.0.0.1` |
| `PUBLIC_URL` | Dirección con la que llega la gente; con `https://`, la cookie sale como `Secure` | la de la petición |
| `DB_PATH` | Archivo de la base | `data/cupo.db` |

## Qué hace

- El organizador entra con correo y clave (15 caracteres o más) y ve solo sus talleres.
- Cualquiera con el enlace se inscribe con nombre y correo, y recibe un enlace personal. No se envían correos.
- Si está lleno, queda en lista de espera y ve su puesto. Al cancelar alguien, entra el primero que esperaba.
- El panel muestra quién está dentro, quién espera y quién canceló, con buscador y descarga para Excel.
- Al subir los cupos entra la gente en espera. Al bajarlos por debajo de los inscritos, pide confirmación y los últimos vuelven al inicio de la espera.

## Cómo está hecho

```
src/
  server.ts       arranque y apagado
  app.ts          rutas, sesión y límites de intentos
  workshops.ts    la regla del cupo: inscribir, cancelar, cambiar cupos
  accounts.ts     cuentas y sesiones
  db.ts           esquema y transacciones
  security.ts     Argon2id, enlaces aleatorios, límite de intentos
  http.ts         cabeceras, formularios y origen de la petición
  validation.ts   reglas de los datos
  xlsx.ts         la descarga para Excel
  views/          HTML generado en el servidor, con escape automático
```

Tres decisiones que vale la pena mirar:

1. **El cupo se decide con la base bloqueada para escribir** (`BEGIN IMMEDIATE`). La [prueba de concurrencia](test/concurrency.test.ts) lanza 8 conexiones a la vez por un lugar; sin la transacción, falla porque entran varias.
2. **El enlace personal no se guarda**: en la base solo está su hash. Aun así, un doble clic en «Inscribirme» lleva al mismo enlace.
3. **Sin JavaScript en el navegador**, lo que permite una Content Security Policy que no admite ningún script.

El detalle de cada práctica, con su archivo y su fuente, está en [docs/SUSTENTO.md](docs/SUSTENTO.md).

## Probar

`npm test` no necesita instalar nada. Lo demás sí:

```sh
npm test                          # unitarias, integración, concurrencia y respaldo
npm ci                            # herramientas de desarrollo
npm run typecheck
npx playwright install chromium   # una sola vez
npm run test:e2e                  # navegador, en computadora y a 360 px
```

Tiempos con 20 000 personas inscritas en un taller, en la máquina de desarrollo (`npm run measure -- <operación> 20000`):

| Operación | `enroll` | `cancel` | `panel` | `search` | `export` | `capacity` |
|---|---|---|---|---|---|---|
| Segundos | 0,09 | 0,07 | 0,08 | 0,08 | 0,70 | 0,12 |

## Respaldo

```sh
npm run backup
```

Guarda una copia en `backups/`, aunque la aplicación esté en uso. Para restaurarla: detén Cupo, borra `data/cupo.db-wal` y `data/cupo.db-shm` si existen, copia el respaldo sobre `data/cupo.db` y vuelve a arrancar.

## Límites conocidos

- Sin correo no se comprueba que quien se inscribe sea dueño de ese correo, y el formulario dice si un correo ya está en el taller.
- Quien pierde su enlace personal no puede recuperarlo.
- No hay recuperación de clave, ni edición o borrado de talleres.
- La fecha y hora se muestran tal como se escribieron, sin zonas horarias. La inscripción se cierra cuando esa hora llega en el reloj de la computadora donde corre Cupo.
- Los límites de inscripciones (300 por minuto) y de cuentas nuevas (20 por hora) son por dirección IP: detrás de un proxy, todos comparten la misma.
- Los límites de intentos viven en memoria. Diez claves malas seguidas contra una cuenta frenan 15 minutos a esa dirección, no a las demás: así nadie deja fuera al organizador. A cambio, un ataque repartido entre muchas direcciones no se frena.
