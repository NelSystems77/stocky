import { diaSemana } from './calendario';
import { esCodigoValido, normalizarCodigo } from './codigos';
import { normalizarBusqueda } from './busqueda';
import { MOTIVOS_DANADO, validarDanado, type EntradaDanado, type MotivoDanado } from './danados';
import { DIAS_NOMBRE } from './pedidosEnvios';
import { validarPreconteo, type EntregaValida } from './preconteo';
import type { Tarea } from './tareas';
import type { DiaSemana, FechaISO, Recurrencia } from './types';
import { aUnidadesBase, deUnidadesBase } from './unidades';

/**
 * Acciones que Chango puede **proponer** (PRD §8, fase 5). Chango nunca guarda: la persona revisa la propuesta y la
 * confirma en la app, que la guarda con las mismas validaciones de cada pantalla.
 */

export type RepeticionTarea = 'no' | 'diaria' | 'semanal' | 'mensual';
/** `ud`: en la unidad del producto (cientos para `CN`); `sueltas`: unidades una por una. */
export type UnidadDicha = 'sueltas' | 'ud';

export type AccionChango =
  | { tipo: 'crearTarea'; titulo: string; fecha: FechaISO; hora: string | null; repetir: RepeticionTarea; notas: string }
  | { tipo: 'tareaHecha'; tarea: string }
  | { tipo: 'danado'; producto: string; cantidad: number; unidad: UnidadDicha; lote: string; motivo: MotivoDanado; fecha: FechaISO; notas: string }
  | { tipo: 'preconteo'; producto: string; cantidad: number; unidad: UnidadDicha; presentacion: number; fecha: FechaISO; notas: string };

/** Qué acciones admite la cuenta, según sus módulos. */
export interface PermisosAcciones {
  tareas: boolean;
  danados: boolean;
  preconteo: boolean;
}

export const hayAcciones = (p: PermisosAcciones): boolean => p.tareas || p.danados || p.preconteo;

interface Declaracion {
  name: string;
  description: string;
  parameters: { type: 'OBJECT'; properties: Record<string, { type: 'STRING' | 'NUMBER' | 'INTEGER'; description: string; enum?: string[] }>; required: string[] };
}

const texto = (description: string, opciones?: readonly string[]) => ({ type: 'STRING' as const, description, ...(opciones ? { enum: [...opciones] } : {}) });
const numero = (description: string) => ({ type: 'NUMBER' as const, description });

const PRODUCTO = texto('Código del producto (ej. 110-16-0010) si aparece en los datos; si no, su nombre como lo dijo la persona.');
const FECHA_PASADA = texto('Fecha AAAA-MM-DD; omitir si es hoy.');

/** Declaraciones de funciones para Gemini, solo de lo que la cuenta tiene habilitado. */
export function herramientasChango(p: PermisosAcciones): { functionDeclarations: Declaracion[] }[] | undefined {
  const lista: Declaracion[] = [];
  const declarar = (name: string, description: string, properties: Declaracion['parameters']['properties'], required: string[]) =>
    lista.push({ name, description, parameters: { type: 'OBJECT', properties, required } });

  if (p.tareas) {
    declarar(
      'crear_tarea',
      'Proponer una tarea o recordatorio nuevo en la agenda.',
      {
        titulo: texto('Qué hay que hacer, corto.'),
        fecha: texto('Fecha AAAA-MM-DD (la primera, si se repite).'),
        hora: texto('Hora HH:mm de 24 horas; omitir si no la dijo.'),
        repetir: texto('Cada cuánto se repite.', ['no', 'diaria', 'semanal', 'mensual']),
        notas: texto('Detalle adicional, opcional.'),
      },
      ['titulo', 'fecha'],
    );
    declarar('marcar_tarea_hecha', 'Proponer marcar como hecha una tarea de hoy o atrasada.', { tarea: texto('Título de la tarea tal como aparece en los datos.') }, ['tarea']);
  }
  if (p.danados) {
    declarar(
      'registrar_danado',
      'Proponer el registro de producto dañado.',
      {
        producto: PRODUCTO,
        cantidad: numero('Cantidad dañada.'),
        unidad: texto('«sueltas» si habló de unidades, tabletas, frascos…; «ud» si habló en la unidad del producto (cientos).', ['sueltas', 'ud']),
        motivo: texto('Motivo.', MOTIVOS_DANADO),
        lote: texto('Número de lote, si lo dijo.'),
        fecha: FECHA_PASADA,
        notas: texto('Detalle adicional, opcional.'),
      },
      ['producto', 'cantidad', 'motivo'],
    );
  }
  if (p.preconteo) {
    declarar(
      'registrar_preconteo',
      'Proponer el registro de una entrega de producto para preconteo.',
      {
        producto: PRODUCTO,
        cantidad: numero('Cantidad entregada.'),
        unidad: texto('«ud» si habló en la unidad del producto (cientos); «sueltas» si habló de unidades.', ['sueltas', 'ud']),
        presentacion: { type: 'INTEGER', description: 'Unidades por bolsa o paquete (30, 60, 90 u otra).' },
        fecha: FECHA_PASADA,
        notas: texto('Detalle adicional, opcional.'),
      },
      ['producto', 'cantidad', 'presentacion'],
    );
  }
  return lista.length > 0 ? [{ functionDeclarations: lista }] : undefined;
}

export type ResultadoAccion = { ok: true; accion: AccionChango } | { ok: false; error: string };

const cadena = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const positivo = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(',', '.')) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

export function esFechaReal(v: string): boolean {
  const d = new Date(`${v}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

/** `9:00` → `09:00`; `null` si no es una hora. */
export function normalizarHora(v: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${m[1]!.padStart(2, '0')}:${m[2]}`;
}

const falla = (error: string): ResultadoAccion => ({ ok: false, error });

/**
 * Valida lo que devolvió el modelo (no se confía en él). Si falta algo, el mensaje es la pregunta que Chango le hace
 * a la persona para completarlo.
 */
export function interpretarLlamada(nombre: string, args: unknown, hoy: FechaISO, permisos: PermisosAcciones): ResultadoAccion {
  const a = (typeof args === 'object' && args !== null ? args : {}) as Record<string, unknown>;
  const notas = cadena(a['notas'], 500);

  if (nombre === 'crear_tarea' && permisos.tareas) {
    const titulo = cadena(a['titulo'], 200);
    if (!titulo) return falla('¿Qué tarea quieres que cree?');
    const fecha = cadena(a['fecha'], 10) || hoy;
    if (!esFechaReal(fecha)) return falla('¿Para qué fecha es la tarea?');
    if (fecha < hoy) return falla('Esa fecha ya pasó. ¿Para cuándo es la tarea?');
    const dicha = cadena(a['hora'], 5);
    const hora = dicha ? normalizarHora(dicha) : null;
    if (dicha && !hora) return falla('No entendí la hora. ¿A qué hora es?');
    const repetir = (['diaria', 'semanal', 'mensual'] as const).find((r) => r === a['repetir']) ?? 'no';
    return { ok: true, accion: { tipo: 'crearTarea', titulo, fecha, hora, repetir, notas } };
  }

  if (nombre === 'marcar_tarea_hecha' && permisos.tareas) {
    const tarea = cadena(a['tarea'], 200);
    return tarea ? { ok: true, accion: { tipo: 'tareaHecha', tarea } } : falla('¿Cuál tarea ya hiciste?');
  }

  if ((nombre === 'registrar_danado' && permisos.danados) || (nombre === 'registrar_preconteo' && permisos.preconteo)) {
    const producto = cadena(a['producto'], 200);
    if (!producto) return falla('¿De qué producto se trata?');
    const cantidad = positivo(a['cantidad']);
    if (cantidad === null) return falla('¿Qué cantidad es?');
    const fecha = cadena(a['fecha'], 10) || hoy;
    if (!esFechaReal(fecha) || fecha > hoy) return falla('¿En qué fecha fue? No puede ser en el futuro.');

    if (nombre === 'registrar_danado') {
      const motivo = MOTIVOS_DANADO.find((m) => m === a['motivo']);
      if (!motivo) return falla('¿Se quebró, se derramó o fue otro motivo?');
      const unidad: UnidadDicha = a['unidad'] === 'ud' ? 'ud' : 'sueltas';
      return { ok: true, accion: { tipo: 'danado', producto, cantidad, unidad, lote: cadena(a['lote'], 40), motivo, fecha, notas } };
    }
    const presentacion = positivo(a['presentacion']);
    if (presentacion === null || !Number.isInteger(presentacion)) return falla('¿De a cuántas unidades hay que precontarlo (30, 60, 90…)?');
    const unidad: UnidadDicha = a['unidad'] === 'sueltas' ? 'sueltas' : 'ud';
    return { ok: true, accion: { tipo: 'preconteo', producto, cantidad, unidad, presentacion, fecha, notas } };
  }

  return falla('Eso todavía no lo puedo hacer. Puedo crear tareas, marcarlas hechas y registrar dañados o preconteo, según los módulos de tu cuenta.');
}

/** Frase que acompaña a la propuesta: deja claro que aún no se guardó. */
export function describirAccion(a: AccionChango): string {
  const que = {
    crearTarea: () => `crear la tarea «${(a as Extract<AccionChango, { tipo: 'crearTarea' }>).titulo}»`,
    tareaHecha: () => `marcar como hecha «${(a as Extract<AccionChango, { tipo: 'tareaHecha' }>).tarea}»`,
    danado: () => {
      const d = a as Extract<AccionChango, { tipo: 'danado' }>;
      return `registrar dañado: ${d.cantidad} ${d.unidad === 'ud' ? 'UD' : 'unidades'} de ${d.producto}`;
    },
    preconteo: () => {
      const p = a as Extract<AccionChango, { tipo: 'preconteo' }>;
      return `registrar preconteo: ${p.cantidad} ${p.unidad === 'ud' ? 'UD' : 'unidades'} de ${p.producto}, de a ${p.presentacion}`;
    },
  }[a.tipo]();
  return `Te preparé esto: ${que}. Revísalo y confírmalo; todavía no se ha guardado.`;
}

export interface ProductoElegible {
  codigo: string;
  descripcion: string;
  ud: string;
}

const palabrasDe = (t: string) =>
  t
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 3);

/** Las que más palabras comparten con lo dicho, primero. */
function porAfinidad<T>(dicho: string, lista: readonly T[], textoDe: (x: T) => string, max: number): T[] {
  const palabras = palabrasDe(dicho);
  return lista
    .map((x) => {
      const pajar = normalizarBusqueda(textoDe(x));
      return { x, puntos: palabras.filter((p) => pajar.includes(p)).length };
    })
    .filter((c) => c.puntos > 0)
    .sort((a, b) => b.puntos - a.puntos || textoDe(a.x).localeCompare(textoDe(b.x)))
    .slice(0, max)
    .map((c) => c.x);
}

/** Productos que pueden ser lo que la persona nombró: el del código exacto o los más parecidos por nombre. */
export function candidatosProducto<P extends ProductoElegible>(dicho: string, productos: readonly P[], max = 6): P[] {
  const codigo = normalizarCodigo(dicho);
  if (esCodigoValido(codigo)) return productos.filter((p) => p.codigo === codigo);
  return porAfinidad(dicho, productos, (p) => p.descripcion, max);
}

/** Tareas abiertas que pueden ser la nombrada; si ninguna se parece, todas para que la persona elija. */
export function candidatosTarea<T extends { titulo: string }>(dicho: string, abiertas: readonly T[]): T[] {
  const igual = abiertas.filter((t) => normalizarBusqueda(t.titulo) === normalizarBusqueda(dicho));
  if (igual.length > 0) return igual;
  const parecidas = porAfinidad(dicho, abiertas, (t) => t.titulo, 6);
  return parecidas.length > 0 ? parecidas : [...abiertas];
}

export function recurrenciaDe(fecha: FechaISO, repetir: RepeticionTarea): Recurrencia {
  switch (repetir) {
    case 'diaria':
      return { tipo: 'diaria' };
    case 'semanal':
      return { tipo: 'diasSemana', dias: [diaSemana(fecha) as DiaSemana] };
    case 'mensual':
      return { tipo: 'mensual', diaMes: Number(fecha.slice(8)) };
    default:
      return { tipo: 'unica', fecha };
  }
}

/** Cómo se repetirá, en palabras. Las tareas solo ocurren en días laborables. */
export function textoRepeticion(fecha: FechaISO, repetir: RepeticionTarea): string {
  if (repetir === 'diaria') return 'Cada día laborable';
  if (repetir === 'semanal') return `Cada ${DIAS_NOMBRE[diaSemana(fecha)]}`;
  if (repetir === 'mensual') return `Cada día ${Number(fecha.slice(8))} del mes`;
  return 'Una sola vez';
}

export function tareaDeAccion(a: Extract<AccionChango, { tipo: 'crearTarea' }>, id: string): Tarea {
  return {
    id,
    titulo: a.titulo.trim(),
    recurrencia: recurrenciaDe(a.fecha, a.repetir),
    hora: a.hora,
    prioridad: 'media',
    notas: a.notas,
    activa: true,
    desde: a.fecha,
  };
}

export function danadoDeAccion(a: Extract<AccionChango, { tipo: 'danado' }>, producto: ProductoElegible): { ok: true; valor: EntradaDanado } | { ok: false; error: string } {
  return validarDanado({
    fecha: a.fecha,
    codigo: producto.codigo,
    lote: a.lote,
    cantidad: a.unidad === 'ud' ? aUnidadesBase(a.cantidad, producto.ud) : a.cantidad,
    motivo: a.motivo,
    notas: a.notas,
  });
}

export function preconteoDeAccion(a: Extract<AccionChango, { tipo: 'preconteo' }>, producto: ProductoElegible): { ok: true; valor: EntregaValida } | { ok: false; error: string } {
  return validarPreconteo({
    fecha: a.fecha,
    codigo: producto.codigo,
    cantidad: a.unidad === 'ud' ? a.cantidad : deUnidadesBase(a.cantidad, producto.ud),
    ud: producto.ud,
    presentacion: a.presentacion,
    notas: a.notas,
  });
}
