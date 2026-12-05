import { Ban } from 'lucide-react';
import type { Existencia } from '@/lib/db/existencias';
import { formatearEnUD, formatearNumero, tieneFactor } from '@/lib/domain/formato';
import type { AnalisisRiesgo } from '@/lib/domain/riesgo';
import { estadoStock } from '@/lib/domain/stock';
import { deUnidadesBase } from '@/lib/domain/unidades';
import { textoMarca, type Marca } from '@/lib/domain/marcados';
import type { Categoria } from '@/lib/domain/medicamentos';
import { SelectorCategoria } from '@/components/medicamentos/SelectorCategoria';

interface Props {
  p: Existencia;
  riesgo?: AnalisisRiesgo;
  /** Marcado: no cuenta en las alertas y se muestra el motivo en vez del estado. */
  marca?: Marca;
  alMarcar: () => void;
  /** Sin dato no se muestra el selector (la 772 no maneja categorías). */
  categoria?: Categoria;
}

export function FilaProducto({ p, riesgo, marca, alMarcar, categoria }: Props) {
  const estado = marca ? 'ok' : estadoStock(p);
  const nivel = marca ? undefined : riesgo?.nivel;
  const enUD = (n: number | undefined) => (n === undefined ? '—' : formatearNumero(deUnidadesBase(n, p.ud)));

  return (
    <li className="flex items-start justify-between gap-3 rounded-2xl bg-surface p-3">
      <div className="min-w-0">
        <p className="flex items-center gap-2">
          <span className="font-mono text-sm">{p.codigo}</span>
          <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{p.ud}</span>
          {marca && <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold text-text-muted">Marcado</span>}
          {estado === 'agotado' && (
            <span className="rounded-md bg-critical/15 px-1.5 py-0.5 text-[10px] font-semibold text-critical">Agotado</span>
          )}
          {estado === 'bajo' && (
            <span className="rounded-md bg-low/15 px-1.5 py-0.5 text-[10px] font-semibold text-low">Bajo</span>
          )}
          {nivel === 'critico' && (
            <span className="rounded-md bg-critical/15 px-1.5 py-0.5 text-[10px] font-semibold text-critical">Crítico</span>
          )}
          {nivel === 'riesgo' && (
            <span className="rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">En riesgo</span>
          )}
        </p>
        <p className="truncate text-sm">{p.descripcion}</p>
        <p className="mt-0.5 text-xs text-text-muted">
          Cuota {enUD(p.cuota)} · Mín. {enUD(p.cuotaMinima)}
        </p>
        {marca && <p className="text-xs text-text-muted">{textoMarca(marca)}</p>}
        {!marca && riesgo && riesgo.cobertura !== null && riesgo.nivel !== 'agotado' && (
          <p className="text-xs text-text-muted">
            Alcanza ~{formatearNumero(Math.floor(riesgo.cobertura))} días hábiles · ingreso en {riesgo.diasAlIngreso}
          </p>
        )}
        {categoria && (
          <div className="mt-1">
            <SelectorCategoria codigo={p.codigo} categoria={categoria} />
          </div>
        )}
      </div>
      <div className="shrink-0 text-right">
        <p className={`text-lg font-semibold tabular-nums ${estado === 'agotado' ? 'text-critical' : ''}`}>
          {p.existencia === undefined ? '—' : formatearEnUD(p.existencia, p.ud)}
        </p>
        {p.existencia !== undefined && p.existencia > 0 && tieneFactor(p.ud) && (
          <p className="text-xs text-text-muted tabular-nums">{formatearNumero(p.existencia)} u</p>
        )}
        <button
          type="button"
          aria-label={marca ? `Editar la marca de ${p.codigo}` : `Marcar el código ${p.codigo}`}
          onClick={alMarcar}
          className="ml-auto grid size-11 place-items-center rounded-xl text-text-muted"
        >
          <Ban aria-hidden className="size-4" />
        </button>
      </div>
    </li>
  );
}
