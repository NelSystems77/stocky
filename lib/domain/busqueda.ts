/** Minúsculas, sin tildes ni guiones/espacios: `110-16-0010` y `110160010` se buscan igual. */
export function normalizarBusqueda(texto: string): string {
  return sinTildes(texto).replace(GUIONES_Y_ESPACIOS, '');
}

const GUIONES = '-‐‑‒–—―−';
const GUIONES_Y_ESPACIOS = new RegExp(`[${GUIONES}\\s]+`, 'g');
const SEPARADORES = new RegExp(`[\\s${GUIONES}/.,;:()]+`);

const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Palabras de la descripción, sin tildes ni signos. */
function palabrasDe(texto: string): string[] {
  return sinTildes(texto).split(SEPARADORES).filter(Boolean);
}

/**
 * Una palabra de la consulta lista para comparar. Un código de SAP (`M110010880`) pierde su «M», y los guiones (también
 * los largos que salen al copiar de un PDF) se quitan. `soloCodigo`: parece un código (5 dígitos o más), así que no se
 * busca en la descripción.
 */
function leerPalabra(palabra: string): { texto: string; numerica: boolean; soloCodigo: boolean } {
  let texto = sinTildes(palabra).replace(GUIONES_Y_ESPACIOS, '');
  if (/^m\d{6,}$/.test(texto)) texto = texto.slice(1);
  const numerica = /^\d+$/.test(texto);
  return { texto, numerica, soloCodigo: numerica && texto.length >= 5 };
}

/**
 * Qué tan bien coincide un producto con la consulta: `0` si no coincide; si no, mayor es mejor. Todas las palabras deben
 * aparecer, cada una en el código o en la descripción (nunca a caballo entre las dos). Un número largo se busca solo en
 * el código; si la consulta trae letras, los números cortos (`500` de «500 MG») se buscan solo en la descripción.
 * Orden: código igual > código que empieza > termina en esos dígitos > código que contiene > palabra de la descripción
 * que empieza > descripción que contiene (también en singular: «tabletas» encuentra «TABLETA»).
 */
export function puntaje(consulta: string, codigo: string, descripcion: string): number {
  const palabras = consulta.split(/\s+/).filter(Boolean).map(leerPalabra).filter((p) => p.texto !== '');
  if (palabras.length === 0) return 1;
  const conLetras = palabras.some((p) => !p.numerica);
  const cod = normalizarBusqueda(codigo);
  const desc = normalizarBusqueda(descripcion);
  const enDescripcion = palabrasDe(descripcion);
  let total = 0;
  for (const p of palabras) {
    let mejor = 0;
    if (p.numerica && !(conLetras && !p.soloCodigo)) {
      if (cod === p.texto) mejor = 1000;
      else if (cod.startsWith(p.texto)) mejor = 600;
      else if (cod.endsWith(p.texto)) mejor = 500;
      else if (cod.includes(p.texto)) mejor = 300;
    } else if (!p.numerica) {
      // El código de un producto sin guiones o con letras (medicamentos a mano) también se encuentra.
      if (cod === p.texto) mejor = 1000;
      else if (cod.startsWith(p.texto)) mejor = 600;
    }
    if (mejor === 0 && !p.soloCodigo) {
      const variantes = p.texto.length > 4 && p.texto.endsWith('s') ? [p.texto, p.texto.slice(0, -1)] : [p.texto];
      for (const v of variantes) {
        if (enDescripcion.some((w) => w.startsWith(v))) mejor = Math.max(mejor, 200);
        else if (desc.includes(v)) mejor = Math.max(mejor, 100);
      }
    }
    if (mejor === 0) return 0;
    total += mejor;
  }
  return total;
}

/** Todas las palabras de la consulta deben aparecer en el código o en la descripción. */
export function coincide(consulta: string, codigo: string, descripcion: string): boolean {
  return puntaje(consulta, codigo, descripcion) > 0;
}

/**
 * Los productos que coinciden, los más parecidos primero (a igual parecido, en el orden de la lista), y como mucho
 * `max`. Para listas cortas de resultados: así el producto buscado no queda fuera del corte.
 */
export function mejoresCoincidencias<T>(consulta: string, lista: readonly T[], datos: (x: T) => { codigo: string; descripcion: string }, max: number): T[] {
  return lista
    .map((x, i) => {
      const { codigo, descripcion } = datos(x);
      return { x, i, p: puntaje(consulta, codigo, descripcion) };
    })
    .filter((r) => r.p > 0)
    .sort((a, b) => b.p - a.p || a.i - b.i)
    .slice(0, max)
    .map((r) => r.x);
}
