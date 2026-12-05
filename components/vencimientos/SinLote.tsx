import { compararCodigos } from '@/lib/domain/codigos';
import { coincide } from '@/lib/domain/busqueda';
import { formatearEnUD } from '@/lib/domain/formato';
import type { LoteGuardado } from '@/lib/domain/lotes';

interface Props {
  /** Existencia que no está en ningún lote, por código (unidades base). */
  sinLote: ReadonlyMap<string, number>;
  lotes: readonly LoteGuardado[];
  consulta: string;
}

/** Lo que las existencias tienen de más sobre los lotes, hasta que se cargue un reporte de lotes nuevo. */
export function SinLote({ sinLote, lotes, consulta }: Props) {
  const productos = new Map(lotes.map((l) => [l.codigo, l]));
  const filas = [...sinLote]
    .flatMap(([codigo, cantidad]) => {
      const p = productos.get(codigo);
      return p && coincide(consulta, codigo, p.descripcion) ? [{ codigo, cantidad, ud: p.ud, descripcion: p.descripcion }] : [];
    })
    .sort((a, b) => compararCodigos(a.codigo, b.codigo));
  if (filas.length === 0) return null;
  return (
    <details className="rounded-2xl bg-surface p-3 text-sm">
      <summary className="flex min-h-11 cursor-pointer items-center text-warning">Sin lote asignado: {filas.length === 1 ? '1 producto' : `${filas.length} productos`}</summary>
      <p className="pb-2 text-xs text-text-muted">
        Las existencias tienen más de lo que suman los lotes (¿un ingreso?). Se asigna al cargar el reporte de lotes; mientras, no se sabe cuándo vence.
      </p>
      <ul className="flex flex-col gap-2">
        {filas.map((f) => (
          <li key={f.codigo} className="rounded-2xl bg-surface-2 p-3">
            <p>{f.descripcion}</p>
            <p className="flex flex-wrap justify-between gap-2 text-xs text-text-muted">
              <span className="font-mono">{f.codigo}</span>
              <span className="text-text">Sin lote: {formatearEnUD(f.cantidad, f.ud)}</span>
            </p>
          </li>
        ))}
      </ul>
    </details>
  );
}
