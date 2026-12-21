import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import Link from 'next/link';
import { Card } from '@/components/ui/Card';
import type { ResumenAbastecimiento } from '@/lib/domain/abastecimiento';
import { formatearNumero } from '@/lib/domain/formato';
import type { FechaISO } from '@/lib/domain/types';

interface Props {
  resumen: ResumenAbastecimiento;
  /** Cambio en puntos contra el reporte anterior; `null` si no hay con qué comparar. */
  cambio: number | null;
  /** Fecha del reporte anterior con el que se compara. */
  desde: FechaISO | null;
  /** Fecha del reporte de existencias en uso. */
  reporte: FechaISO;
  /** Productos sin cuota en SIFA (no cuentan). */
  sinCuota: number;
}

const dia = (f: FechaISO) => format(parseISO(f), 'd MMM', { locale: es });

/** Qué tan lleno está el almacén respecto a su cuota de SIFA, y cuántos productos hay en cada nivel. */
export function TarjetaAbastecimiento({ resumen: r, cambio, desde, reporte, sinCuota }: Props) {
  const niveles = [
    { etiqueta: 'En 0', n: r.enCero, color: 'bg-critical' },
    { etiqueta: 'Bajo la mínima', n: r.bajoMinima, color: 'bg-warning' },
    { etiqueta: 'Entre la mínima y la cuota', n: r.entreMinimaYCuota, color: 'bg-low' },
    { etiqueta: 'En la cuota o sobre ella', n: r.enOSobreCuota, color: 'bg-ok' },
  ];
  return (
    <Card aria-label="Abastecimiento" className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold">Abastecimiento</h2>
        <Link href="/inventario/agotados/" className="inline-flex min-h-11 items-center text-xs text-accent">
          Ver agotados
        </Link>
      </div>
      <div className="-mt-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-3xl font-semibold tabular-nums">{formatearNumero(r.porcentaje)} %</span>
        <span className="text-xs text-text-muted">
          {cambio === null || desde === null
            ? 'Sin reporte anterior con que comparar'
            : cambio === 0
              ? `Igual que el ${dia(desde)}`
              : `${cambio > 0 ? '+' : '−'}${formatearNumero(Math.abs(cambio))} puntos desde el ${dia(desde)}`}
        </span>
      </div>
      <div role="img" aria-label={niveles.map((x) => `${x.etiqueta}: ${x.n}`).join('. ')} className="flex h-2 overflow-hidden rounded-full bg-surface-2">
        {niveles.map((x) => (x.n > 0 ? <span key={x.etiqueta} className={x.color} style={{ width: `${(x.n / r.conCuota) * 100}%` }} /> : null))}
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        {niveles.map((x) => (
          <li key={x.etiqueta} className="flex items-center gap-2">
            <span aria-hidden className={`size-2 shrink-0 rounded-full ${x.color}`} />
            <span className="min-w-0 text-text-muted">{x.etiqueta}</span>
            <span className="ml-auto font-semibold tabular-nums">{r.conCuota > 0 ? `${x.n}` : ''}</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] leading-snug text-text-muted">
        Promedio de existencia ÷ cuota de {r.conCuota} productos con cuota (cada uno con tope de 100 %), según el reporte del {dia(reporte)}.
        {sinCuota > 0 ? ` ${sinCuota} sin cuota no cuentan.` : ''}
      </p>
    </Card>
  );
}
