/**
 * Abastecimiento (2026-12-20): qué tan lleno está el almacén respecto a su cuota de SIFA.
 *
 * Por producto con cuota: `existencia ÷ cuota`, con tope de 100 % (lo que pasa de la cuota no compensa a otro que falta).
 * El abastecimiento es el promedio de esos porcentajes: todos los productos pesan igual, sea cual sea su UD. Los productos
 * sin cuota no cuentan. Es una referencia de gestión, no una regla de pedido: Stocky no cambia ninguna cuota.
 *
 * Niveles: 0 en 0 · 1 bajo la cuota mínima · 2 entre la mínima y la cuota · 3 en la cuota o sobre ella.
 */

export type NivelAbastecimiento = 0 | 1 | 2 | 3;

/** `[porcentaje de la cuota en milésimas (0–1000), nivel]`. */
export type ItemAbastecimiento = readonly [number, NivelAbastecimiento];

/** Foto compacta por código: se guarda con cada reporte de existencias para comparar con el siguiente. */
export type FotoAbastecimiento = Readonly<Record<string, ItemAbastecimiento>>;

export interface ProductoAbastecimiento {
  codigo: string;
  /** Unidades base. */
  cuota?: number | undefined;
  cuotaMinima?: number | undefined;
  existencia?: number | undefined;
}

/** La foto de los productos con cuota y existencia conocidas. */
export function fotoAbastecimiento(productos: readonly ProductoAbastecimiento[]): FotoAbastecimiento {
  const foto: Record<string, ItemAbastecimiento> = {};
  for (const p of productos) {
    const { cuota, existencia } = p;
    if (cuota === undefined || !(cuota > 0) || existencia === undefined || !Number.isFinite(existencia)) continue;
    const minima = p.cuotaMinima !== undefined && p.cuotaMinima > 0 ? p.cuotaMinima : 0;
    const nivel: NivelAbastecimiento = existencia <= 0 ? 0 : minima > 0 && existencia < minima ? 1 : existencia < cuota ? 2 : 3;
    foto[p.codigo] = [Math.round(Math.min(1, Math.max(0, existencia / cuota)) * 1000), nivel];
  }
  return foto;
}

export interface ResumenAbastecimiento {
  conCuota: number;
  enCero: number;
  bajoMinima: number;
  entreMinimaYCuota: number;
  enOSobreCuota: number;
  /** 0 a 100, con un decimal. */
  porcentaje: number;
}

/** Resume una foto sin los códigos `excluir` (productos marcados que ya no rotan). `null` si no queda ninguno con cuota. */
export function resumirAbastecimiento(foto: FotoAbastecimiento, excluir?: ReadonlySet<string>): ResumenAbastecimiento | null {
  const r = { conCuota: 0, enCero: 0, bajoMinima: 0, entreMinimaYCuota: 0, enOSobreCuota: 0 };
  let suma = 0;
  for (const [codigo, [milesimas, nivel]] of Object.entries(foto)) {
    if (excluir?.has(codigo)) continue;
    r.conCuota++;
    suma += milesimas;
    if (nivel === 0) r.enCero++;
    else if (nivel === 1) r.bajoMinima++;
    else if (nivel === 2) r.entreMinimaYCuota++;
    else r.enOSobreCuota++;
  }
  if (r.conCuota === 0) return null;
  return { ...r, porcentaje: Math.round(suma / r.conCuota) / 10 };
}

/** Cambio en puntos porcentuales (un decimal); `null` si falta alguno de los dos. */
export function cambioAbastecimiento(actual: ResumenAbastecimiento | null, previo: ResumenAbastecimiento | null): number | null {
  if (!actual || !previo) return null;
  return Math.round((actual.porcentaje - previo.porcentaje) * 10) / 10;
}

/** Valida lo leído de Firestore: ignora lo que no tenga la forma `[número, 0–3]`. */
export function normalizarFotoAbastecimiento(valor: unknown): FotoAbastecimiento | undefined {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return undefined;
  const foto: Record<string, ItemAbastecimiento> = {};
  for (const [codigo, v] of Object.entries(valor as Record<string, unknown>)) {
    if (!Array.isArray(v) || v.length !== 2) continue;
    const [m, n] = v as unknown[];
    if (typeof m !== 'number' || !Number.isFinite(m) || m < 0 || m > 1000) continue;
    if (n !== 0 && n !== 1 && n !== 2 && n !== 3) continue;
    foto[codigo] = [m, n];
  }
  return Object.keys(foto).length > 0 ? foto : undefined;
}

export interface ImportacionConFoto {
  tipoReporte: string;
  fechaReporte: Date;
  abastecimiento?: FotoAbastecimiento | undefined;
}

/**
 * La foto del reporte de existencias anterior al actual: la más reciente (de `recientes`, de la más nueva a la más vieja)
 * que sea de existencias, tenga foto y sea de un día anterior. `null` si no hay: los reportes cargados antes de que
 * existiera el indicador no la traen.
 */
export function fotoPrevia<T extends ImportacionConFoto>(recientes: readonly T[], fechaActual: Date): T | null {
  const dia = (d: Date) => Math.floor(d.getTime() / 86_400_000);
  return recientes.find((i) => i.tipoReporte === 'existenciasDespacho' && i.abastecimiento !== undefined && dia(i.fechaReporte) < dia(fechaActual)) ?? null;
}
