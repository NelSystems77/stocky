'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { PreguntarEntradas } from '@/components/desabastos/PreguntarEntradas';
import { useAccionesDesabasto } from '@/components/desabastos/useAccionesDesabasto';
import { Pantalla } from '@/components/layout/Pantalla';
import { useMarcarCodigo } from '@/components/marcados/useMarcarCodigo';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { suscribirTraslados } from '@/lib/db/traslados';
import { useDesabastos } from '@/lib/desabastos/useDesabastos';
import { coincide } from '@/lib/domain/busqueda';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { desabastosAbiertos, entradasPorRevisar, type Desabasto } from '@/lib/domain/desabastos';
import { formatearEnUD } from '@/lib/domain/formato';
import type { RegistroTraslado } from '@/lib/domain/traslados';
import { aUnidadesBase, deUnidadesBase } from '@/lib/domain/unidades';
import { useMarcas } from '@/lib/marcados/useMarcas';
import { useProductos } from '@/lib/medicamentos/useMedicamentos';

const fecha = (f: string) => format(parseISO(f), "d 'de' MMM yyyy", { locale: es });
const MAX_RESULTADOS = 8;

export default function Desabastos() {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');
  const registros = useDesabastos();
  const [existencias, setExistencias] = useState<Existencia[]>([]);
  const [traslados, setTraslados] = useState<RegistroTraslado[]>([]);
  const [consulta, setConsulta] = useState('');
  const { marcas } = useMarcas();
  const { abrir: fueraDeRotacion, hoja: hojaRotacion } = useMarcarCodigo(marcas);
  const { abrir, levantar, mantener, cambiarCuota, hoja } = useAccionesDesabasto(registros ?? []);

  useEffect(() => {
    if (!uid || !es771) return;
    const bajas = [suscribirExistencias(uid, setExistencias), suscribirTraslados(uid, setTraslados)];
    return () => bajas.forEach((b) => b());
  }, [uid, es771]);

  const productos = useProductos(existencias);
  const porCodigo = useMemo(() => new Map(productos.map((p) => [p.codigo, p])), [productos]);
  const existencia = useMemo(() => new Map(existencias.map((e) => [e.codigo, e])), [existencias]);
  const abiertos = useMemo(() => desabastosAbiertos(registros ?? []), [registros]);
  const cerrados = useMemo(() => (registros ?? []).filter((d) => d.hasta !== null), [registros]);
  const entradas = useMemo(
    () => entradasPorRevisar(registros ?? [], existencias.map((e) => ({ codigo: e.codigo, existencia: e.existencia, fecha: hoyCostaRica(e.actualizadoEn.toDate()) })), traslados),
    [registros, existencias, traslados],
  );
  const resultados = useMemo(
    () => (consulta.trim().length < 2 ? [] : productos.filter((p) => !abiertos.has(p.codigo) && coincide(consulta, p.codigo, p.descripcion)).slice(0, MAX_RESULTADOS)),
    [productos, abiertos, consulta],
  );

  if (estado.fase !== 'listo') return null;
  if (!es771) {
    return (
      <Pantalla titulo="Desabastos">
        <Card className="text-sm text-text-muted">El control de desabastos es del Almacén Local 771.</Card>
      </Pantalla>
    );
  }

  return (
    <Pantalla titulo="Desabastos">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">Productos en 0 porque no se están surtiendo. El Pedido al ALDI les pide la cuota por el factor.</p>

      <PreguntarEntradas entradas={entradas} productos={porCodigo} alLevantar={levantar} alMantener={mantener} />

      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Marcar un producto (código o nombre)
        <input value={consulta} onChange={(e) => setConsulta(e.target.value)} autoComplete="off" className="min-h-11 rounded-2xl bg-surface-2 px-3 text-sm text-text" />
      </label>
      {resultados.length > 0 && (
        <ul className="flex flex-col gap-1">
          {resultados.map((p) => (
            <li key={p.codigo}>
              <button
                type="button"
                onClick={() => {
                  abrir({ codigo: p.codigo, descripcion: p.descripcion, ud: p.ud, cuota: existencia.get(p.codigo)?.cuota });
                  setConsulta('');
                }}
                className="flex min-h-11 w-full flex-col rounded-xl bg-surface-2 px-3 py-1 text-left"
              >
                <span className="font-mono text-xs text-text-muted">
                  {p.codigo} · {p.ud}
                </span>
                <span className="truncate text-sm">{p.descripcion}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <section aria-label="En desabasto" className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">En desabasto ({abiertos.size})</h2>
        {registros === undefined ? (
          <p role="status" className="animate-pulse text-sm text-text-muted">
            Cargando…
          </p>
        ) : abiertos.size === 0 ? (
          <p className="text-sm text-text-muted">No hay productos marcados.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {[...abiertos.values()].map((d) => {
              const p = porCodigo.get(d.codigo);
              const e = existencia.get(d.codigo);
              return (
                <li key={d.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
                  <p>
                    <span className="font-mono text-sm">{d.codigo}</span>
                    <span className="block text-sm">{p?.descripcion ?? 'Producto fuera del último reporte'}</span>
                    <span className="block text-xs text-text-muted">
                      Desde el {fecha(d.desde)} · hay {e?.existencia === undefined ? '—' : formatearEnUD(e.existencia, e.ud)} · cuota de SIFA {e?.cuota ? formatearEnUD(e.cuota, e.ud) : '—'}
                    </span>
                    {d.nota && <span className="block text-xs text-text-muted">{d.nota}</span>}
                  </p>
                  <CuotaAMano key={`${d.id}-${d.cuota}`} d={d} ud={p?.ud ?? ''} alGuardar={(c) => cambiarCuota(d, c)} />
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => levantar(d)} className="min-h-11 rounded-2xl bg-surface-2 px-4 text-sm font-semibold">
                      Levantar la marca
                    </button>
                    <button type="button" onClick={() => fueraDeRotacion({ codigo: d.codigo, descripcion: p?.descripcion ?? '' })} className="min-h-11 rounded-2xl px-3 text-sm text-text-muted">
                      {marcas.has(d.codigo) ? 'Fuera de rotación ✓' : 'Fuera de rotación…'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {cerrados.length > 0 && (
        <details className="rounded-2xl bg-surface p-3 text-sm">
          <summary className="min-h-11 cursor-pointer content-center font-semibold">Historial ({cerrados.length})</summary>
          <ul className="flex flex-col gap-1">
            {cerrados.map((d) => (
              <li key={d.id} className="rounded-xl bg-surface-2 px-3 py-2 text-xs">
                <span className="font-mono">{d.codigo}</span> · {porCodigo.get(d.codigo)?.descripcion ?? ''}
                <span className="block text-text-muted">
                  Del {fecha(d.desde)} al {fecha(d.hasta!)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {hoja}
      {hojaRotacion}
    </Pantalla>
  );
}

/** Cuota escrita a mano, en la UD del producto; se guarda al salir del campo. */
function CuotaAMano({ d, ud, alGuardar }: { d: Desabasto; ud: string; alGuardar: (cuota: number | null) => void }) {
  const guardada = d.cuota === null ? '' : String(deUnidadesBase(d.cuota, ud));
  const [texto, setTexto] = useState(guardada);
  function confirmar() {
    const limpio = texto.trim().replace(',', '.');
    const n = limpio === '' ? null : aUnidadesBase(Number(limpio), ud);
    if (n !== null && !(n > 0)) return setTexto(guardada);
    if (n !== d.cuota) alGuardar(n);
  }
  return (
    <label className="flex items-center gap-2 text-xs text-text-muted">
      Cuota a mano ({ud || 'UD'})
      <input
        inputMode="decimal"
        aria-label={`Cuota a mano de ${d.codigo}`}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className="min-h-11 w-28 rounded-xl bg-surface-2 px-3 text-right text-sm tabular-nums text-text"
      />
    </label>
  );
}
