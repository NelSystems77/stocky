'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, RefreshCw, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Pantalla } from '@/components/layout/Pantalla';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { borrarPedidoEnviado, guardarPedidoEnviado, suscribirPedidosEnviados, type PedidoEnviado } from '@/lib/db/pedidosEnviados';
import { suscribirTraslados } from '@/lib/db/traslados';
import { suscribirUsuario, type DatosUsuario } from '@/lib/db/usuario';
import { useDesabastos } from '@/lib/desabastos/useDesabastos';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { desabastosAbiertos } from '@/lib/domain/desabastos';
import { cajasAprox } from '@/lib/domain/empaques';
import { formatearNumero } from '@/lib/domain/formato';
import { sinMarcados } from '@/lib/domain/marcados';
import { soloAlmacenables } from '@/lib/domain/medicamentos';
import { calcularPedidoAldi, DIAS_MES, DIAS_VENTANA_PEDIDO, enCaminoPorCodigo, MESES_VENTANA_PEDIDO } from '@/lib/domain/pedidoAldi';
import { compararPedido, horizonteDe, ETIQUETA_ESTADO, ORDEN_ESTADOS, paraExtraPedido, unirEnviadas, type EstadoLinea, type LineaEnviada } from '@/lib/domain/pedidoReal';
import { diasDeReporteLargo, promediosDeConsumo } from '@/lib/domain/promedioConsumo';
import type { RegistroTraslado } from '@/lib/domain/traslados';
import { aUnidadesBase } from '@/lib/domain/unidades';
import { leerPdfEnNavegador } from '@/lib/pdf/leerPdf';
import { parsearPedidoEnviado } from '@/lib/pdf/pedidoEnviado';
import { ErrorReporte } from '@/lib/pdf/tipos';
import { reportePedidoReal } from '@/lib/reports/pedidoReal';
import { useRiesgo } from '@/lib/riesgo/useRiesgo';

const PAGINA = 50;
const FACTOR = 1.25;
const mesDe = (periodo: string) => format(parseISO(`${periodo}-01`), 'MMMM yyyy', { locale: es });

type Vista = 'extra' | 'todo' | EstadoLinea;

export default function PedidoEnviadoPantalla() {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');
  // `undefined` = cargando.
  const [guardados, setGuardados] = useState<PedidoEnviado[] | undefined>(undefined);
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [traslados, setTraslados] = useState<RegistroTraslado[] | undefined>(undefined);
  const [datos, setDatos] = useState<DatosUsuario | undefined>(undefined);
  const desabastos = useDesabastos();
  const { consumos, hayConsumos } = useRiesgo(es771 ? existencias : undefined);
  const [periodo, setPeriodo] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>('extra');
  const [visibles, setVisibles] = useState(PAGINA);
  const [leyendo, setLeyendo] = useState(false);
  const [errores, setErrores] = useState<string[]>([]);

  useEffect(() => {
    if (!uid || !es771) return;
    const bajas = [suscribirPedidosEnviados(uid, setGuardados), suscribirExistencias(uid, setExistencias), suscribirTraslados(uid, setTraslados), suscribirUsuario(uid, setDatos)];
    return () => bajas.forEach((b) => b());
  }, [uid, es771]);

  const actual = guardados?.find((p) => p.periodo === periodo) ?? guardados?.[0];
  const horizonte = useMemo(() => (actual ? horizonteDe(actual.periodo, actual.fechaReporteSifa ?? actual.fecha) : undefined), [actual]);
  const comparacion = useMemo(
    () =>
      actual
        ? compararPedido(actual.propuestas, actual.lineas, new Map((existencias ?? []).map((e) => [e.codigo, e.descripcion])), horizonte)
        : [],
    [actual, existencias, horizonte],
  );
  const extra = useMemo(() => paraExtraPedido(comparacion), [comparacion]);
  const lista = vista === 'extra' ? extra : vista === 'todo' ? comparacion : comparacion.filter((f) => f.estado === vista);

  // La propuesta necesita los mismos datos que el Pedido al ALDI.
  const listo = existencias !== undefined && existencias.length > 0 && traslados !== undefined && datos !== undefined && desabastos !== undefined && hayConsumos === true && guardados !== undefined;

  const fechaExistencias = existencias && existencias.length > 0 ? hoyCostaRica(new Date(Math.max(...existencias.map((p) => p.actualizadoEn.toMillis())))) : null;
  const diasLargos = consumos ? diasDeReporteLargo(consumos, DIAS_VENTANA_PEDIDO) : null;
  const dia = (f: string) => format(parseISO(f), "d 'de' MMM", { locale: es });
  // Existencias más de un día anteriores al pedido: la comparación sale deformada.
  const viejas = actual?.fechaPedido && actual.fechaReporteSifa && Date.parse(actual.fechaPedido) - Date.parse(actual.fechaReporteSifa) > 86_400_000;

  if (estado.fase !== 'listo' || !uid) return null;
  if (!es771) {
    return (
      <Pantalla titulo="Pedido enviado">
        <Card className="text-sm text-text-muted">El pedido al ALDI es del Almacén Local 771.</Card>
      </Pantalla>
    );
  }
  const sesion = estado.sesion;

  /** Lo que Stocky propone hoy (factor 1,25, un mes), para congelarlo junto al pedido. */
  function proponer(): PedidoEnviado['propuestas'] {
    const promedios = promediosDeConsumo(consumos ?? new Map(), datos!.feriados, { ventana: DIAS_VENTANA_PEDIDO, diasMes: DIAS_VENTANA_PEDIDO / MESES_VENTANA_PEDIDO });
    const enCamino = enCaminoPorCodigo(traslados!);
    const abiertos = desabastosAbiertos(desabastos!);
    const productos = soloAlmacenables(sinMarcados(existencias!, datos!.codigosMarcados), datos!.categorias).map((e) => {
      const d = abiertos.get(e.codigo);
      return {
        ...e,
        consumoMensual: promedios.get(e.codigo)?.mensual ?? null,
        enCamino: enCamino.get(e.codigo)?.cantidad,
        factor: datos!.factoresAldi[e.codigo],
        desabasto: d ? { cuota: d.cuota } : undefined,
      };
    });
    return calcularPedidoAldi(productos, { factor: FACTOR, dias: DIAS_MES }).lineas.map((l) => ({
      codigo: l.codigo,
      descripcion: l.descripcion,
      ud: l.ud,
      cantidad: l.calculada,
      existencia: l.existencia,
      ...(l.enCamino ? { enCamino: l.enCamino } : {}),
      consumo: promedios.get(l.codigo)?.mensual ?? null,
      revisar: l.criterio === 'agotadoSinConsumo',
    }));
  }

  async function importar(archivos: File[]) {
    if (!uid || !listo) return;
    setLeyendo(true);
    const fallos: string[] = [];
    const porPeriodo = new Map<string, { numeros: string[]; lineas: LineaEnviada[]; fecha: string | null }>();
    for (const a of archivos) {
      try {
        const r = parsearPedidoEnviado(await leerPdfEnNavegador(a));
        const previo = porPeriodo.get(r.periodo) ?? { numeros: [], lineas: [], fecha: null };
        porPeriodo.set(r.periodo, { numeros: [...previo.numeros, ...r.numeros], lineas: unirEnviadas(previo.lineas, r.lineas), fecha: [previo.fecha, r.fecha].filter((f) => f !== null).sort().at(-1) ?? null });
      } catch (e) {
        fallos.push(`${a.name}: ${e instanceof ErrorReporte ? e.message : 'No pude leer el PDF. Verifica que no esté dañado ni protegido.'}`);
      }
    }
    setErrores(fallos);
    setLeyendo(false);
    for (const [mes, nuevo] of porPeriodo) {
      const previo = guardados!.find((p) => p.periodo === mes);
      const pedido: PedidoEnviado = {
        periodo: mes,
        // Al sumar archivos del mismo mes se conserva la propuesta del primer día.
        fecha: previo?.fecha ?? hoyCostaRica(),
        fechaReporteSifa: previo ? previo.fechaReporteSifa : hoyCostaRica(new Date(Math.max(...existencias!.map((p) => p.actualizadoEn.toMillis())))),
        fechaPedido: [previo?.fechaPedido ?? null, nuevo.fecha].filter((f) => f !== null).sort().at(-1) ?? null,
        numeros: [...new Set([...(previo?.numeros ?? []), ...nuevo.numeros])],
        lineas: unirEnviadas(previo?.lineas ?? [], nuevo.lineas),
        propuestas: previo?.propuestas ?? proponer(),
      };
      const fallo = () => mostrar('No se pudo guardar el pedido.', { tono: 'error' });
      void guardarPedidoEnviado(uid, pedido).catch(fallo);
      setPeriodo(mes);
      mostrar(`Pedido de ${mesDe(mes)}: ${pedido.lineas.length} productos.`, {
        tono: 'ok',
        accion: { etiqueta: 'Deshacer', alPulsar: () => void (previo ? guardarPedidoEnviado(uid, previo) : borrarPedidoEnviado(uid, mes)).catch(fallo) },
      });
    }
  }

  /** Vuelve a calcular la propuesta con lo que hay cargado ahora (sin reimportar los PDF). */
  function recalcular(p: PedidoEnviado) {
    if (!uid || !listo || !fechaExistencias) return;
    const fallo = () => mostrar('No se pudo recalcular.', { tono: 'error' });
    void guardarPedidoEnviado(uid, { ...p, fechaReporteSifa: fechaExistencias, propuestas: proponer() }).catch(fallo);
    mostrar('Comparación recalculada.', { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => void guardarPedidoEnviado(uid, p).catch(fallo) } });
  }

  function borrar(p: PedidoEnviado) {
    if (!uid) return;
    const fallo = () => mostrar('No se pudo cambiar el pedido.', { tono: 'error' });
    void borrarPedidoEnviado(uid, p.periodo).catch(fallo);
    mostrar('Pedido borrado.', { accion: { etiqueta: 'Deshacer', alPulsar: () => void guardarPedidoEnviado(uid, p).catch(fallo) } });
  }

  const chip = (activo: boolean) =>
    `min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;
  const chips: { id: Vista; etiqueta: string }[] = [
    { id: 'extra', etiqueta: `Valorar extra pedido (${extra.length})` },
    ...ORDEN_ESTADOS.map((e) => ({ id: e, etiqueta: `${ETIQUETA_ESTADO[e]} (${comparacion.filter((f) => f.estado === e).length})` })),
    { id: 'todo', etiqueta: `Todo (${comparacion.length})` },
  ];

  return (
    <Pantalla titulo="Pedido enviado">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">
        Importa los PDF del pedido que enviaste (ordinario, psicotrópicos y estupefacientes) y compáralos con lo que propone Stocky. Importa las existencias antes, y elige los tres archivos juntos.
      </p>

      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 self-start rounded-2xl bg-accent px-4 text-sm font-semibold text-bg focus-within:ring-2 focus-within:ring-text">
        <Upload aria-hidden className="size-4" />
        {leyendo ? 'Leyendo…' : 'Importar PDF del pedido'}
        <input
          type="file"
          accept="application/pdf,.pdf"
          multiple
          disabled={!listo || leyendo}
          className="sr-only"
          onChange={(e) => {
            const archivos = [...(e.target.files ?? [])];
            e.target.value = '';
            if (archivos.length > 0) void importar(archivos);
          }}
        />
      </label>
      {!listo && <p className="text-xs text-text-muted">Esperando existencias y consumos: impórtalos primero si aún no están.</p>}
      {errores.map((e) => (
        <p key={e} role="alert" className="text-sm text-critical">
          {e}
        </p>
      ))}

      {guardados === undefined ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando…
        </Card>
      ) : !actual ? (
        <Card className="text-sm text-text-muted">Aún no has importado ningún pedido.</Card>
      ) : (
        <>
          {guardados.length > 1 && (
            <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Mes del pedido">
              {guardados.map((p) => (
                <button key={p.periodo} type="button" aria-pressed={p.periodo === actual.periodo} onClick={() => setPeriodo(p.periodo)} className={chip(p.periodo === actual.periodo)}>
                  {mesDe(p.periodo)}
                </button>
              ))}
            </div>
          )}
          <Card className="flex items-start justify-between gap-2 text-sm">
            <div>
              <p className="font-semibold">
                {mesDe(actual.periodo)} · {actual.lineas.length} productos en {actual.numeros.length} pedidos
              </p>
              <p className="text-xs text-text-muted">
                Es lo pedido, no lo que el ALDI despachará. Comparado con la propuesta (factor {formatearNumero(FACTOR)}) y las existencias del {actual.fechaReporteSifa ? dia(actual.fechaReporteSifa) : '—'}.
              </p>
              {horizonte && (
                <p className="text-xs text-text-muted">
                  Al extra pedido solo va lo que faltará antes del pedido siguiente, que llega el {dia(horizonte.siguiente)}. Este llega el {dia(horizonte.ingreso)}.
                </p>
              )}
              <button type="button" disabled={!listo} onClick={() => recalcular(actual)} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-accent disabled:opacity-50">
                <RefreshCw aria-hidden className="size-4" />
                Recalcular con lo cargado ahora
              </button>
            </div>
            <button type="button" aria-label="Borrar este pedido" onClick={() => borrar(actual)} className="grid size-11 shrink-0 place-items-center rounded-xl text-text-muted">
              <Trash2 aria-hidden className="size-4" />
            </button>
          </Card>

          {(viejas || (fechaExistencias && actual.fechaReporteSifa && fechaExistencias !== actual.fechaReporteSifa) || diasLargos) && (
            <div role="alert" className="flex flex-col gap-1 rounded-2xl bg-warning/10 p-3 text-sm text-warning">
              {viejas && <p>Las existencias usadas ({dia(actual.fechaReporteSifa!)}) son anteriores al pedido ({dia(actual.fechaPedido!)}). Importa las de ese día y toca «Recalcular».</p>}
              {fechaExistencias && actual.fechaReporteSifa && fechaExistencias !== actual.fechaReporteSifa && <p>Las existencias cargadas ahora son del {dia(fechaExistencias)}, distintas de las usadas aquí.</p>}
              {diasLargos && <p>El consumo sale de un reporte de {diasLargos} días, no de los últimos 3 meses. Importa ese reporte y toca «Recalcular».</p>}
            </div>
          )}

          <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Qué ver">
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={vista === c.id}
                onClick={() => {
                  setVista(c.id);
                  setVisibles(PAGINA);
                }}
                className={chip(vista === c.id)}
              >
                {c.etiqueta}
              </button>
            ))}
          </div>

          <section aria-label="Exportar" className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
            <h2 className="text-sm font-semibold">Exportar lo que se ve ({lista.length})</h2>
            <BotonesExportar
              deshabilitado={lista.length === 0}
              armar={() =>
                reportePedidoReal(
                  lista,
                  { titulo: vista === 'extra' ? 'Valorar extra pedido' : 'Pedido enviado contra propuesta', periodo: actual.periodo, fechaReporteSifa: actual.fechaReporteSifa, hoy: hoyCostaRica(), empaques: datos?.empaques ?? new Map(), siguiente: horizonte?.siguiente },
                  { usuario: sesion.nombre, unidad: sesion.unidad ?? '', generadoEn: new Date() },
                )
              }
            />
          </section>

          {lista.length === 0 ? (
            <Card className="text-center text-sm text-text-muted">No hay productos en esta vista.</Card>
          ) : (
            <ul className="flex flex-col gap-2">
              {lista.slice(0, visibles).map((f) => {
                const empaque = datos?.empaques.get(f.codigo);
                return (
                  <li key={f.codigo} className={`flex flex-col gap-1 rounded-2xl bg-surface p-3 ${f.antesDelIngreso && f.faltaReal > 0 ? 'border-l-4 border-critical' : ''}`}>
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm">{f.codigo}</span>
                      <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{f.ud}</span>
                      <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] font-semibold">{ETIQUETA_ESTADO[f.estado]}</span>
                    </p>
                    <p className="truncate text-sm">{f.descripcion || 'Fuera del último reporte'}</p>
                    <p className="text-sm tabular-nums">
                      Proponía {formatearNumero(f.propuesto)} · se pidió {formatearNumero(f.pedido)}
                      {f.faltaReal > 0 && (
                        <>
                          {' · '}
                          <strong>faltará {formatearNumero(f.faltaReal)}</strong>
                          {empaque && <span className="text-xs text-text-muted"> ({cajasAprox(aUnidadesBase(f.faltaReal, f.ud), empaque)})</span>}
                        </>
                      )}
                    </p>
                    <p className="text-xs text-text-muted">
                      {f.existencia === null ? '' : `Había ${formatearNumero(f.existencia)}`}
                      {f.abasto !== null && ` · alcanzaba ${formatearNumero(f.abasto)} meses`}
                      {f.antesDelIngreso && ' · se acaba antes de que llegue este pedido'}
                    </p>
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
