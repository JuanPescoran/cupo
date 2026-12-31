import { readFile } from 'node:fs/promises';
import { expect, type Page, test } from '@playwright/test';

const PASSWORD = 'una frase larga de prueba';
const NEXT_YEAR = new Date().getFullYear() + 1;
/** Las capturas que muestra el README. Se regeneran con CAPTURAS=1. */
const README = ['panel-computadora.png', 'inscripcion-celular.png', 'confirmar-celular.png'];

/** Nada se sale a lo ancho: en un celular no debe aparecer desplazamiento horizontal. */
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
}

async function enroll(page: Page, share: string, name: string) {
  await page.goto(share);
  await page.getByLabel('Tu nombre').fill(name);
  await page.getByLabel('Tu correo').fill(`${name.toLowerCase()}@example.com`);
  await page.getByRole('button', { name: /Inscribirme|Anotarme/ }).click();
  await expect(page).toHaveURL(/\/mi\//);
  return page.url();
}

test('del registro a la promoción desde la lista de espera', async ({ page, browser }, info) => {
  const shot = async (name: string, target: Page = page) => {
    await fits(target);
    const file = `${name}-${info.project.name}.png`;
    if (process.env.CAPTURAS && README.includes(file)) await target.screenshot({ path: `docs/capturas/${file}` });
  };

  await page.goto('/');
  await page.getByRole('link', { name: 'Crear cuenta' }).click();
  await page.getByLabel('Correo').fill(`org-${info.project.name}@example.com`);
  await page.getByLabel('Clave').fill(PASSWORD);
  await page.getByRole('button', { name: 'Crear cuenta' }).click();

  await page.getByLabel('Nombre').fill('Taller de cerámica para principiantes');
  await page.getByLabel('Fecha y hora').fill(`${NEXT_YEAR}-03-05T18:30`);
  await page.getByLabel('Cupos').fill('1');
  await page.getByRole('button', { name: 'Crear taller' }).click();
  const panel = page.url();
  const share = await page.getByLabel('Enlace para inscribirse').inputValue();

  // Los inscritos entran sin sesión, desde otro navegador.
  const guest = await (await browser.newContext(info.project.use)).newPage();
  const ana = await enroll(guest, share, 'Ana');
  await expect(guest.getByRole('heading', { name: 'Estás dentro' })).toBeVisible();
  const beto = await enroll(guest, share, 'Beto');
  await expect(guest.getByRole('heading', { name: 'Estás en lista de espera, puesto 1' })).toBeVisible();
  await shot('espera', guest);

  await guest.goto(share);
  await shot('inscripcion', guest);

  await guest.goto(ana);
  await guest.getByText('Cancelar mi inscripción').click();
  await guest.getByRole('button', { name: 'Sí, cancelar' }).click();
  await expect(guest.getByRole('heading', { name: 'Cancelaste tu inscripción' })).toBeVisible();
  await guest.goto(beto);
  await expect(guest.getByRole('heading', { name: 'Estás dentro' })).toBeVisible();

  await enroll(guest, share, 'Caro');
  await page.goto(panel);
  await page.getByLabel('Cupos').fill('2');
  await page.getByRole('button', { name: 'Cambiar cupos' }).click();
  await expect(page.getByRole('status')).toHaveText('Cupos actualizados.');
  await expect(page.getByRole('heading', { name: 'Dentro (2)' })).toBeVisible();
  await shot('panel');

  await page.getByLabel('Cupos').fill('1');
  await page.getByRole('button', { name: 'Cambiar cupos' }).click();
  await expect(page.getByRole('alert')).toContainText('pasa al inicio de la lista de espera');
  await shot('confirmar');
  await page.getByRole('link', { name: 'No cambiar' }).click();

  await page.getByLabel('Buscar por nombre o correo').fill('caro');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.getByRole('heading', { name: 'Dentro (1)' })).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Descargar lista para Excel' }).click();
  // El .xlsx va sin comprimir, así que su texto se lee directo.
  const file = await readFile(await (await download).path(), 'utf8');
  expect(file).toContain('caro@example.com');
  expect(file).toContain('ana@example.com');
});

test('se puede inscribir usando solo el teclado', async ({ page }, info) => {
  await page.goto('/registro');
  await page.getByLabel('Correo').focus();
  await page.keyboard.type(`teclado-${info.project.name}@example.com`);
  await page.keyboard.press('Tab');
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Mis talleres' })).toBeVisible();
  await page.getByLabel('Nombre').fill('Huerto');
  await page.getByLabel('Fecha y hora').fill(`${NEXT_YEAR}-04-01T10:00`);
  await page.getByLabel('Cupos').fill('3');
  await page.keyboard.press('Enter');
  await page.goto(await page.getByLabel('Enlace para inscribirse').inputValue());
  await page.getByLabel('Tu nombre').focus();
  await page.keyboard.type('Rosa');
  await page.keyboard.press('Tab');
  await page.keyboard.type('rosa@example.com');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Estás dentro' })).toBeVisible();
});
