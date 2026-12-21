'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, CheckCircle2, MinusCircle, XCircle } from 'lucide-react';
import { useState } from 'react';
import { VistaPrevia } from '@/components/importar/VistaPrevia';
import { VistaPreviaConsumos } from '@/components/importar/VistaPreviaConsumos';
import { VistaPreviaLotes } from '@/components/importar/VistaPreviaLotes';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import type { ElementoCarga } from '@/lib/pdf/carga';
import { etiquetaArchivo } from '@/lib/pdf/tipoArchivo';

const fecha = (f: string) => format(parseISO(f), "d 'de' MMM yyyy", { locale: es });

/** Una línea con lo esencial de cada archivo. */
function datos(e: ElementoCarga): string {
  if (e.clase === 'ilegible') return '';
  if (e.clase === 'consumos') return `${e.previa.consumos.length} productos · del ${fecha(e.previa.resultado.desde)} al ${fecha(e.previa.resultado.hasta)}`;
  const cuando = e.previa.resultado.fechaReporte ? `reporte del ${fecha(e.previa.resultado.fechaReporte)}` : 'sin fecha: se usa la de hoy';
  if (e.clase === 'lotes') return `${e.previa.lotes.length} lotes · ${cuando}`;
  return `${e.previa.productos.length} productos · ${cuando}`;
}

/** Cuántas cosas pide revisar el archivo, para decidir si abrir el detalle. */
function avisos(e: ElementoCarga): number {
  return e.clase === 'ilegible' ? 0 : e.previa.resultado.advertencias.length;
}

function Detalle({ e }: { e: ElementoCarga }) {
  const [abierto, setAbierto] = useState(false);
  if (e.clase === 'ilegible') return null;
  return (
    <details onToggle={(ev) => setAbierto(ev.currentTarget.open)}>
      <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-accent">Ver el detalle</summary>
      {/* Se dibuja solo al abrirlo: son tablas largas. */}
      {abierto && (
        <div className="mt-2 rounded-2xl bg-bg p-2">
          {e.clase === 'existencias' && (
            <VistaPrevia
              resultado={e.previa.resultado}
              archivo={e.archivo}
              nuevos={e.previa.nuevos}
              sembrar={e.previa.sembrar}
              catalogoDisponible={e.previa.catalogoDisponible}
              bajas={e.previa.bajas}
            />
          )}
          {e.clase === 'consumos' && (
            <VistaPreviaConsumos resultado={e.previa.resultado} archivo={e.archivo} consumos={e.previa.consumos} sinProducto={e.previa.sinProducto} />
          )}
          {e.clase === 'lotes' && (
            <VistaPreviaLotes
              resultado={e.previa.resultado}
              archivo={e.archivo}
              lotes={e.previa.lotes}
              revision={e.previa.revision}
              dudosas={e.previa.dudosas}
              conNombreDeExistencias={e.previa.conNombreDeExistencias}
            />
          )}
        </div>
      )}
    </details>
  );
}

interface Props {
  unidad: string | null;
  elementos: readonly ElementoCarga[];
  alAlternar: (indice: number) => void;
  alCancelar: () => void;
  alGuardar: () => void;
}

/** Revisión de varios reportes juntos: qué se guarda, qué no y por qué; un solo «Guardar». */
export function CargaMultiple({ unidad, elementos, alAlternar, alCancelar, alGuardar }: Props) {
  const [revisado, setRevisado] = useState(false);
  const cuantos = elementos.filter((e) => e.seGuarda).length;
  const conLotes = elementos.some((e) => e.clase === 'lotes' && e.seGuarda);
  const puede = cuantos > 0 && (!conLotes || revisado);

  return (
    <>
      <p className="text-sm text-text-muted">
        Se guardan en este orden: existencias, lotes y consumos. Lo que tenga un problema no se guarda; lo demás sí. Quita la marca a lo que no quieras guardar.
      </p>
      <ul className="flex flex-col gap-2">
        {elementos.map((e) => {
          const Icono = e.seGuarda ? CheckCircle2 : e.bloqueo ? XCircle : MinusCircle;
          return (
            <li key={e.indice}>
              <Card className={`flex flex-col gap-2 ${e.bloqueo ? 'border border-critical/40' : ''}`}>
                <div className="flex items-start gap-3">
                  <Icono aria-hidden className={`mt-0.5 size-5 shrink-0 ${e.seGuarda ? 'text-ok' : e.bloqueo ? 'text-critical' : 'text-text-muted'}`} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{e.tipo ? etiquetaArchivo(e.tipo, unidad) : 'No se pudo leer'}</p>
                    <p className="truncate text-xs text-text-muted">{e.archivo}</p>
                    <p className="text-xs text-text-muted">{datos(e)}</p>
                  </div>
                  {e.clase !== 'ilegible' && (
                    <label className="flex min-h-11 shrink-0 items-center gap-2 text-xs">
                      <input type="checkbox" className="size-5 accent-[#2DD4BF]" checked={e.incluido} onChange={() => alAlternar(e.indice)} />
                      Incluir
                    </label>
                  )}
                </div>
                {e.bloqueo ? (
                  <p role="alert" className="text-sm text-critical">
                    No se guarda. {e.bloqueo}
                  </p>
                ) : !e.incluido ? (
                  <p className="text-sm text-text-muted">No se guardará.</p>
                ) : (
                  avisos(e) > 0 && (
                    <p className="flex items-center gap-2 text-sm text-warning">
                      <AlertTriangle aria-hidden className="size-4 shrink-0" />
                      {avisos(e)} aviso(s): ábrelo y revísalo.
                    </p>
                  )
                )}
                <Detalle e={e} />
              </Card>
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-20 flex flex-col gap-3 rounded-2xl bg-bg/95 p-3 pr-18 lg:bottom-4">
        {conLotes && (
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <input type="checkbox" className="size-5 accent-[#2DD4BF]" checked={revisado} onChange={(e) => setRevisado(e.target.checked)} />
            Revisé los cambios de lotes, las cantidades y las fechas de vencimiento contra el PDF
          </label>
        )}
        <div className="flex gap-3">
          <Button variante="secundario" className="flex-1" onClick={alCancelar}>
            Cancelar
          </Button>
          <Button className="flex-1" disabled={!puede} onClick={alGuardar}>
            {cuantos === 1 ? 'Guardar 1 reporte' : `Guardar ${cuantos} reportes`}
          </Button>
        </div>
      </div>
    </>
  );
}
