'use client';

import { ArrowLeft, Search } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Temporadas } from '@/components/cuotas/Temporadas';
import { Pantalla } from '@/components/layout/Pantalla';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth/AuthProvider';
import { leerConsumosHistoricos } from '@/lib/db/consumos';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { suscribirUsuario, type DatosUsuario } from '@/lib/db/usuario';
import { useDesabastos } from '@/lib/desabastos/useDesabastos';
import { coincide } from '@/lib/domain/busqueda';
import { hoyCostaRica } from '@/lib/domain/calendario';
import {
  cambioPorcentual,
  ETIQUETA_CONFIANZA,
  ETIQUETA_GRUPO,
  MARGEN_CUOTA_INICIAL,
  MARGENES_CUOTA,
  notaCuota,
  ORDEN_GRUPOS,
  PENDIENTES_CUOTA,
  PENDIENTES_INICIAL,
  PERIODOS_CUOTA,
  sugerirCuotas,
  UMBRALES_CUOTA,
  type GrupoCuota,
} from '@/lib/domain/cuotas';
import { desabastosAbiertos } from '@/lib/domain/desabastos';
import { cajasAprox } from '@/lib/domain/empaques';
import { formatearNumero } from '@/lib/domain/formato';
import { esMedicamento } from '@/lib/domain/lotes';
import { sinMarcados } from '@/lib/domain/marcados';
import { contarFueraDelPedido, soloAlmacenables } from '@/lib/domain/medicamentos';
import type { ConsumoImportado } from '@/lib/domain/riesgo';
import { deUnidadesBase } from '@/lib/domain/unidades';
import { reporteCuotas } from '@/lib/reports/cuotas';

const PAGINA = 50;

type Filtro = GrupoCuota | 'todos';
type Eleccion = number | 'otro';

/** El mes siguiente (`YYYY-MM`). */
function mesSiguiente(hoy: string): string {
  const [a, m] = hoy.split('-').map(Number) as [number, number];
  return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, '0')}`;
}

export default function CuotasPantalla() {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');
  // `undefined` = cargando.
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [consumos, setConsumos] = useState<Map<string, ConsumoImportado[]> | undefined>(undefined);
  const [datos, setDatos] = useState<DatosUsuario | undefined>(undefined);
  const desabastos = useDesabastos();
  const [periodo, setPeriodo] = useState<Eleccion>(30);
  const [periodoOtro, setPeriodoOtro] = useState('');
  const [margen, setMargen] = useState<number>(MARGEN_CUOTA_INICIAL);
  const [pendientes, setPendientes] = useState<Eleccion>(PENDIENTES_INICIAL);
  const [pendientesOtro, setPendientesOtro] = useState('');
  const [mes, setMes] = useState(() => mesSiguiente(hoyCostaRica()));
  const [umbral, setUmbral] = useState<number>(20);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [consulta, setConsulta] = useState('');
  const [soloMedicamentos, setSoloMedicamentos] = useState(false);
  const [visibles, setVisibles] = useState(PAGINA);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    if (!uid || !es771) return;
    let vivo = true;
    leerConsumosHistoricos(uid).then(
      (c) => vivo && setConsumos(c),
      () => vivo && setFallo(true),
    );
    const bajas = [suscribirExistencias(uid, setExistencias), suscribirUsuario(uid, setDatos)];
    return () => {
      vivo = false;
      bajas.forEach((b) => b());
    };
  }, [uid, es771]);

  const dias = periodo === 'otro' ? Number(periodoOtro) : periodo;
  const mesesPendientes = pendientes === 'otro' ? Number(pendientesOtro.replace(',', '.')) : pendientes;
  const diasValidos = Number.isInteger(dias) && dias >= 1 && dias <= 180;
  const pendientesValidos = Number.isFinite(mesesPendientes) && mesesPendientes >= 0 && mesesPendientes <= 6;
  const mesValido = /^\d{4}-(0[1-9]|1[0-2])$/.test(mes);

  // Compras y Tránsito no llevan sugerencia de cuota; lo marcado tampoco.
  const productos = useMemo(() => (existencias && datos ? soloAlmacenables(sinMarcados(existencias, datos.codigosMarcados), datos.categorias) : []), [existencias, datos]);
  const fuera = useMemo(() => contarFueraDelPedido(existencias ?? [], datos?.categorias ?? new Map()), [existencias, datos]);
  const calculado = useMemo(() => {
    if (!existencias || !consumos || !datos || !desabastos || !diasValidos || !pendientesValidos || !mesValido) return null;
    const abiertos = desabastosAbiertos(desabastos);
    return sugerirCuotas(
      productos.map((p) => ({ ...p, desabasto: abiertos.has(p.codigo) })),
      consumos,
      { dias, margen, pendientes: mesesPendientes, umbral, mes, hoy: hoyCostaRica() },
      { desabastos, temporadas: datos.temporadas },
    );
  }, [existencias, consumos, datos, desabastos, productos, dias, margen, mesesPendientes, umbral, mes, diasValidos, pendientesValidos, mesValido]);

  const filtradas = useMemo(
    () => (calculado?.sugerencias ?? []).filter((s) => (!soloMedicamentos || esMedicamento(s.codigo)) && coincide(consulta, s.codigo, s.descripcion)),
    [calculado, consulta, soloMedicamentos],
  );
  const cuentas = useMemo(() => {
    const c: Record<GrupoCuota, number> = { corta: 0, sinCuota: 0, excesiva: 0, igual: 0, revisar: 0 };
    for (const s of filtradas) c[s.grupo]++;
    return c;
  }, [filtradas]);
  const lista = useMemo(() => (filtro === 'todos' ? filtradas : filtradas.filter((s) => s.grupo === filtro)), [filtradas, filtro]);

  if (estado.fase !== 'listo' || !uid) return null;
  if (!es771) {
    return (
      <Pantalla titulo="Cuotas">
        <Card className="text-sm text-text-muted">La sugerencia de cuotas es del Almacén Local 771.</Card>
      </Pantalla>
    );
  }
  const sesion = estado.sesion;
  const armar = () =>
    reporteCuotas(
      lista,
      { dias, margen, pendientes: mesesPendientes, umbral, mes, mesesDeConsumo: calculado?.mesesDeConsumo ?? 0 },
      { usuario: sesion.nombre, unidad: sesion.unidad ?? '', generadoEn: new Date() },
      hoyCostaRica(),
    );
  const reiniciar = () => setVisibles(PAGINA);
  const chip = (activo: boolean) =>
    `min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;
  const campo = 'min-h-11 w-28 rounded-xl bg-surface-2 px-3 text-sm text-text';
  const enUD = (base: number | null, ud: string) => (base === null ? '—' : formatearNumero(deUnidadesBase(base, ud)));

  return (
    <Pantalla titulo="Cuotas">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">
        La cuota que hace falta según el consumo para cubrir el período que elijas, más las recetas pendientes de lo que está en 0. Stocky solo sugiere: no cambia ninguna cuota.
      </p>

      <section aria-label="Parámetros" className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Período que debe cubrir</h2>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Período">
            {PERIODOS_CUOTA.map((p) => (
              <button key={p.dias} type="button" aria-pressed={periodo === p.dias} onClick={() => { setPeriodo(p.dias); reiniciar(); }} className={chip(periodo === p.dias)}>
                {p.etiqueta}
              </button>
            ))}
            <button type="button" aria-pressed={periodo === 'otro'} onClick={() => setPeriodo('otro')} className={chip(periodo === 'otro')}>
              Otro
            </button>
            {periodo === 'otro' && <input inputMode="numeric" aria-label="Días del período" placeholder="días" value={periodoOtro} onChange={(e) => setPeriodoOtro(e.target.value)} className={campo} />}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Margen de seguridad</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Margen">
            {MARGENES_CUOTA.map((m) => (
              <button key={m} type="button" aria-pressed={margen === m} onClick={() => { setMargen(m); reiniciar(); }} className={chip(margen === m)}>
                × {formatearNumero(m)}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">En 0 o en desabasto, sumar recetas pendientes</h2>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Recetas pendientes">
            {PENDIENTES_CUOTA.map((p) => (
              <button key={p} type="button" aria-pressed={pendientes === p} onClick={() => { setPendientes(p); reiniciar(); }} className={chip(pendientes === p)}>
                {p === 0 ? 'Nada' : p === 1 ? '1 mes' : 'Medio mes'}
              </button>
            ))}
            <button type="button" aria-pressed={pendientes === 'otro'} onClick={() => setPendientes('otro')} className={chip(pendientes === 'otro')}>
              Otro
            </button>
            {pendientes === 'otro' && <input inputMode="decimal" aria-label="Meses de recetas pendientes" placeholder="meses" value={pendientesOtro} onChange={(e) => setPendientesOtro(e.target.value)} className={campo} />}
          </div>
        </div>
        <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          Mes que se quiere cubrir
          <input type="month" value={mes} onChange={(e) => { setMes(e.target.value); reiniciar(); }} className="min-h-11 rounded-xl bg-surface-2 px-3 font-normal text-text" />
        </label>
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Marcar el cambio desde una diferencia con SIFA de</h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Diferencia mínima">
            {UMBRALES_CUOTA.map((u) => (
              <button key={u} type="button" aria-pressed={umbral === u} onClick={() => { setUmbral(u); reiniciar(); }} className={chip(umbral === u)}>
                {u} %
              </button>
            ))}
          </div>
        </div>
        {(!diasValidos || !pendientesValidos || !mesValido) && (
          <p role="alert" className="text-sm text-critical">
            Revisa el período (1 a 180 días), los meses pendientes (0 a 6) y el mes.
          </p>
        )}
      </section>

      <Temporadas temporadas={datos?.temporadas ?? []} productos={productos} />

      {fallo ? (
        <Card className="text-sm text-critical">No se pudieron leer los consumos. Conéctate e inténtalo de nuevo.</Card>
      ) : !calculado ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando…
        </Card>
      ) : existencias?.length === 0 || calculado.mesesDeConsumo === 0 ? (
        <Card className="text-sm text-text-muted">
          Para sugerir cuotas necesitas las existencias y reportes de consumos.{' '}
          <Link href="/importar/" className="font-semibold text-accent">
            Importar reportes
          </Link>
          .
        </Card>
      ) : (
        <>
          {calculado.mesesReales < 12 && (
            <p role="alert" className="rounded-2xl bg-warning/10 p-3 text-sm text-warning">
              Hay {calculado.mesesDeConsumo} mes(es) cargados, {calculado.mesesReales} con su propio reporte mensual (un reporte largo se reparte parejo y no muestra tendencia). Sube en{' '}
              <Link href="/importar/" className="font-semibold underline">
                Importar
              </Link>{' '}
              un reporte de consumos por cada mes anterior (hasta 24): con 6 se ve la tendencia y con 12 o más, la época del año.
            </p>
          )}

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

          <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Grupo">
            <button type="button" aria-pressed={filtro === 'todos'} onClick={() => { setFiltro('todos'); reiniciar(); }} className={chip(filtro === 'todos')}>
              Todos ({filtradas.length})
            </button>
            {ORDEN_GRUPOS.map((g) => (
              <button key={g} type="button" aria-pressed={filtro === g} onClick={() => { setFiltro(g); reiniciar(); }} className={chip(filtro === g)}>
                {ETIQUETA_GRUPO[g]} ({cuentas[g]})
              </button>
            ))}
          </div>
          {fuera.compras + fuera.transito > 0 && (
            <p className="text-xs text-text-muted">
              No entran {fuera.compras} en Compras ni {fuera.transito} en Tránsito.
            </p>
          )}

          <section aria-label="Exportar" className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
            <h2 className="text-sm font-semibold">Exportar lo que se ve ({lista.length})</h2>
            <BotonesExportar deshabilitado={lista.length === 0} armar={armar} />
          </section>

          {lista.length === 0 ? (
            <Card className="text-center text-sm text-text-muted">No hay productos en esta vista.</Card>
          ) : (
            <ul className="flex flex-col gap-2">
              {lista.slice(0, visibles).map((s) => {
                const cambio = cambioPorcentual(s);
                const nota = notaCuota(s);
                const empaque = datos?.empaques.get(s.codigo);
                return (
                  <li key={s.codigo} className="flex flex-col gap-1 rounded-2xl bg-surface p-3">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm">{s.codigo}</span>
                      <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{s.ud}</span>
                      <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold">{ETIQUETA_GRUPO[s.grupo]}</span>
                      {cambio !== null && (
                        <span className="text-[10px] font-semibold tabular-nums">
                          {cambio > 0 ? '+' : ''}
                          {cambio} %
                        </span>
                      )}
                    </p>
                    <p className="truncate text-sm">{s.descripcion}</p>
                    <p className="text-sm tabular-nums">
                      SIFA {s.cuota > 0 ? enUD(s.cuota, s.ud) : '—'}
                      {s.sugerida !== null && (
                        <>
                          {' → '}
                          <strong>
                            {enUD(s.sugerida, s.ud)} {s.ud}
                          </strong>
                          {empaque && <span className="text-xs text-text-muted"> · {cajasAprox(s.sugerida, empaque)}</span>}
                        </>
                      )}
                    </p>
                    <p className="text-xs text-text-muted">
                      Consumo esperado al mes {enUD(s.mensual, s.ud)}
                      {s.pendientes > 0 && ` · incluye ${enUD(s.pendientes, s.ud)} de recetas pendientes`}
                      {s.confianza && ` · ${ETIQUETA_CONFIANZA[s.confianza].toLowerCase()}`}
                    </p>
                    {nota && <p className="text-xs text-warning">{nota}</p>}
                  </li>
                );
              })}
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
