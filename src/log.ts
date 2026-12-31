/** Deja rastro de una falla: cuándo, qué se intentaba y por qué. Nunca recibe la URL, que puede traer un enlace personal. */
export function logFailure(attempt: string, reason: unknown): void {
  const detail = reason instanceof Error ? (reason.stack ?? reason.message) : String(reason);
  console.error(`${new Date().toISOString()} ERROR ${attempt}: ${detail}`);
}
