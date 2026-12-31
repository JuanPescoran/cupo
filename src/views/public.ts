import { hasStarted, type Ticket, type WorkshopSummary } from '../workshops.ts';
import { html } from './html.ts';
import { alert, formatDate, layout } from './layout.ts';

export function enrollPage(
  w: WorkshopSummary,
  requestKey: string,
  error?: string,
  form: { name?: string; email?: string } = {},
) {
  if (hasStarted(w.startsAt)) {
    return layout(
      w.name,
      html`<h1>${w.name}</h1>
<p class="muted">${formatDate(w.startsAt)}</p>
<p role="status"><strong>Este taller ya empezó y no recibe más inscripciones.</strong></p>`,
    );
  }
  const free = w.capacity - w.confirmed;
  return layout(
    w.name,
    html`<h1>${w.name}</h1>
<p class="muted">${formatDate(w.startsAt)}</p>
<p><strong>${free > 0 ? `${free === 1 ? 'Queda 1' : `Quedan ${free}`} de ${w.capacity === 1 ? '1 cupo' : `${w.capacity} cupos`}.` : 'Taller lleno: puedes anotarte en la lista de espera.'}</strong></p>
${alert(error)}
<form method="post" action="/t/${w.code}" class="card">
  <input type="hidden" name="requestKey" value="${requestKey}">
  <label>Tu nombre <input name="name" value="${form.name}" required maxlength="80" autocomplete="name"></label>
  <label>Tu correo <input type="email" name="email" value="${form.email}" required maxlength="254" autocomplete="email"></label>
  <button>${free > 0 ? 'Inscribirme' : 'Anotarme en espera'}</button>
</form>`,
  );
}

export function ticketPage(ticket: Ticket, url: string, cancelPath: string) {
  const headline = {
    confirmed: 'Estás dentro',
    waiting: `Estás en lista de espera, puesto ${ticket.position}`,
    cancelled: 'Cancelaste tu inscripción',
  }[ticket.status];
  return layout(
    headline,
    html`<h1 class="status ${ticket.status}">${headline}</h1>
<p><strong>${ticket.workshopName}</strong><br><span class="muted">${formatDate(ticket.startsAt)}</span></p>
<p>Inscripción a nombre de ${ticket.name}.</p>
${
  ticket.status === 'cancelled'
    ? html`<p><a href="/t/${ticket.workshopCode}">Volver a inscribirme</a></p>`
    : html`<label class="card">Tu enlace personal. Guárdalo: no enviamos correos y es la única forma de volver.
  <input readonly value="${url}"></label>
<details>
  <summary>Cancelar mi inscripción</summary>
  <p>${ticket.status === 'confirmed' ? 'Tu lugar pasará a otra persona.' : 'Saldrás de la lista de espera.'}</p>
  <form method="post" action="${cancelPath}"><button class="danger">Sí, cancelar</button></form>
</details>`
}`,
  );
}
