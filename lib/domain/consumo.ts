import { aUnidadesBase, TABLA_UD_INICIAL, type TablaUD } from './unidades';

/**
 * Convierte a unidades base. La cantidad viene en la UD del reporte si la trae (productos por consumo); el de bodega no
 * la trae y se toma de las existencias: lo que no esté en ellas se devuelve aparte (no se adivina su UD).
 */
export function consumosEnBase<F extends { codigo: string; despachado: number; ud?: string | undefined; descripcion?: string | undefined }>(
  filas: readonly F[],
  productos: readonly { codigo: string; ud: string; descripcion: string }[],
  tabla: TablaUD = TABLA_UD_INICIAL,
): { consumos: { codigo: string; ud: string; descripcion: string; cantidad: number }[]; sinProducto: F[] } {
  const porCodigo = new Map(productos.map((p) => [p.codigo, p]));
  const consumos: { codigo: string; ud: string; descripcion: string; cantidad: number }[] = [];
  const sinProducto: F[] = [];
  for (const f of filas) {
    const p = porCodigo.get(f.codigo);
    const ud = f.ud ?? p?.ud;
    if (ud === undefined) sinProducto.push(f);
    else consumos.push({ codigo: f.codigo, ud, descripcion: p?.descripcion ?? f.descripcion ?? '', cantidad: aUnidadesBase(f.despachado, ud, tabla) });
  }
  return { consumos, sinProducto };
}

/** Consumo diario = consumo del período ÷ días hábiles. `null` si el período no tiene días hábiles. */
export function consumoDiario(cantidad: number, diasHabiles: number): number | null {
  if (!Number.isFinite(cantidad) || !(diasHabiles > 0)) return null;
  return cantidad / diasHabiles;
}

/** Cobertura (días hábiles) = existencia en unidades ÷ consumo diario. `null` sin consumo: nunca se divide entre cero. */
export function cobertura(existencia: number, consumoDiarioProm: number | null): number | null {
  if (consumoDiarioProm === null || !(consumoDiarioProm > 0)) return null;
  return existencia / consumoDiarioProm;
}
