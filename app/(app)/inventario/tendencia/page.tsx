'use client';

import { ArrowLeft, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Pantalla } from '@/components/layout/Pantalla';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth/AuthProvider';
import { leerConsumosHistoricos } from '@/lib/db/consumos';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { coincide } from '@/lib/domain/busqueda';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { formatearNumero } from '@/lib/domain/formato';
import { esMedicamento } from '@/lib/domain/lotes';
import type { ConsumoImportado } from '@/lib/domain/riesgo';
import {
  calcularTendencia,
  DIAS_MINIMOS_PERIODO,
  enUDAlMes,
  ETIQUETA_TENDENCIA,
  notaTendencia,
  ORDEN_TENDENCIA,
  textoCambio,
  UMBRAL_TENDENCIA_INICIAL,
  UMBRALES_TENDENCIA,
  type GrupoTendencia,
  type PeriodoDescartado,
} from '@/lib/domain/tendencia';
import { reporteLineaBase, reporteTendencia, textoTramo } from '@/lib/reports/tendencia';

const PAGINA = 50;

const EXPLICACION: Record<GrupoTendencia, string> = {
  sube: 'Se consume más que antes: revisa que la cuota y el pedido alcancen.',
  baja: 'Se consume menos que antes: vigila que no se venza.',
  nuevo: 'No registraba consumo antes y ahora sí.',
  sinMovimiento: 'Se consumía y en el período reciente no hubo salida.',
  estable: 'El cambio no llega a la diferencia elegida.',
};

const MOTIVO: Record<PeriodoDescartado['motivo'], string> = {
  corto: `dura menos de ${DIAS_MINIMOS_PERIODO} días`,
  traslapado: 'se cruza con otro período y no se pueden separar',
  repetido: 'sus días ya están en otros reportes',
};

export default function TendenciaPantalla() {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');
  // `undefined` = cargando; `null` = no se pudo leer.
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [consumos, setConsumos] = useState<Map<string, ConsumoImportado[]> | null | undefined>(undefined);
  const [umbral, setUmbral] = useState<number>(UMBRAL_TENDENCIA_INICIAL);
  const [grupo, setGrupo] = useState<GrupoTendencia>('sube');
  const [consulta, setConsulta] = useState('');
  const [soloMedicamentos, setSoloMedicamentos] = useState(false);
  const [ocultarBajos, setOcultarBajos] = useState(true);
  const [visibles, setVisibles] = useState(PAGINA);

  useEffect(() => {
    if (!uid || !es771) return;
    // El historial se lee una vez al entrar: son muchas cargas y no cambia mientras se mira.
    let vigente = true;
    leerConsumosHistoricos(uid).then(
      (m) => vigente && setConsumos(m),
      () => vigente && setConsumos(null),
    );
    const baja = suscribirExistencias(uid, setExistencias);
    return () => {
      vigente = false;
      baja();
    };
  }, [uid, es771]);

  const calculado = useMemo(() => (existencias && consumos ? calcularTendencia(existencias, consumos, umbral) : null), [existencias, consumos, umbral]);
  const filtradas = useMemo(
    () =>
      (calculado?.filas ?? []).filter(
        (f) => (!soloMedicamentos || esMedicamento(f.codigo)) && (!ocultarBajos || !f.muyBajo) && coincide(consulta, f.codigo, f.descripcion),
      ),
    [calculado, consulta, soloMedicamentos, ocultarBajos],
  );
  const cuentas = useMemo(() => {
    const c: Record<GrupoTendencia, number> = { sube: 0, baja: 0, nuevo: 0, sinMovimiento: 0, estable: 0 };
    for (const f of filtradas) c[f.grupo]++;
    return c;
  }, [filtradas]);
  const lista = useMemo(() => filtradas.filter((f) => f.grupo === grupo), [filtradas, grupo]);
  const base = useMemo(
    () =>
      (calculado?.base ?? []).filter(
        (f) => (!soloMedicamentos || esMedicamento(f.codigo)) && (!ocultarBajos || !f.muyBajo) && coincide(consulta, f.codigo, f.descripcion),
      ),
    [calculado, consulta, soloMedicamentos, ocultarBajos],
  );

  if (estado.fase !== 'listo' || !uid) return null;
  if (!es771) {
    return (
      <Pantalla titulo="Tendencia de consumo">
        <Card className="text-sm text-text-muted">La tendencia de consumo es del Almacén Local 771.</Card>
      </Pantalla>
    );
  }
  const sesion = estado.sesion;
  const emisor = () => ({ usuario: sesion.nombre, unidad: sesion.unidad ?? '', generadoEn: new Date() });
  const armar = (items: typeof filtradas) => () => reporteTendencia(items, { umbral, tramos: calculado?.tramos ?? [] }, emisor(), hoyCostaRica());
  const reiniciar = () => setVisibles(PAGINA);
  const chip = (activo: boolean) =>
    `min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;
  const alMes = (base: number, ud: string) => formatearNumero(enUDAlMes(base, ud));
  const reciente = calculado?.tramos.at(-1);
  const hayTendencia = calculado !== null && calculado.tramos.length >= 2;

  // La búsqueda y los filtros sirven igual para la línea base y para la tendencia.
  const filtros = (
    <>
      <label className="flex items-center gap-2 rounded-2xl bg-surface-2 px-3">
        <Search aria-hidden className="size-4 text-text-muted" />
        <input
          type="search"
          aria-label="Buscar por código o nombre"
          placeholder="Buscar por código o nombre"
          value={consulta}
          onChange={(e) => { setConsulta(e.target.value); reiniciar(); }}
          className="min-h-11 w-full bg-transparent text-text placeholder:text-text-muted"
        />
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-[#2DD4BF]" checked={soloMedicamentos} onChange={(e) => { setSoloMedicamentos(e.target.checked); reiniciar(); }} />
        Solo medicamentos
      </label>
      <label className="flex min-h-11 items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-[#2DD4BF]" checked={ocultarBajos} onChange={(e) => { setOcultarBajos(e.target.checked); reiniciar(); }} />
        Ocultar consumos muy bajos (menos de 1 UD al mes)
      </label>
    </>
  );
  const verMas = (total: number) =>
    total > visibles && (
      <button type="button" onClick={() => setVisibles((v) => v + PAGINA)} className="min-h-11 rounded-2xl bg-surface-2 text-sm font-semibold">
        Mostrar más ({total - visibles})
      </button>
    );

  return (
    <Pantalla titulo="Tendencia de consumo">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">
        Muestra el consumo medio mensual y, cuando hay un período nuevo, lo compara con el promedio de los anteriores. Funciona mejor subiendo el reporte de consumos de bodega de cada mes.
      </p>

      {consumos === null ? (
        <Card role="alert" className="text-sm text-warning">
          No pude leer el historial de consumos. Revisa tu conexión y vuelve a entrar.
        </Card>
      ) : !calculado ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando el historial…
        </Card>
      ) : (
        <>
          {calculado.tramos.length > 0 && (
            <Card className="flex flex-col gap-1 text-sm">
              {hayTendencia && reciente ? (
                <>
                  <p>
                    <span className="font-semibold">Reciente:</span> {textoTramo(reciente)}
                  </p>
                  <p className="font-semibold">Antes:</p>
                  <ul className="list-disc pl-5 text-text-muted">
                    {calculado.tramos.slice(0, -1).map((t) => (
                      <li key={t.desde}>{textoTramo(t)}</li>
                    ))}
                  </ul>
                </>
              ) : (
                <>
                  <p>
                    <span className="font-semibold">Línea base:</span> {textoTramo(calculado.tramos[0]!)}.
                  </p>
                  <p className="text-text-muted">Es la referencia. La tendencia (si sube o baja) aparece al cargar el consumo de un mes nuevo.</p>
                </>
              )}
              {calculado.descartados.length > 0 && (
                <details className="text-xs text-text-muted">
                  <summary className="flex min-h-11 cursor-pointer items-center">Períodos que no se usan ({calculado.descartados.length})</summary>
                  <ul className="list-disc pl-5">
                    {calculado.descartados.map((d) => (
                      <li key={`${d.desde}_${d.hasta}`}>
                        {d.desde} al {d.hasta}: {MOTIVO[d.motivo]}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </Card>
          )}

          {calculado.tramos.length === 0 ? (
            <Card className="text-sm text-text-muted">
              Aún no hay un período de consumo que sirva (de al menos {DIAS_MINIMOS_PERIODO} días).{' '}
              <Link href="/importar/" className="font-semibold text-accent">
                Importar reportes
              </Link>
              .
            </Card>
          ) : !hayTendencia ? (
            <>
              {filtros}
              <section aria-label="Exportar" className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
                <h2 className="text-sm font-semibold">Consumo medio mensual ({base.length})</h2>
                <BotonesExportar deshabilitado={base.length === 0} armar={() => reporteLineaBase(base, calculado.tramos[0]!, emisor(), hoyCostaRica())} />
              </section>
              {base.length === 0 ? (
                <Card className="text-center text-sm text-text-muted">Ningún producto coincide.</Card>
              ) : (
                <ul className="flex flex-col gap-2">
                  {base.slice(0, visibles).map((f) => {
                    const nota = notaTendencia(f);
                    return (
                      <li key={f.codigo} className="flex flex-col gap-1 rounded-2xl bg-surface p-3">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm">{f.codigo}</span>
                          <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{f.ud}</span>
                        </p>
                        <p className="truncate text-sm">{f.descripcion}</p>
                        <p className="text-sm tabular-nums">
                          Al mes:{' '}
                          <strong>
                            {alMes(f.mensual, f.ud)} {f.ud}
                          </strong>
                        </p>
                        {nota && <p className="text-xs text-warning">{nota}</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
              {verMas(base.length)}
            </>
          ) : (
            <>
              <div className="flex flex-col gap-2 rounded-2xl bg-surface p-4">
                <h2 className="text-sm font-semibold">Sube o baja desde una diferencia de</h2>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Diferencia mínima">
                  {UMBRALES_TENDENCIA.map((u) => (
                    <button key={u} type="button" aria-pressed={umbral === u} onClick={() => { setUmbral(u); reiniciar(); }} className={chip(umbral === u)}>
                      {u} %
                    </button>
                  ))}
                </div>
              </div>

              {filtros}

              <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Tendencia">
                {ORDEN_TENDENCIA.map((g) => (
                  <button key={g} type="button" aria-pressed={grupo === g} onClick={() => { setGrupo(g); reiniciar(); }} className={chip(grupo === g)}>
                    {ETIQUETA_TENDENCIA[g]} ({cuentas[g]})
                  </button>
                ))}
              </div>
              <p className="text-xs text-text-muted">{EXPLICACION[grupo]}</p>

              <section aria-label="Exportar" className="flex flex-col gap-3 rounded-2xl bg-surface p-3">
                <div className="flex flex-col gap-2">
                  <h2 className="text-sm font-semibold">Este grupo ({lista.length})</h2>
                  <BotonesExportar deshabilitado={lista.length === 0} armar={armar(lista)} />
                </div>
                <div className="flex flex-col gap-2">
                  <h2 className="text-sm font-semibold">Todos los grupos ({filtradas.length})</h2>
                  <BotonesExportar deshabilitado={filtradas.length === 0} armar={armar(filtradas)} />
                </div>
              </section>

              {lista.length === 0 ? (
                <Card className="text-center text-sm text-text-muted">No hay productos en este grupo.</Card>
              ) : (
                <ul className="flex flex-col gap-2">
                  {lista.slice(0, visibles).map((f) => {
                    const nota = notaTendencia(f);
                    return (
                      <li key={f.codigo} className="flex flex-col gap-1 rounded-2xl bg-surface p-3">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm">{f.codigo}</span>
                          <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{f.ud}</span>
                          {f.cambio !== null && <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold">{textoCambio(f.cambio)}</span>}
                        </p>
                        <p className="truncate text-sm">{f.descripcion}</p>
                        <p className="text-sm tabular-nums">
                          Al mes: {alMes(f.antes, f.ud)}
                          {' → '}
                          <strong>
                            {alMes(f.reciente, f.ud)} {f.ud}
                          </strong>
                        </p>
                        {nota && <p className="text-xs text-warning">{nota}</p>}
                      </li>
                    );
                  })}
                </ul>
              )}
              {verMas(lista.length)}
            </>
          )}
        </>
      )}
    </Pantalla>
  );
}
