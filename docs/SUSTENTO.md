# Sustento

Qué se aplicó, dónde y según qué. Las frases están copiadas de cada página, en su idioma.

## Cupo y datos

| Qué se aplicó | Archivo | Guía | Frase |
|---|---|---|---|
| Cupo decidido dentro de `BEGIN IMMEDIATE` | `src/db.ts` | [SQLite: transacciones](https://sqlite.org/lang_transaction.html) | «causes the database connection to start a new write immediately» |
| Modo WAL | `src/db.ts` | [SQLite: WAL](https://sqlite.org/wal.html) | «To convert to WAL mode, use the following pragma» |
| Espera cuando la base está ocupada | `src/db.ts` | [Node: sqlite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html) | «The busy timeout in milliseconds» |
| Un correo activo por taller, con índice único parcial | `src/db.ts` | [SQLite: índices parciales](https://sqlite.org/partialindex.html) | «A partial index definition may include the UNIQUE keyword» |
| Respaldo con `VACUUM INTO` | `scripts/backup.ts` | [SQLite: VACUUM](https://sqlite.org/lang_vacuum.html) | «for generating backup copies of a live database» |
| Orden de llegada como orden de la espera; al bajar cupos, los últimos pasan al inicio de la espera | `src/workshops.ts` | decisión propia | |
| Enlace personal derivado del formulario, para que un doble envío no lo pierda | `src/workshops.ts` | decisión propia | |

## Seguridad

| Qué se aplicó | Archivo | Guía | Frase |
|---|---|---|---|
| Argon2id con 19 MiB, 2 pasadas, 1 hilo | `src/security.ts` | [OWASP: contraseñas](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) | «with a minimum configuration of 19 MiB of memory» |
| Clave de 15 caracteres o más | `src/validation.ts` | [OWASP: autenticación](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) | «Require a minimum of 15 characters» |
| Mismo mensaje si falla el correo o la clave | `src/app.ts` | [OWASP: autenticación](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) | «must respond with a generic error message regardless of whether» |
| Intentos contados por cuenta | `src/app.ts` | [OWASP: autenticación](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) | «The counter of failed logins should be associated with the account itself» |
| Sesiones y enlaces de 256 bits aleatorios | `src/security.ts` | [OWASP: sesiones](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) | «with a size of at least 128 bits» |
| Cookie `HttpOnly` y `SameSite=Lax` | `src/app.ts` | [OWASP: sesiones](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) | «Session cookies must explicitly set» |
| Salir borra la sesión en el servidor | `src/accounts.ts` | [OWASP: sesiones](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) | «deleting a cookie alone does not invalidate a stolen copy» |
| CSRF: `Sec-Fetch-Site`, y `Origin` si falta | `src/http.ts` | [OWASP: CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) | «If the Origin header is present, verify that its value matches the target origin» |
| Escape automático en el HTML | `src/views/html.ts` | [OWASP: XSS](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html) | «use HTML entity encoding for that variable» |
| Consultas con parámetros | `src/workshops.ts` | [OWASP: inyección SQL](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html) | «define the SQL structure separately from its data values» |
| Cada taller se busca junto con su dueño; ajeno e inexistente dan 404 | `src/workshops.ts` | [OWASP: IDOR](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html) | «implement access control checks for each object that users try to access» |
| CSP en todas las respuestas | `src/http.ts` | [OWASP: CSP](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html) | «Send it in all HTTP responses, not just the index page» |
| `Cache-Control: no-store` | `src/http.ts` | [OWASP: cabeceras](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) | «for sensitive responses to prohibit storage in compliant HTTP caches» |
| Celdas que parecen fórmula, como texto. La página de OWASP sobre CSV injection se mudó a un dominio que no se consultó | `src/csv.ts` | decisión propia | |
| Los registros llevan la ruta sin valores, nunca un enlace personal | `src/app.ts` | decisión propia | |

## Web y código

| Qué se aplicó | Archivo | Guía | Frase |
|---|---|---|---|
| Redirección 303 después de cada envío | `src/http.ts` | [MDN: 303](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/303) | «The method to retrieve the redirected resource is always GET» |
| CSV con líneas CRLF y comillas duplicadas | `src/csv.ts` | [RFC 4180](https://www.rfc-editor.org/rfc/rfc4180) | «must be escaped by preceding it with another double quote» |
| BOM y separador según el idioma del navegador, para Excel | `src/csv.ts` | decisión propia | |
| TypeScript ejecutado por Node, sin compilar | `package.json` | [Node: TypeScript](https://nodejs.org/docs/latest-v24.x/api/typescript.html) | «Type stripping is enabled by default» |
| Sin dependencias de ejecución ni JavaScript en el navegador | `package.json` | decisión propia | |
