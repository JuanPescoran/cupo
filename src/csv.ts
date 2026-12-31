/**
 * Excel separa columnas con «;» donde el decimal es la coma, y con «,» donde es el punto.
 * Se deduce del idioma del navegador.
 */
export function separatorFor(acceptLanguage: string | undefined): ',' | ';' {
  const locale = acceptLanguage?.split(',')[0]?.split(';')[0]?.trim() || 'es-PE';
  try {
    return new Intl.NumberFormat(locale).format(1.5).includes(',') ? ';' : ',';
  } catch {
    return ',';
  }
}

function cell(value: string): string {
  // Una celda que empieza así se ejecutaría como fórmula al abrirla: el apóstrofo la deja como texto.
  const safe = /^[=+\-@\t\r＝＋－＠]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** CSV con BOM, para que Excel lea las tildes, y líneas CRLF. */
export function toCsv(rows: string[][], separator: ',' | ';'): string {
  return '\uFEFF' + rows.map((row) => row.map(cell).join(separator) + '\r\n').join('');
}
