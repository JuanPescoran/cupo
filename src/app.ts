import { readFileSync } from 'node:fs';
import type { IncomingMessage, RequestListener, ServerResponse } from 'node:http';
import { authenticate, createSession, deleteSession, register, SESSION_SECONDS, sessionUser, type User } from './accounts.ts';
import type { Db } from './db.ts';
import { cookie, HttpError, isSameOrigin, readForm, redirect, send, sendHtml } from './http.ts';
import { logFailure } from './log.ts';
import { randomToken, rateLimiter } from './security.ts';
import { InvalidInput } from './validation.ts';
import { messagePage } from './views/layout.ts';
import { accessPage, dashboardPage, SECTIONS, workshopPage, type WorkshopView } from './views/organizer.ts';
import { enrollPage, ticketPage } from './views/public.ts';
import {
  allEnrollments,
  cancel,
  changeCapacity,
  createWorkshop,
  enroll,
  findTicket,
  listWorkshops,
  ownedWorkshop,
  pageOfEnrollments,
  publicWorkshop,
  type Status,
} from './workshops.ts';
import { buildXlsx, XLSX_TYPE } from './xlsx.ts';

export interface Limits {
  signupsPerHour: number;
  /** De una dirección contra una misma cuenta. */
  loginsPer15Minutes: number;
  /** De una dirección contra cualquier cuenta. */
  loginsPerAddress: number;
  enrollmentsPerMinute: number;
}

export interface Options {
  /** Dirección con la que la gente llega a la aplicación, si no es la que dice la petición. */
  publicUrl?: string;
  limits?: Partial<Limits>;
}

const STATUS_LABEL: Record<Status, string> = { confirmed: 'Dentro', waiting: 'En espera', cancelled: 'Canceló' };
const NOT_FOUND = () => new HttpError(404, 'Esta página no existe o el enlace está incompleto.');

interface Context {
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  /** Lo que capturó la ruta: un id, el código de un taller o un enlace personal. */
  param: string;
}

type Handler = (context: Context) => void | Promise<void>;

export function createApp(db: Db, options: Options = {}): RequestListener {
  const publicUrl = options.publicUrl?.replace(/\/+$/, '') || undefined;
  const publicHost = publicUrl ? new URL(publicUrl).host : undefined;
  const secure = publicUrl?.startsWith('https:') ? '; Secure' : '';
  const sessionCookie = (value: string, maxAge: number) =>
    `session=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;

  const limits: Limits = {
    signupsPerHour: 20,
    loginsPer15Minutes: 10,
    loginsPerAddress: 100,
    // Holgado a propósito: en un aula todos salen por la misma dirección.
    enrollmentsPerMinute: 300,
    ...options.limits,
  };
  const signups = rateLimiter(limits.signupsPerHour, 60 * 60_000);
  const logins = rateLimiter(limits.loginsPer15Minutes, 15 * 60_000);
  const loginsByAddress = rateLimiter(limits.loginsPerAddress, 15 * 60_000);
  const enrollments = rateLimiter(limits.enrollmentsPerMinute, 60_000);
  const tooMany = () => new HttpError(429, 'Demasiados intentos seguidos. Espera unos minutos.');
  const address = (req: IncomingMessage) => req.socket.remoteAddress ?? '';

  const styles = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  const absolute = (req: IncomingMessage, path: string) => `${publicUrl ?? `http://${req.headers.host}`}${path}`;

  const currentUser = (req: IncomingMessage) => sessionUser(db, cookie(req, 'session'));

  /** Envuelve una ruta del organizador: sin sesión, manda a entrar. */
  const signedIn =
    (handler: (context: Context, user: User) => void | Promise<void>): Handler =>
    (context) => {
      const user = currentUser(context.req);
      return user ? handler(context, user) : redirect(context.res, '/entrar');
    };

  const startSession = (res: ServerResponse, userId: number) =>
    redirect(res, '/panel', { 'Set-Cookie': sessionCookie(createSession(db, userId), SESSION_SECONDS) });

  const requireWorkshop = (user: User, param: string) => {
    const workshop = ownedWorkshop(db, user.id, Number(param));
    if (!workshop) throw NOT_FOUND();
    return workshop;
  };

  function showWorkshop(
    { req, res, url, param }: Context,
    user: User,
    status = 200,
    extra: Pick<WorkshopView, 'notice' | 'error' | 'confirm'> = {},
  ) {
    const workshop = requireWorkshop(user, param);
    const query = (url.searchParams.get('q') ?? '').slice(0, 80);
    const pages = Object.fromEntries(
      SECTIONS.map((s) => [s.status, pageOfEnrollments(db, workshop.id, s.status, query, Number(url.searchParams.get(s.param)))]),
    ) as WorkshopView['pages'];
    const shareUrl = absolute(req, `/t/${workshop.code}`);
    sendHtml(res, status, workshopPage(user, { workshop, shareUrl, query, pages, ...extra }));
  }

  const routes: [method: 'GET' | 'POST', path: RegExp, handler: Handler][] = [
    ['GET', /^\/$/, ({ req, res }) => redirect(res, currentUser(req) ? '/panel' : '/entrar')],
    ['GET', /^\/estilos\.css$/, ({ res }) => send(res, 200, 'text/css; charset=utf-8', styles, { 'Cache-Control': 'max-age=3600' })],
    ['GET', /^\/favicon\.ico$/, ({ res }) => send(res, 204, 'image/x-icon', '')],

    ['GET', /^\/registro$/, ({ res }) => sendHtml(res, 200, accessPage('registro'))],
    ['POST', /^\/registro$/, async ({ req, res }) => {
      const form = await readForm(req);
      const email = form.get('email') ?? '';
      if (!signups.allow(address(req))) throw tooMany();
      try {
        startSession(res, await register(db, email, form.get('password') ?? ''));
      } catch (error) {
        if (!(error instanceof InvalidInput)) throw error;
        sendHtml(res, 400, accessPage('registro', error.message, email));
      }
    }],
    ['GET', /^\/entrar$/, ({ res }) => sendHtml(res, 200, accessPage('entrar'))],
    ['POST', /^\/entrar$/, async ({ req, res }) => {
      const form = await readForm(req);
      const email = (form.get('email') ?? '').trim().toLowerCase().slice(0, 254);
      // Se cuenta por dirección y cuenta: si fuera solo por cuenta, cualquiera que sepa el correo
      // del organizador lo dejaría fuera con diez claves malas.
      const attempts = `${address(req)} ${email}`;
      if (!loginsByAddress.allow(address(req)) || !logins.allow(attempts)) throw tooMany();
      const userId = await authenticate(db, email, (form.get('password') ?? '').slice(0, 1024));
      if (userId === undefined) return sendHtml(res, 401, accessPage('entrar', 'Correo o clave incorrectos.', email));
      logins.reset(attempts);
      startSession(res, userId);
    }],
    ['POST', /^\/salir$/, ({ req, res }) => {
      const token = cookie(req, 'session');
      if (token) deleteSession(db, token);
      redirect(res, '/entrar', { 'Set-Cookie': sessionCookie('', 0) });
    }],

    ['GET', /^\/panel$/, signedIn(({ res }, user) => sendHtml(res, 200, dashboardPage(user, listWorkshops(db, user.id))))],
    ['POST', /^\/panel\/talleres$/, signedIn(async ({ req, res }, user) => {
      const form = await readForm(req);
      const input = { name: form.get('name') ?? '', startsAt: form.get('startsAt') ?? '', capacity: form.get('capacity') ?? '' };
      try {
        redirect(res, `/panel/talleres/${createWorkshop(db, user.id, input)}`);
      } catch (error) {
        if (!(error instanceof InvalidInput)) throw error;
        sendHtml(res, 400, dashboardPage(user, listWorkshops(db, user.id), error.message, input));
      }
    })],
    ['GET', /^\/panel\/talleres\/(\d{1,15})$/, signedIn((context, user) => {
      const notice = context.url.searchParams.has('guardado') ? 'Cupos actualizados.' : undefined;
      showWorkshop(context, user, 200, { notice });
    })],
    ['POST', /^\/panel\/talleres\/(\d{1,15})\/cupos$/, signedIn(async (context, user) => {
      const form = await readForm(context.req);
      const capacity = form.get('capacity') ?? '';
      const workshop = requireWorkshop(user, context.param);
      try {
        const result = changeCapacity(db, user.id, workshop.id, capacity, Number(form.get('accept')) || 0);
        if (result.kind === 'confirm') return showWorkshop(context, user, 409, { confirm: { capacity, moved: result.moved } });
        redirect(context.res, `/panel/talleres/${workshop.id}?guardado`);
      } catch (error) {
        if (!(error instanceof InvalidInput)) throw error;
        showWorkshop(context, user, 400, { error: error.message });
      }
    })],
    ['GET', /^\/panel\/talleres\/(\d{1,15})\/lista\.xlsx$/, signedIn(({ res, param }, user) => {
      const workshop = requireWorkshop(user, param);
      // sv-SE escribe la fecha local como 2027-03-05 18:30:00, que Excel reconoce.
      const local = (iso: string | null) => (iso ? new Date(iso).toLocaleString('sv-SE') : '');
      const rows = allEnrollments(db, workshop.id).map((e) => [
        STATUS_LABEL[e.status],
        e.name,
        e.email,
        local(e.createdAt),
        local(e.cancelledAt),
      ]);
      const header = ['Estado', 'Nombre', 'Correo', 'Se inscribió', 'Canceló'];
      send(res, 200, XLSX_TYPE, buildXlsx([header, ...rows]), {
        'Content-Disposition': `attachment; filename="taller-${workshop.id}.xlsx"`,
      });
    })],

    ['GET', /^\/t\/([A-Za-z0-9_-]{43})$/, ({ res, param }) => {
      const workshop = publicWorkshop(db, param);
      if (!workshop) throw NOT_FOUND();
      sendHtml(res, 200, enrollPage(workshop, randomToken()));
    }],
    ['POST', /^\/t\/([A-Za-z0-9_-]{43})$/, async ({ req, res, param }) => {
      const form = await readForm(req);
      const input = { name: form.get('name') ?? '', email: form.get('email') ?? '', requestKey: form.get('requestKey') ?? '' };
      const again = (status: number, message: string) => {
        const workshop = publicWorkshop(db, param);
        if (!workshop) throw NOT_FOUND();
        sendHtml(res, status, enrollPage(workshop, randomToken(), message, input));
      };
      if (!enrollments.allow(address(req))) return again(429, 'Hay muchas inscripciones seguidas desde esta red. Espera un minuto y vuelve a enviar.');
      try {
        const result = enroll(db, param, input);
        if (result.kind === 'not-found') throw NOT_FOUND();
        if (result.kind === 'closed') return again(409, '');
        if (result.kind === 'duplicate') {
          return again(409, 'Ese correo ya está inscrito en este taller. Usa el enlace personal que recibiste al inscribirte.');
        }
        redirect(res, `/mi/${result.token}`);
      } catch (error) {
        if (!(error instanceof InvalidInput)) throw error;
        again(400, error.message);
      }
    }],
    ['GET', /^\/mi\/([A-Za-z0-9_-]{43})$/, ({ req, res, param }) => {
      const ticket = findTicket(db, param);
      if (!ticket) throw NOT_FOUND();
      sendHtml(res, 200, ticketPage(ticket, absolute(req, `/mi/${param}`), `/mi/${param}/cancelar`));
    }],
    ['POST', /^\/mi\/([A-Za-z0-9_-]{43})\/cancelar$/, ({ res, param }) => {
      if (!cancel(db, param)) throw NOT_FOUND();
      redirect(res, `/mi/${param}`);
    }],
  ];

  return async (req, res) => {
    // La descripción de la ruta, sin valores: es lo único que puede ir a un registro.
    let attempt = `${req.method} (ruta desconocida)`;
    try {
      // Se antepone un origen fijo para que una ruta como //otro.sitio no se lea como dirección.
      const url = new URL(`http://cupo.invalid${req.url}`);
      const method = req.method === 'HEAD' ? 'GET' : req.method;
      for (const [routeMethod, pattern, handler] of routes) {
        const match = routeMethod === method && pattern.exec(url.pathname);
        if (!match) continue;
        attempt = `${routeMethod} ${pattern.source}`;
        if (routeMethod === 'POST' && !isSameOrigin(req, publicHost)) {
          throw new HttpError(403, 'El formulario no vino de esta página. Vuelve a abrirla e inténtalo otra vez.');
        }
        return await handler({ req, res, url, param: match[1] ?? '' });
      }
      throw NOT_FOUND();
    } catch (error) {
      const known = error instanceof HttpError;
      if (!known || error.status !== 404) logFailure(attempt, known ? `${error.status} ${error.message}` : error);
      if (res.headersSent) return void res.end();
      const status = known ? error.status : 500;
      const message = known ? error.message : 'Algo falló de nuestro lado. Inténtalo de nuevo.';
      sendHtml(res, status, messagePage(status === 404 ? 'No encontrado' : 'No se pudo completar', message));
    }
  };
}
