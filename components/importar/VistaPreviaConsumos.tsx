import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, FileCheck2 } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { formatearNumero } from '@/lib/domain/formato';
import type { ResultadoConsumos } from '@/lib/pdf/consumos';

const MUESTRA = 10;
const SIN_PRODUCTO_MUESTRA = 15;

const fecha = (f: string) => format(parseISO(f), "d 'de' MMM yyyy", { locale: es });

interface Props {
  resultado: ResultadoConsumos;
  archivo: string;
  consumos: readonly { codigo: string; ud: string; descripcion: string }[];
  sinProducto: ResultadoConsumos['filas'];
}

/** Lo que la persona revisa antes de guardar los consumos: período, avisos y las filas con la UD que se les asignó. */
export function VistaPreviaConsumos({ resultado, archivo, consumos, sinProducto }: Props) {
  const despacho = [resultado.despacho.codigo, resultado.despacho.nombre].filter(Boolean).join(' ');
  const porCodigo = new Map(resultado.filas.map((f) => [f.codigo, f]));
  // Las de mayor consumo primero: son las más fáciles de comprobar contra el PDF.
  const mayores = consumos
    .flatMap((c) => {
      const f = porCodigo.get(c.codigo);
      return f ? [{ ...c, despachado: f.despachado, promedio: f.promedio }] : [];
    })
    .toSorted((a, b) => b.despachado - a.despachado)
    .slice(0, MUESTRA);

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-2">
        <p className="flex items-center gap-2 font-semibold">
          <FileCheck2 aria-hidden className="size-5 text-ok" />
          {resultado.fuente === 'productos' ? 'Productos por consumo' : 'Consumos de bodega'}
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-text-muted">Archivo</dt>
          <dd className="truncate">{archivo}</dd>
          <dt className="text-text-muted">Despacho</dt>
          <dd>{despacho || '—'}</dd>
          <dt className="text-text-muted">Período</dt>
          <dd>
            {fecha(resultado.desde)} al {fecha(resultado.hasta)}
          </dd>
          <dt className="text-text-muted">Productos leídos</dt>
          <dd>{resultado.filas.length}</dd>
          <dt className="text-text-muted">Se guardan</dt>
          <dd>{consumos.length}</dd>
        </dl>
        <p className="text-xs text-text-muted">Solo se guardan consumos: las existencias no cambian. Cargar otra vez el mismo período reemplaza el anterior.</p>
      </Card>

      {(resultado.advertencias.length > 0 || sinProducto.length > 0) && (
        <Card className="flex flex-col gap-2 border border-warning/30">
          <p className="flex items-center gap-2 font-semibold text-warning">
            <AlertTriangle aria-hidden className="size-5" />
            Revisa antes de guardar
          </p>
          <ul className="list-disc pl-5 text-sm text-text-muted">
            {resultado.advertencias.map((a) => (
              <li key={a}>{a}</li>
            ))}
            {sinProducto.length > 0 && (
              <li>
                {sinProducto.length} producto(s) no están en las existencias y no se guardan (falta su UD): {sinProducto.slice(0, SIN_PRODUCTO_MUESTRA).map((f) => f.codigo).join(', ')}
                {sinProducto.length > SIN_PRODUCTO_MUESTRA ? '…' : ''}.
              </li>
            )}
          </ul>
        </Card>
      )}

      {mayores.length > 0 && (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <caption className="p-4 pb-2 text-left text-xs text-text-muted">Los {mayores.length} de mayor consumo (en la UD {resultado.fuente === 'productos' ? 'del reporte' : 'de las existencias'}): compruébalos contra el PDF</caption>
            <thead className="text-xs text-text-muted">
              <tr>
                <th className="px-4 py-2 font-medium">Código</th>
                <th className="px-2 py-2 font-medium">UD</th>
                <th className="px-2 py-2 font-medium">Descripción</th>
                <th className="px-2 py-2 text-right font-medium">{resultado.fuente === 'productos' ? 'Unidades' : 'Despachado'}</th>
                {resultado.fuente !== 'productos' && <th className="px-2 py-2 text-right font-medium">Promedio</th>}
              </tr>
            </thead>
            <tbody>
              {mayores.map((f) => (
                <tr key={f.codigo} className="border-t border-white/5">
                  <td className="px-4 py-2 font-mono whitespace-nowrap">{f.codigo}</td>
                  <td className="px-2 py-2">{f.ud}</td>
                  <td className="max-w-48 truncate px-2 py-2">{f.descripcion}</td>
                  <td className="px-2 py-2 text-right tabular-nums">{formatearNumero(f.despachado)}</td>
                  {f.promedio !== undefined && <td className="px-2 py-2 text-right tabular-nums">{formatearNumero(f.promedio)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
