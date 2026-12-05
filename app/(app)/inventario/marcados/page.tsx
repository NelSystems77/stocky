'use client';

import { compararCodigos } from '@/lib/domain/codigos';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, Pencil, Search, Undo2 } from 'lucide-react';
import Link from 'next/link';
import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useMarcarCodigo } from '@/components/marcados/useMarcarCodigo';
import { Pantalla } from '@/components/layout/Pantalla';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { coincide } from '@/lib/domain/busqueda';
import { formatearEnUD } from '@/lib/domain/formato';
import { avisosDeMarcas, textoMarca } from '@/lib/domain/marcados';
import { useMarcas } from '@/lib/marcados/useMarcas';
import { useRiesgo } from '@/lib/riesgo/useRiesgo';

const MAX_RESULTADOS = 8;
const fecha = (f: string) => format(parseISO(f), "d 'de' MMM yyyy", { locale: es });

export default function CodigosMarcados() {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [consulta, setConsulta] = useState('');
  const buscar = useDeferredValue(consulta);
  const { marcas, cargando } = useMarcas();
  const { consumos } = useRiesgo(existencias);
  const { abrir, quitar, hoja } = useMarcarCodigo(marcas);

  useEffect(() => {
    if (!uid) return;
    return suscribirExistencias(uid, setExistencias);
  }, [uid]);

  const porCodigo = useMemo(() => new Map((existencias ?? []).map((e) => [e.codigo, e])), [existencias]);
  const avisos = useMemo(() => new Map(avisosDeMarcas(marcas, existencias ?? [], consumos).map((a) => [a.marca.codigo, a])), [marcas, existencias, consumos]);
  // Primero los que reaparecieron: son los que piden una decisión.
  const lista = useMemo(
    () => [...marcas.values()].sort((a, b) => Number(avisos.has(b.codigo)) - Number(avisos.has(a.codigo)) || compararCodigos(a.codigo, b.codigo)),
    [marcas, avisos],
  );
  const resultados = useMemo(() => {
    if (buscar.trim().length < 2) return [];
    return (existencias ?? []).filter((p) => !marcas.has(p.codigo) && coincide(buscar, p.codigo, p.descripcion)).slice(0, MAX_RESULTADOS);
  }, [existencias, marcas, buscar]);

  if (!uid) return null;
  const nombre = (codigo: string) => porCodigo.get(codigo)?.descripcion ?? 'Producto fuera del último reporte';

  return (
    <Pantalla titulo="Códigos marcados">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">
        Códigos que ya no rotan o se reemplazaron. No cuentan en agotados, bajos, riesgo, pedido al ALDI, cuotas ni Chango; siguen en el inventario, en Vencimientos y en el conteo físico.
      </p>

      <section aria-label="Marcar un código" className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
        <label className="flex items-center gap-2 rounded-2xl bg-surface-2 px-3">
          <Search aria-hidden className="size-4 text-text-muted" />
          <input
            type="search"
            aria-label="Buscar un producto para marcar"
            placeholder="Buscar un producto para marcar"
            value={consulta}
            onChange={(e) => setConsulta(e.target.value)}
            className="min-h-11 w-full bg-transparent text-text placeholder:text-text-muted"
          />
        </label>
        {resultados.length > 0 && (
          <ul className="flex flex-col gap-1">
            {resultados.map((p) => (
              <li key={p.codigo}>
                <button
                  type="button"
                  onClick={() => {
                    abrir(p);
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
      </section>

      {cargando ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando…
        </Card>
      ) : lista.length === 0 ? (
        <Card className="text-center text-sm text-text-muted">No hay códigos marcados.</Card>
      ) : (
        <section aria-label="Marcados" className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">
            Marcados ({lista.length}){avisos.size > 0 && ` · ${avisos.size} para revisar`}
          </h2>
          <ul className="flex flex-col gap-2">
            {lista.map((m) => {
              const aviso = avisos.get(m.codigo);
              const p = porCodigo.get(m.codigo);
              return (
                <li key={m.codigo} className={`flex flex-col gap-1 rounded-2xl bg-surface p-3 ${aviso ? 'border border-warning/40' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-sm">{m.codigo}</p>
                      <p className="truncate text-sm">{nombre(m.codigo)}</p>
                    </div>
                    <div className="flex shrink-0">
                      <button type="button" aria-label={`Editar la marca de ${m.codigo}`} onClick={() => abrir({ codigo: m.codigo, descripcion: nombre(m.codigo) })} className="grid size-11 place-items-center rounded-xl text-text-muted">
                        <Pencil aria-hidden className="size-4" />
                      </button>
                      <button type="button" aria-label={`Quitar la marca de ${m.codigo}`} onClick={() => quitar(m)} className="grid size-11 place-items-center rounded-xl text-text-muted">
                        <Undo2 aria-hidden className="size-4" />
                      </button>
                    </div>
                  </div>
                  <p className="text-sm">{textoMarca(m)}</p>
                  {m.nota && m.motivo !== 'otro' && <p className="text-xs text-text-muted">{m.nota}</p>}
                  <p className="text-xs text-text-muted">Marcado el {fecha(m.fecha)}</p>
                  {aviso && (
                    <p className="text-xs font-semibold text-warning">
                      Revisa:{aviso.existencia !== null && p ? ` tiene existencia (${formatearEnUD(aviso.existencia, p.ud)}).` : ''}
                      {aviso.consumo ? ' Registra consumo después de marcarlo.' : ''}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {hoja}
    </Pantalla>
  );
}
