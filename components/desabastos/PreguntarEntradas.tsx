'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { Button } from '@/components/ui/Button';
import type { Desabasto, EntradaDetectada } from '@/lib/domain/desabastos';
import { formatearEnUD } from '@/lib/domain/formato';

interface Props {
  entradas: readonly EntradaDetectada[];
  productos: ReadonlyMap<string, { descripcion: string; ud: string }>;
  alLevantar: (d: Desabasto) => void;
  alMantener: (d: Desabasto, fecha: string) => void;
}

/** Pregunta, por cada marcado al que le entró producto, si se levanta el desabasto. */
export function PreguntarEntradas({ entradas, productos, alLevantar, alMantener }: Props) {
  if (entradas.length === 0) return null;
  return (
    <section aria-label="Desabastos con entrada" className="flex flex-col gap-2 rounded-2xl border border-info/50 bg-info/10 p-3">
      <p className="text-sm font-semibold">Entró producto marcado en desabasto. ¿Levanto la marca? ({entradas.length})</p>
      <ul className="flex flex-col gap-2">
        {entradas.map(({ desabasto: d, fecha, existencia }) => {
          const p = productos.get(d.codigo);
          return (
            <li key={d.id} className="flex flex-col gap-2 rounded-xl bg-surface px-3 py-2">
              <p className="text-sm">
                <span className="font-mono">{d.codigo}</span> · {p?.descripcion ?? 'Producto fuera del último reporte'}
                <span className="block text-xs text-text-muted">
                  {existencia === null ? 'Traslado recibido' : `Hay ${formatearEnUD(existencia, p?.ud ?? '')}`} al {format(parseISO(fecha), "d 'de' MMM", { locale: es })}
                </span>
              </p>
              <div className="flex gap-2">
                <Button type="button" onClick={() => alLevantar(d)}>
                  Levantar
                </Button>
                <Button type="button" variante="secundario" onClick={() => alMantener(d, fecha)}>
                  Mantener
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
