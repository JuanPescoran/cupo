import type { User } from '../accounts.ts';
import { type Html, html } from './html.ts';

export function layout(title: string, body: Html, user?: User): Html {
  return html`<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Cupo</title>
<link rel="stylesheet" href="/estilos.css">
</head>
<body>
<header>
  <a class="brand" href="/">Cupo</a>
  ${user && html`<form method="post" action="/salir"><span class="muted">${user.email}</span> <button class="link">Salir</button></form>`}
</header>
<main>${body}</main>
</body>
</html>`;
}

export const alert = (message: string | undefined) => message && html`<p class="alert" role="alert">${message}</p>`;

export function formatDate(startsAt: string): string {
  return new Intl.DateTimeFormat('es', { dateStyle: 'full', timeStyle: 'short', timeZone: 'UTC' }).format(
    new Date(`${startsAt}Z`),
  );
}

export const messagePage = (title: string, message: string) =>
  layout(title, html`<h1>${title}</h1><p>${message}</p><p><a href="/">Ir al inicio</a></p>`);
