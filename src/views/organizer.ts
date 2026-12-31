import type { User } from '../accounts.ts';
import { CAPACITY_MAX, PASSWORD_MAX, PASSWORD_MIN } from '../validation.ts';
import { type Enrollment, PAGE_SIZE, type pageOfEnrollments, type Status, type WorkshopSummary } from '../workshops.ts';
import { html } from './html.ts';
import { alert, formatDate, layout } from './layout.ts';

export function accessPage(mode: 'entrar' | 'registro', error?: string, email = '') {
  const creating = mode === 'registro';
  const title = creating ? 'Crear cuenta' : 'Entrar';
  return layout(
    title,
    html`<h1>${title}</h1>
<p class="muted">Talleres con pocos lugares: comparte un enlace y nunca entra más gente de la que cabe.</p>
${alert(error)}
<form method="post" action="/${mode}" class="card">
  <label>Correo <input type="email" name="email" value="${email}" required maxlength="254" autocomplete="username"></label>
  <label>Clave ${creating && html`<small>al menos ${PASSWORD_MIN} caracteres; una frase sirve</small>`}
    <input type="password" name="password" required minlength="${creating ? PASSWORD_MIN : 1}" maxlength="${PASSWORD_MAX}"
      autocomplete="${creating ? 'new-password' : 'current-password'}"></label>
  <button>${title}</button>
</form>
<p>${
      creating
        ? html`¿Ya tienes cuenta? <a href="/entrar">Entrar</a>`
        : html`¿Primera vez? <a href="/registro">Crear cuenta</a>`
    }</p>`,
  );
}

export interface WorkshopForm {
  name?: string;
  startsAt?: string;
  capacity?: string;
}

export function dashboardPage(user: User, workshops: WorkshopSummary[], error?: string, form: WorkshopForm = {}) {
  return layout(
    'Mis talleres',
    html`<h1>Mis talleres</h1>
${
  workshops.length
    ? html`<ul class="rows">${workshops.map(
        (w) => html`<li><a href="/panel/talleres/${w.id}">${w.name}</a>
  <span class="muted">${formatDate(w.startsAt)}</span>
  <span>${w.confirmed} de ${w.capacity} dentro · ${w.waiting} en espera</span></li>`,
      )}</ul>`
    : html`<p class="muted">Todavía no tienes talleres. Crea el primero.</p>`
}
<h2>Nuevo taller</h2>
${alert(error)}
<form method="post" action="/panel/talleres" class="card">
  <label>Nombre <input name="name" value="${form.name}" required maxlength="80"></label>
  <label>Fecha y hora <input type="datetime-local" name="startsAt" value="${form.startsAt}" required></label>
  <label>Cupos <input type="number" name="capacity" value="${form.capacity}" required min="1" max="${CAPACITY_MAX}"></label>
  <button>Crear taller</button>
</form>`,
    user,
  );
}

type Page = ReturnType<typeof pageOfEnrollments>;

export const SECTIONS: { status: Status; title: string; param: string; empty: string }[] = [
  { status: 'confirmed', title: 'Dentro', param: 'pd', empty: 'Nadie todavía.' },
  { status: 'waiting', title: 'En espera', param: 'pe', empty: 'Nadie en espera.' },
  { status: 'cancelled', title: 'Cancelaron', param: 'pc', empty: 'Nadie ha cancelado.' },
];

const person = (e: Enrollment) => html`<li><strong>${e.name}</strong> <span>${e.email}</span></li>`;

const seats = (capacity: string) => (Number(capacity) === 1 ? '1 cupo' : `${Number(capacity)} cupos`);

export interface WorkshopView {
  workshop: WorkshopSummary;
  shareUrl: string;
  query: string;
  pages: Record<Status, Page>;
  notice?: string;
  error?: string;
  /** Presente cuando bajar los cupos necesita confirmación. */
  confirm?: { capacity: string; moved: number };
}

export function workshopPage(user: User, view: WorkshopView) {
  const { workshop: w, query, pages, confirm } = view;
  const link = (param: string, page: number) => {
    const params = new URLSearchParams(query ? { q: query } : {});
    for (const s of SECTIONS) params.set(s.param, String(s.param === param ? page : pages[s.status].page));
    return `/panel/talleres/${w.id}?${params}`;
  };

  return layout(
    w.name,
    html`<p><a href="/panel">← Mis talleres</a></p>
<h1>${w.name}</h1>
<p class="muted">${formatDate(w.startsAt)}</p>
<p><strong>${w.confirmed} de ${w.capacity}</strong> dentro · ${w.waiting} en espera</p>
${view.notice && html`<p class="notice" role="status">${view.notice}</p>`}
${alert(view.error)}
<label class="card">Enlace para inscribirse <input readonly value="${view.shareUrl}"></label>
${
  confirm
    ? html`<form method="post" action="/panel/talleres/${w.id}/cupos" class="card alert" role="alert">
  <p>Con ${seats(confirm.capacity)}, ${confirm.moved} ${confirm.moved === 1 ? 'persona que ya estaba dentro pasa' : 'personas que ya estaban dentro pasan'}
  al inicio de la lista de espera: ${confirm.moved === 1 ? 'la última en inscribirse' : 'las últimas en inscribirse'}. Avísales, porque Cupo no envía correos.</p>
  <input type="hidden" name="capacity" value="${confirm.capacity}">
  <input type="hidden" name="accept" value="${confirm.moved}">
  <button>Sí, cambiar a ${seats(confirm.capacity)}</button> <a href="/panel/talleres/${w.id}">No cambiar</a>
</form>`
    : html`<form method="post" action="/panel/talleres/${w.id}/cupos" class="inline">
  <label>Cupos <input type="number" name="capacity" value="${w.capacity}" required min="1" max="${CAPACITY_MAX}"></label>
  <button>Cambiar cupos</button>
</form>`
}
<form method="get" action="/panel/talleres/${w.id}" class="inline" role="search">
  <label>Buscar por nombre o correo <input type="search" name="q" value="${query}" maxlength="80"></label>
  <button>Buscar</button>
  ${query && html`<a href="/panel/talleres/${w.id}">Ver todos</a>`}
</form>
<p><a class="button" href="/panel/talleres/${w.id}/lista.xlsx">Descargar lista para Excel</a></p>
${SECTIONS.map(({ status, title, param, empty }) => {
  const { rows, total, page, pages: count } = pages[status];
  return html`<section>
<h2>${title} (${total})</h2>
${rows.length ? html`<ol class="rows" start="${(page - 1) * PAGE_SIZE + 1}">${rows.map(person)}</ol>` : html`<p class="muted">${query ? 'Sin resultados.' : empty}</p>`}
${
  count > 1 &&
  html`<nav aria-label="Páginas de ${title}">${page > 1 && html`<a href="${link(param, page - 1)}">← Anterior</a>`}
<span>Página ${page} de ${count}</span> ${page < count && html`<a href="${link(param, page + 1)}">Siguiente →</a>`}</nav>`
}
</section>`;
})}`,
    user,
  );
}
