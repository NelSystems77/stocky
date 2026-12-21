'use client';

import { ArrowLeft, Clock } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { Pantalla } from '@/components/layout/Pantalla';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth/AuthProvider';
import { coincide } from '@/lib/domain/busqueda';
import { contarPorUmbral, MESES_EXCESO, MESES_EXCESO_INICIAL, productosConExceso } from '@/lib/domain/exceso';
import { formatearEnUD, formatearNumero } from '@/lib/domain/formato';
import { sinMarcados } from '@/lib/domain/marcados';
import { promediosDeConsumo } from '@/lib/domain/promedioConsumo';
import { useMarcas } from '@/lib/marcados/useMarcas';
import { useRiesgo } from '@/lib/riesgo/useRiesgo';
import { useVencimientos } from '@/lib/vencimientos/useVencimientos';

const PAGINA = 50;

/** Productos con más existencia de la que se gasta en N meses: qué dejar de pedir. Solo 771. */
export default function ExcesoPantalla() {
  const { estado } = useAuth();
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');
  const { existencias, alertas, cargando } = useVencimientos();
  const { consumos, hayConsumos } = useRiesgo(existencias);
  const { marcas } = useMarcas();
  const [meses, setMeses] = useState<number>(MESES_EXCESO_INICIAL);
  const [consulta, setConsulta] = useState('');
  const [visibles, setVisibles] = useState(PAGINA);

  const productos = useMemo(() => {
    const mensuales = promediosDeConsumo(consumos ?? new Map());
    return sinMarcados(existencias, marcas).map((e) => ({ codigo: e.codigo, ud: e.ud, descripcion: e.descripcion, existencia: e.existencia, consumoMensual: mensuales.get(e.codigo)?.mensual ?? null }));
  }, [existencias, consumos, marcas]);
  const conteos = useMemo(() => contarPorUmbral(productos), [productos]);
  // Productos con un lote que no se alcanzará a gastar antes de vencer (A1): el exceso ya es urgente.
  const porVencer = useMemo(() => new Set(alertas.filter((a) => a.a1 !== null).map((a) => a.lote.codigo)), [alertas]);
  const lista = useMemo(() => productosConExceso(productos, meses).filter((l) => coincide(consulta, l.codigo, l.descripcion)), [productos, meses, consulta]);

  if (estado.fase !== 'listo') return null;
  if (!es771) {
    return (
      <Pantalla titulo="Exceso de existencia">
        <Card className="text-sm text-text-muted">El exceso de existencia es del Almacén Local 771.</Card>
      </Pantalla>
    );
  }
  const chip = (activo: boolean) => `min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;

  return (
    <Pantalla titulo="Exceso de existencia">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">
        Productos que tienen más de lo que se gasta en 3, 6 o 12 meses (existencia ÷ consumo mensual, el promedio de los últimos 6 meses cargados). Sirven para decidir qué dejar de pedir o mover antes de que venza. Los marcados y los que no tienen consumo no cuentan.
      </p>

      {cargando || hayConsumos === undefined ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando…
        </Card>
      ) : !hayConsumos || existencias.length === 0 ? (
        <Card className="text-sm text-text-muted">Importa las existencias y los consumos para ver el exceso.</Card>
      ) : (
        <>
          <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Meses de existencia">
            {MESES_EXCESO.map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={meses === m}
                onClick={() => {
                  setMeses(m);
                  setVisibles(PAGINA);
                }}
                className={chip(meses === m)}
              >
                {m} meses o más ({conteos.get(m) ?? 0})
              </button>
            ))}
          </div>
          <input
            type="search"
            inputMode="search"
            aria-label="Buscar por código o nombre"
            placeholder="Buscar por código o nombre"
            value={consulta}
            onChange={(e) => {
              setConsulta(e.target.value);
              setVisibles(PAGINA);
            }}
            className="min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text"
          />

          {lista.length === 0 ? (
            <Card className="text-center text-sm text-text-muted">{consulta.trim() ? 'Ningún producto coincide con la búsqueda.' : `Ningún producto tiene ${meses} meses o más de existencia.`}</Card>
          ) : (
            <ul className="flex flex-col gap-2">
              {lista.slice(0, visibles).map((l) => (
                <li key={l.codigo} className="flex flex-col gap-1 rounded-2xl bg-surface p-3">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm">{l.codigo}</span>
                    <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{l.ud}</span>
                    {porVencer.has(l.codigo) && (
                      <Link href="/inventario/vencimientos/" className="inline-flex items-center gap-1 rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">
                        <Clock aria-hidden className="size-3" />
                        Un lote no se gastará antes de vencer
                      </Link>
                    )}
                  </p>
                  <p className="text-sm">{l.descripcion}</p>
                  <p className="text-xs text-text-muted">
                    Hay <strong className="text-text">{formatearEnUD(l.existencia, l.ud)}</strong> · gasta {formatearEnUD(l.consumoMensual, l.ud)} al mes ·{' '}
                    <strong className="text-text">{formatearNumero(Math.round(l.meses * 10) / 10)} meses</strong> de existencia · pasa {formatearEnUD(l.exceso, l.ud)} de {meses} meses
                  </p>
                </li>
              ))}
            </ul>
          )}
          {lista.length > visibles && (
            <button type="button" onClick={() => setVisibles((v) => v + PAGINA)} className="min-h-11 rounded-2xl bg-surface-2 text-sm font-semibold">
              Mostrar más ({lista.length - visibles})
            </button>
          )}
        </>
      )}
    </Pantalla>
  );
}
