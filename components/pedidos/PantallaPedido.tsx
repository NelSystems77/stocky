'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, Save, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Pantalla } from '@/components/layout/Pantalla';
import { OmitidosAldi } from '@/components/pedidos/OmitidosAldi';
import { VentanaAldi } from '@/components/pedidos/VentanaAldi';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Hoja } from '@/components/ui/Hoja';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { suscribirTraslados } from '@/lib/db/traslados';
import { suscribirUsuario } from '@/lib/db/usuario';
import { useRiesgo } from '@/lib/riesgo/useRiesgo';
import { borrarPedidoAldi, guardarPedidoAldi, restaurarPedidoAldi, suscribirPedidosAldi, type PedidoAldi } from '@/lib/db/pedidosAldi';
import { hoyCostaRica, proximoIngreso } from '@/lib/domain/calendario';
import { formatearNumero } from '@/lib/domain/formato';
import {
  aplicarAjustes,
  calcularPedidoAldi,
  COLCHON_ALDI,
  DIAS_CICLO_COMPRAS,
  DIAS_CICLO_MAXIMOS,
  DIAS_ENTREGA_COMPRAS,
  DIAS_ENTREGA_MAXIMOS,
  diasCoberturaCompras,
  COLCHONES_ALDI,
  diasHastaIngresoSiguiente,
  enCaminoPorCodigo,
  etiquetaPedidoGuardado,
  DIAS_VENTANA_PEDIDO,
  MESES_VENTANA_PEDIDO,
  resumenPedidoAldi,
  textoFaltaAntes,
  validarParametrosAldi,
} from '@/lib/domain/pedidoAldi';
import type { RegistroTraslado } from '@/lib/domain/traslados';
import { aUnidadesBase, deUnidadesBase } from '@/lib/domain/unidades';
import { useEmpaques } from '@/components/empaques/useEmpaques';
import { cajasAprox } from '@/lib/domain/empaques';
import { reportePedidoAldi } from '@/lib/reports/pedidoAldi';
import { sinMarcados, type Marcas } from '@/lib/domain/marcados';
import { PreguntarEntradas } from '@/components/desabastos/PreguntarEntradas';
import { useAccionesDesabasto } from '@/components/desabastos/useAccionesDesabasto';
import { useDesabastos } from '@/lib/desabastos/useDesabastos';
import { desabastosAbiertos, entradasPorRevisar } from '@/lib/domain/desabastos';
import { diasDeReporteLargo, promediosDeConsumo } from '@/lib/domain/promedioConsumo';
import { categoriaDe, contarFueraDelPedido, soloAlmacenables, type Categorias } from '@/lib/domain/medicamentos';
import { SeleccionCompras, type GrupoCompras } from '@/components/pedidos/SeleccionCompras';

const PAGINA = 50;
const fecha = (f: string) => format(parseISO(f), "d 'de' MMM yyyy", { locale: es });

const TIPOS = {
  aldi: { titulo: 'Pedido al ALDI', ajeno: 'El pedido al ALDI es del Almacén Local 771.', coleccion: 'pedidosAldi' },
  compras: { titulo: 'Pedido de Compras', ajeno: 'El pedido de Compras es del Almacén Local 771.', coleccion: 'pedidosCompras' },
} as const;

/** Pedido al ALDI (almacenables) o de Compras y Tránsito: la misma fórmula, cada uno con sus productos e historial. */
export function PantallaPedido({ tipo }: { tipo: keyof typeof TIPOS }) {
  const { titulo, ajeno, coleccion } = TIPOS[tipo];
  const esAldi = tipo === 'aldi';
  const [grupo, setGrupo] = useState<GrupoCompras>('compras');
  // `null` = todo el grupo.
  const [elegidos, setElegidos] = useState<ReadonlySet<string> | null>(null);
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');
  // `undefined` = cargando.
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [guardados, setGuardados] = useState<PedidoAldi[] | undefined>(undefined);
  // Todo se calcula por cobertura: días hasta el ingreso (del mes siguiente, o dos meses adelante si es doble) + colchón.
  // Recordatorio de cargar el reporte de existencias de hoy antes de guardar el pedido.
  const [recordando, setRecordando] = useState(false);
  const [colchon, setColchon] = useState<number>(COLCHON_ALDI);
  const [doble, setDoble] = useState(false);
  // Solo Compras y Tránsito: días que se estima que tarda en llegar el producto (texto, para poder escribirlo).
  const [entregaTexto, setEntregaTexto] = useState(String(DIAS_ENTREGA_COMPRAS));
  // Compras: días que debe cubrir el pedido después de llegar (cada proveedor es distinto).
  const [cicloTexto, setCicloTexto] = useState(String(DIAS_CICLO_COMPRAS));
  // Ajustes a mano: código → texto escrito (en la UD del producto).
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  const [visibles, setVisibles] = useState(PAGINA);
  // Ver todo el pedido, solo lo que no llega al ingreso o solo lo que hay que revisar.
  const [filtro, setFiltro] = useState<'todo' | 'urgentes' | 'revisar'>('todo');
  // Feriados (los días hábiles del período salen del calendario laboral); `undefined` = cargando.
  const [datosUsuario, setDatosUsuario] = useState<{ feriados: readonly string[]; marcas: Marcas; categorias: Categorias } | undefined>(undefined);
  const feriados = useMemo(() => datosUsuario?.feriados ?? [], [datosUsuario]);
  // Traslados: las recepciones por recibir son lo que viene en camino. `undefined` = cargando.
  const [traslados, setTraslados] = useState<RegistroTraslado[] | undefined>(undefined);
  // Consumo diario por producto (el mismo que usa el riesgo de agotamiento); `hayConsumos` es `undefined` mientras carga.
  const { riesgos, hayConsumos, consumos } = useRiesgo(es771 ? existencias : undefined);
  const desabastos = useDesabastos();
  const { abrir: marcarDesabasto, levantar, mantener, hoja: hojaDesabasto } = useAccionesDesabasto(desabastos ?? []);
  const abiertos = useMemo(() => desabastosAbiertos(desabastos ?? []), [desabastos]);

  useEffect(() => {
    if (!uid || !es771) return;
    const bajas = [
      suscribirExistencias(uid, setExistencias),
      suscribirPedidosAldi(uid, setGuardados, coleccion),
      suscribirUsuario(uid, (d) => setDatosUsuario({ feriados: d.feriados, marcas: d.codigosMarcados, categorias: d.categorias })),
      suscribirTraslados(uid, setTraslados),
    ];
    return () => bajas.forEach((b) => b());
  }, [uid, es771, coleccion]);

  const parametros = useMemo(
    () =>
      // El factor y el período solo existen para el método anterior (pedidos guardados y Pedido enviado): aquí no se usan.
      validarParametrosAldi({
        factor: 1.25,
        dias: 30,
        cobertura: esAldi
          ? { diasHastaIngreso: diasHastaIngresoSiguiente(hoyCostaRica(), feriados, doble), colchon, doble }
          : (() => {
              // Compras: el calendario del ALDI no aplica; la persona estima cuántos días tarda en llegar.
              const entero = (t: string) => (/^\d+$/.test(t.trim()) ? Number(t) : Number.NaN);
              const entrega = entero(entregaTexto);
              const ciclo = entero(cicloTexto);
              return { diasHastaIngreso: diasCoberturaCompras(Number.isFinite(entrega) ? entrega : 0, Number.isFinite(ciclo) ? ciclo : 0), colchon, diasEntrega: entrega, diasCiclo: ciclo };
            })(),
      }),
    [colchon, doble, feriados, esAldi, entregaTexto, cicloTexto],
  );

  // Consumo mensual de los últimos 3 meses, como en el libro (total ÷ 3).
  const promedios = useMemo(
    () => promediosDeConsumo(consumos ?? new Map(), feriados, { ventana: DIAS_VENTANA_PEDIDO, diasMes: DIAS_VENTANA_PEDIDO / MESES_VENTANA_PEDIDO }),
    [consumos, feriados],
  );
  const diasDeConsumo = useMemo(() => Math.max(0, ...[...promedios.values()].map((p) => p.dias)), [promedios]);
  const enCamino = useMemo(() => enCaminoPorCodigo(traslados ?? []), [traslados]);
  // Los productos que pueden entrar a este pedido (sin los marcados): almacenables, o los del grupo de Compras.
  const delGrupo = useMemo(() => {
    if (!existencias || !datosUsuario) return [];
    const base = sinMarcados(existencias, datosUsuario.marcas);
    if (esAldi) return soloAlmacenables(base, datosUsuario.categorias);
    return base.filter((e) => {
      const cat = categoriaDe(e.codigo, datosUsuario.categorias);
      return grupo === 'ambos' ? cat !== 'almacenable' : cat === grupo;
    });
  }, [existencias, datosUsuario, esAldi, grupo]);
  const calculado = useMemo(
    () =>
      // Sin los consumos, desabastos, traslados la propuesta saldría distinta: se espera a tenerlos.
      parametros.ok && existencias && hayConsumos !== undefined && datosUsuario && traslados && desabastos
        ? calcularPedidoAldi(
            delGrupo.filter((e) => esAldi || elegidos === null || elegidos.has(e.codigo)).map((e) => {
              const d = abiertos.get(e.codigo);
              return {
                ...e,
                consumoMensual: promedios.get(e.codigo)?.mensual ?? null,
                // El aviso de «no llega al ingreso» es del calendario del ALDI.
                consumoDiario: esAldi ? (riesgos.get(e.codigo)?.consumoDiario ?? null) : null,
                diasAlIngreso: esAldi ? riesgos.get(e.codigo)?.diasAlIngreso : undefined,
                enCamino: enCamino.get(e.codigo)?.cantidad,
                desabasto: d ? { cuota: d.cuota } : undefined,
              };
            }),
            parametros.valor,
          )
        : null,
    [parametros, existencias, hayConsumos, riesgos, enCamino, datosUsuario, traslados, desabastos, abiertos, promedios, delGrupo, esAldi, elegidos],
  );
  const entradas = useMemo(
    () => entradasPorRevisar(desabastos ?? [], (existencias ?? []).map((e) => ({ codigo: e.codigo, existencia: e.existencia, fecha: hoyCostaRica(e.actualizadoEn.toDate()) })), traslados ?? []),
    [desabastos, existencias, traslados],
  );
  const { empaques, abrir: editarEmpaque, hoja: hojaEmpaque } = useEmpaques();
  const [conCubiertos, setConCubiertos] = useState(true);
  const porCodigo = useMemo(() => new Map((existencias ?? []).map((e) => [e.codigo, e])), [existencias]);
  // Productos del pedido (o cubiertos) a los que se les descontó algo en camino, y las órdenes que lo traen.
  const conCamino = useMemo(() => [...(calculado?.lineas ?? []), ...(calculado?.omitidos ?? [])].filter((x) => x.enCamino), [calculado]);
  const ordenesEnCamino = useMemo(
    () => [...new Set(conCamino.flatMap((x) => enCamino.get(x.codigo)?.traslados.map((t) => `${t.ordenSAP} (${t.unidad}, ${fecha(t.fecha)})`) ?? []))],
    [conCamino, enCamino],
  );
  const fuera = useMemo(() => contarFueraDelPedido(existencias ?? [], datosUsuario?.categorias ?? new Map()), [existencias, datosUsuario]);
  const lineas = useMemo(() => (calculado ? aplicarAjustes(calculado.lineas, ajustes) : []), [calculado, ajustes]);
  const resumen = resumenPedidoAldi(lineas);
  // Las líneas por revisar se cuentan sobre lo calculado: ponerlas en 0 no las saca de la lista a revisar.
  const porRevisar = useMemo(() => calculado?.lineas.filter((l) => l.criterio === 'agotadoSinConsumo') ?? [], [calculado]);
  // Lo que no llega al ingreso (ya viene en el orden de SIFA).
  const urgentes = useMemo(() => calculado?.lineas.filter((l) => l.antesDelIngreso) ?? [], [calculado]);
  // Los que no llegan y no van en el pedido: no entraron (cubiertos por su cuota) o se pusieron en 0.
  const urgentesFuera = useMemo(() => {
    const pedidos = new Set(lineas.map((l) => l.codigo));
    return [...urgentes.filter((l) => !pedidos.has(l.codigo)), ...(calculado?.omitidos.filter((o) => o.antesDelIngreso) ?? [])];
  }, [calculado, urgentes, lineas]);
  const filtroActivo = (filtro === 'urgentes' && urgentes.length > 0) || (filtro === 'revisar' && porRevisar.length > 0) ? filtro : 'todo';
  const enPantalla = filtroActivo === 'urgentes' ? urgentes : filtroActivo === 'revisar' ? porRevisar : (calculado?.lineas ?? []);
  const alternarFiltro = (f: 'urgentes' | 'revisar') => {
    setFiltro(filtroActivo === f ? 'todo' : f);
    setVisibles(PAGINA);
  };
  const fechaReporte = useMemo(
    () => (existencias && existencias.length > 0 ? hoyCostaRica(new Date(Math.max(...existencias.map((p) => p.actualizadoEn.toMillis())))) : null),
    [existencias],
  );

  if (estado.fase !== 'listo' || !uid) return null;
  if (!es771) {
    return (
      <Pantalla titulo={titulo}>
        <Card className="text-sm text-text-muted">{ajeno}</Card>
      </Pantalla>
    );
  }
  const sesion = estado.sesion;

  const emisor = () => ({ usuario: sesion.nombre, unidad: sesion.unidad ?? '', generadoEn: new Date() });

  function cambiarParametro(fn: () => void) {
    fn();
    // Otro colchón o pedido doble cambia todo lo calculado: los ajustes a mano ya no valdrían.
    setAjustes({});
    setVisibles(PAGINA);
  }

  function guardar() {
    if (!uid || !parametros.ok || lineas.length === 0) return;
    void guardarPedidoAldi(uid, { fecha: hoyCostaRica(), fechaReporteSifa: fechaReporte, factor: parametros.valor.factor, dias: parametros.valor.dias, metodo: parametros.valor.cobertura ? 3 : 2, ...(parametros.valor.cobertura ? { cobertura: parametros.valor.cobertura } : {}), lineas }, coleccion).catch(() =>
      mostrar('No se pudo guardar el pedido.', { tono: 'error' }),
    );
    mostrar('Pedido guardado en el historial.', { tono: 'ok' });
  }

  function borrar(p: PedidoAldi) {
    if (!uid) return;
    void borrarPedidoAldi(uid, p.id, coleccion).catch(() => mostrar('No se pudo borrar el pedido.', { tono: 'error' }));
    mostrar('Pedido borrado.', {
      accion: { etiqueta: 'Deshacer', alPulsar: () => void restaurarPedidoAldi(uid, p, coleccion).catch(() => mostrar('No se pudo restaurar.', { tono: 'error' })) },
    });
  }

  const chip = (activo: boolean) =>
    `min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;
  
  return (
    <Pantalla titulo={titulo}>
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>

      <p className="text-sm text-text-muted">
        A pedir = consumo diario × (días hasta el ingreso + colchón) − existencia − lo que viene en camino, a la UD entera y sin redondear a caja. El consumo es el promedio de los últimos 3 meses y la cuota no es tope. Lo marcado en desabasto usa su cuota como consumo mensual. Tú la revisas y ajustas; el pedido se tramita en SIFA/SAP.
      </p>

      {esAldi ? (
        <VentanaAldi uid={uid} feriados={feriados} />
      ) : (
        <SeleccionCompras
          grupo={grupo}
          alCambiarGrupo={(g) => cambiarParametro(() => setGrupo(g))}
          productos={delGrupo}
          elegidos={elegidos}
          alElegir={(c) => {
            setElegidos(c);
            setVisibles(PAGINA);
          }}
        />
      )}

      <section aria-label="Parámetros del pedido" className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        {esAldi && (
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Pedido</h2>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Pedido mensual o doble">
            <button type="button" aria-pressed={!doble} onClick={() => cambiarParametro(() => setDoble(false))} className={chip(!doble)}>
              Mensual
            </button>
            <button type="button" aria-pressed={doble} onClick={() => cambiarParametro(() => setDoble(true))} className={chip(doble)}>
              Doble (2 meses)
            </button>
          </div>
        </div>
        )}
        {!esAldi && (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-text-muted">Compras no sigue el calendario del ALDI: cada proveedor tiene sus plazos. El pedido cubre hasta que llegue el producto y los días que escribas después.</p>
            <div className="flex flex-wrap gap-4">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-semibold">Días que tarda en llegar</span>
                <input
                  inputMode="numeric"
                  aria-label={`Días estimados hasta que llegue el producto (1 a ${DIAS_ENTREGA_MAXIMOS})`}
                  placeholder="ej. 15"
                  value={entregaTexto}
                  onChange={(e) => cambiarParametro(() => setEntregaTexto(e.target.value))}
                  className="min-h-11 w-28 rounded-xl bg-surface-2 px-3 text-sm text-text"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-semibold">Días que debe cubrir después</span>
                <input
                  inputMode="numeric"
                  aria-label={`Días que debe cubrir el pedido después de llegar (1 a ${DIAS_CICLO_MAXIMOS})`}
                  placeholder="ej. 30"
                  value={cicloTexto}
                  onChange={(e) => cambiarParametro(() => setCicloTexto(e.target.value))}
                  className="min-h-11 w-28 rounded-xl bg-surface-2 px-3 text-sm text-text"
                />
              </label>
            </div>
          </div>
        )}
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Colchón</h2>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Colchón">
            {COLCHONES_ALDI.map((d) => (
              <button key={d} type="button" aria-pressed={colchon === d} onClick={() => cambiarParametro(() => setColchon(d))} className={chip(colchon === d)}>
                {d} días
              </button>
            ))}
          </div>
        </div>
        {parametros.ok && parametros.valor.cobertura && (
          <p className="text-xs text-text-muted">
            {esAldi ? `Faltan ${parametros.valor.cobertura.diasHastaIngreso} días hasta el ingreso ${doble ? 'de dos meses adelante' : 'del mes siguiente'}` : `Llega en ${parametros.valor.cobertura.diasEntrega} días y cubre ${parametros.valor.cobertura.diasCiclo} días más (${parametros.valor.cobertura.diasHastaIngreso} en total)`}; con {parametros.valor.cobertura.colchon} de colchón se cubren {parametros.valor.cobertura.diasHastaIngreso + parametros.valor.cobertura.colchon} días (
            {formatearNumero(Math.round(((parametros.valor.cobertura.diasHastaIngreso + parametros.valor.cobertura.colchon) / 30) * 100) / 100)} meses de consumo).
          </p>
        )}
        {doble && <p className="rounded-xl bg-warning/10 p-3 text-xs text-warning">Pedido doble: lo pedido queda casi dos meses en el almacén. Revisa los productos de vida corta antes de tramitar.</p>}
        {!parametros.ok && (
          <p role="alert" className="text-sm text-critical">
            {parametros.error}
          </p>
        )}
      </section>

      <PreguntarEntradas entradas={entradas} productos={porCodigo} alLevantar={levantar} alMantener={mantener} />
      <Link href="/inventario/desabastos/" className="inline-flex min-h-11 items-center self-start rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
        Desabastos ({abiertos.size})
      </Link>
      {calculado && consumos && diasDeReporteLargo(consumos, DIAS_VENTANA_PEDIDO) !== null && (
        <p role="alert" className="rounded-2xl bg-warning/10 p-3 text-sm text-warning">
          El consumo sale de un reporte de {diasDeReporteLargo(consumos, DIAS_VENTANA_PEDIDO)} días, no de los últimos 3 meses: importa el reporte de consumos de esos 3 meses.
        </p>
      )}
      {calculado && diasDeConsumo > 0 && diasDeConsumo < 85 && (
        <p role="alert" className="rounded-2xl bg-warning/10 p-3 text-sm text-warning">
          Solo hay {diasDeConsumo} días de consumo cargados: lo ideal son 3 meses.
        </p>
      )}

      {existencias === undefined ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando…
        </Card>
      ) : existencias.length === 0 ? (
        <Card className="text-sm text-text-muted">
          Para calcular el pedido necesitas la existencia de SIFA.{' '}
          <Link href="/importar/" className="font-semibold text-accent">
            Importa el reporte de existencias
          </Link>
          .
        </Card>
      ) : (
        calculado &&
        parametros.ok && (
          <>
            <Card className="flex flex-col gap-1 text-sm">
              <p className="font-semibold">
                {resumen.productos} {resumen.productos === 1 ? 'producto' : 'productos'} a pedir · {etiquetaPedidoGuardado(parametros.valor)}
              </p>
              <p className="text-xs text-text-muted">
                {datosUsuario && datosUsuario.marcas.size > 0 && `${datosUsuario.marcas.size} código(s) marcado(s) no entran. `}
                {esAldi && fuera.compras + fuera.transito > 0 && `Tampoco entran ${fuera.compras} en Compras ni ${fuera.transito} en Tránsito. `}Existencias del reporte de SIFA{fechaReporte ? ` del ${fecha(fechaReporte)}` : ''}. No entran: {calculado.omitidos.length}
                {resumen.ajustadas > 0 ? ` · ajustados a mano: ${resumen.ajustadas}` : ''}.
              </p>
            </Card>

            {(urgentes.length > 0 || urgentesFuera.length > 0) && (
              <section aria-label="No llegan al próximo ingreso" className="flex flex-col gap-2 rounded-2xl border border-critical/50 bg-critical/10 p-3">
                <p className="text-sm">
                  <span className="font-semibold text-critical">
                    {urgentes.length + calculado.omitidos.filter((o) => o.antesDelIngreso).length} no llegan al ingreso{fechaReporte ? ` del ${fecha(proximoIngreso(fechaReporte))}` : ''}.
                  </span>{' '}
                  Esta compra no llega a tiempo: gestiona un pedido extraordinario o un traslado. Medido con la existencia del reporte.
                </p>
                {urgentes.length > 0 && (
                  <button type="button" aria-pressed={filtroActivo === 'urgentes'} onClick={() => alternarFiltro('urgentes')} className={`self-start ${chip(filtroActivo === 'urgentes')}`}>
                    {filtroActivo === 'urgentes' ? 'Ver todo el pedido' : `Ver solo estos (${urgentes.length})`}
                  </button>
                )}
                {urgentesFuera.length > 0 && (
                  <details className="text-xs">
                    <summary className="min-h-11 cursor-pointer content-center font-semibold">No van en el pedido ({urgentesFuera.length})</summary>
                    <ul className="flex flex-col gap-1">
                      {urgentesFuera.map((x) => (
                        <li key={x.codigo} className="rounded-xl bg-surface-2 px-3 py-2">
                          <span className="font-mono">{x.codigo}</span> · {x.descripcion}
                          <span className="block text-text-muted">{textoFaltaAntes(x.antesDelIngreso!)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            )}

            {conCamino.length > 0 && (
              <section aria-label="En camino" className="flex flex-col gap-1 rounded-2xl bg-surface p-3 text-xs text-text-muted">
                <p className="text-sm text-text">
                  <span className="font-semibold text-info">Se descontó lo que viene en camino</span> en {conCamino.length} {conCamino.length === 1 ? 'producto' : 'productos'}.
                </p>
                <p>Órdenes por recibir: {ordenesEnCamino.join(' · ')}.</p>
                <p>
                  Si alguna ya llegó o no va a llegar, actualízala en{' '}
                  <Link href="/registros/traslados/" className="font-semibold text-accent">
                    Traslados
                  </Link>
                  : mientras siga pendiente se pide menos.
                </p>
              </section>
            )}

            <OmitidosAldi omitidos={calculado.omitidos} empaques={empaques} />

            {(resumen.sobreCuota > 0 || resumen.desabasto > 0 || resumen.sinCuota > 0 || calculado.cuentas.desabastoSinCuota > 0 || hayConsumos === false) && (
              <Card className="flex flex-col gap-1 text-xs text-text-muted">
                {hayConsumos === false && <p className="text-warning">No hay consumos cargados: importa el reporte de consumos de bodega; sin él no se puede calcular.</p>}
                {resumen.desabasto > 0 && <p>{resumen.desabasto} en desabasto: la cuota hace de consumo mensual.</p>}
                {calculado.cuentas.desabastoSinCuota > 0 && <p className="text-warning">{calculado.cuentas.desabastoSinCuota} en desabasto sin cuota: no entran hasta que la escribas en Desabastos.</p>}
                {resumen.sobreCuota > 0 && (
                  <p>
                    <span className="font-semibold text-warning">{resumen.sobreCuota} pasan la cuota:</span> revisa si su cuota está actualizada.
                  </p>
                )}
                {resumen.sinCuota > 0 && <p>{resumen.sinCuota} sin cuota en SIFA.</p>}
              </Card>
            )}

            {porRevisar.length > 0 && (
              <section aria-label="Productos para revisar" className="flex flex-col gap-2 rounded-2xl border-l-4 border-critical bg-surface p-3">
                <p className="text-sm">
                  <span className="font-semibold text-critical">{porRevisar.length} en 0 y sin consumo: revísalos.</span> Se proponen hasta la cuota; pueden no registrar consumo por haber estado agotados. Pon 0 en los que no se deban pedir.
                </p>
                <button type="button" aria-pressed={filtroActivo === 'revisar'} onClick={() => alternarFiltro('revisar')} className={`self-start ${chip(filtroActivo === 'revisar')}`}>
                  {filtroActivo === 'revisar' ? 'Ver todo el pedido' : `Ver solo estos (${porRevisar.length})`}
                </button>
              </section>
            )}

            <section aria-label="Guardar y exportar" className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={() => setRecordando(true)} disabled={lineas.length === 0}>
                  <Save aria-hidden className="size-4" />
                  Guardar pedido
                </Button>
                <BotonesExportar
                  deshabilitado={lineas.length === 0}
                  armar={() => reportePedidoAldi(lineas, { fecha: hoyCostaRica(), fechaReporteSifa: fechaReporte, ...parametros.valor, metodo: parametros.valor.cobertura ? 3 : 2, tipo, urgentesFuera: urgentesFuera.map((x) => x.codigo) }, emisor(), { empaques, cubiertos: conCubiertos ? calculado.omitidos.filter((o) => o.motivo === 'yaCubierto') : [] })}
                />
              </div>
              <label className="flex min-h-11 items-center gap-3 text-sm">
                <input type="checkbox" className="size-5 accent-[#2DD4BF]" checked={conCubiertos} onChange={(e) => setConCubiertos(e.target.checked)} />
                En PDF y Excel, incluir lo que no hay que pedir ({calculado.cuentas.yaCubierto}, en 0 o negativo)
              </label>
            </section>

            {lineas.length === 0 ? (
              <Card className="text-center text-sm text-text-muted">Con estos parámetros no hay nada que pedir.</Card>
            ) : (
              <ul className="flex flex-col gap-2">
                {enPantalla.slice(0, visibles).map((l) => {
                  const final = lineas.find((x) => x.codigo === l.codigo);
                  const cantidad = final?.cantidad ?? 0;
                  return (
                    <li key={l.codigo} className={`flex flex-col gap-2 rounded-2xl p-3 ${l.criterio === 'agotadoSinConsumo' ? 'border-l-4 border-critical' : ''} ${cantidad !== l.calculada ? 'bg-diferencia' : 'bg-surface'}`}>
                      <p className="flex flex-wrap items-center gap-2">
                        <span className={`font-mono text-sm ${l.criterio === 'agotadoSinConsumo' ? 'font-bold underline decoration-critical decoration-2 underline-offset-4' : ''}`}>{l.codigo}</span>
                        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{l.ud}</span>
                        {cantidad !== l.calculada && <span className="rounded-md bg-info/15 px-1.5 py-0.5 text-[10px] font-semibold text-info">Ajustado</span>}
                        {l.criterio === 'desabasto' && <span className="rounded-md bg-info/15 px-1.5 py-0.5 text-[10px] font-semibold text-info">Desabasto</span>}
                        {l.criterio === 'agotadoSinConsumo' && <span className="rounded-md bg-critical/15 px-1.5 py-0.5 text-[10px] font-semibold text-critical">En 0 sin consumo: revisar</span>}
                        {l.sobreCuota && <span className="rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">Pasa la cuota</span>}
                        {l.criterio === 'sinCuota' && <span className="rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">Sin cuota</span>}
                      </p>
                      <p className="truncate text-sm">{l.descripcion}</p>
                      {l.antesDelIngreso && <p className="rounded-md bg-critical/15 px-2 py-1 text-xs font-semibold text-critical">{textoFaltaAntes(l.antesDelIngreso)}</p>}
                      <p className="text-xs text-text-muted">
                        Cuota {l.criterio === 'sinCuota' ? '—' : formatearNumero(deUnidadesBase(l.cuota, l.ud))} · hay {formatearNumero(deUnidadesBase(l.existencia, l.ud))}
                        {l.enCamino ? ` · en camino ${formatearNumero(deUnidadesBase(l.enCamino, l.ud))}` : ''} · consumo del período {l.consumo == null ? '—' : formatearNumero(deUnidadesBase(l.consumo, l.ud))}
                        {l.consumo ? ` · abasto ${formatearNumero(Math.round((l.existencia / l.consumo) * 100) / 100)} períodos` : ''} · objetivo {formatearNumero(deUnidadesBase(l.objetivo, l.ud))} · sugerido {l.calculada} {l.ud}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                      <label className="flex items-center gap-2 text-sm">
                        <span className="text-xs text-text-muted">A pedir ({l.ud})</span>
                        <input
                          inputMode="numeric"
                          aria-label={`A pedir de ${l.codigo}, en ${l.ud}`}
                          value={ajustes[l.codigo] ?? String(l.calculada)}
                          onChange={(e) => setAjustes((a) => ({ ...a, [l.codigo]: e.target.value }))}
                          className="min-h-11 w-28 rounded-xl bg-surface-2 px-3 text-right tabular-nums text-text"
                        />
                      </label>
                      <span className="text-sm tabular-nums">
                        {empaques.get(l.codigo) && <span className="text-xs text-text-muted">Cajas aprox. </span>}
                        {empaques.get(l.codigo) && <strong>{cajasAprox(aUnidadesBase(cantidad, l.ud), empaques.get(l.codigo))}</strong>}
                      </span>
                      <button type="button" onClick={() => editarEmpaque({ codigo: l.codigo, descripcion: l.descripcion })} className="min-h-11 rounded-xl px-3 text-xs font-semibold text-accent">
                        {empaques.get(l.codigo) ? 'Empaque' : 'Registrar empaque'}
                      </button>
                      {l.existencia <= 0 && !abiertos.has(l.codigo) && (
                        <button type="button" onClick={() => marcarDesabasto({ codigo: l.codigo, descripcion: l.descripcion, ud: l.ud, cuota: porCodigo.get(l.codigo)?.cuota })} className="min-h-11 rounded-xl px-3 text-xs font-semibold text-accent">
                          Marcar desabasto
                        </button>
                      )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {enPantalla.length > visibles && (
              <button type="button" onClick={() => setVisibles((v) => v + PAGINA)} className="min-h-11 rounded-2xl bg-surface-2 text-sm font-semibold">
                Mostrar más ({enPantalla.length - visibles})
              </button>
            )}
          </>
        )
      )}

      <section aria-label="Pedidos guardados" className="mt-4 flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Pedidos guardados</h2>
        {guardados === undefined ? (
          <p role="status" className="animate-pulse text-sm text-text-muted">
            Cargando…
          </p>
        ) : guardados.length === 0 ? (
          <p className="text-sm text-text-muted">Aún no hay pedidos guardados.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {guardados.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">{fecha(p.fecha)}</span>
                    <span className="block text-xs text-text-muted">
                      {p.lineas.length} productos · {etiquetaPedidoGuardado(p)}
                      {p.fechaReporteSifa ? ` · SIFA del ${fecha(p.fechaReporteSifa)}` : ''}
                    </span>
                  </span>
                  <button type="button" aria-label={`Borrar el pedido del ${fecha(p.fecha)}`} onClick={() => borrar(p)} className="grid size-11 shrink-0 place-items-center rounded-xl text-text-muted hover:bg-surface-2">
                    <Trash2 aria-hidden className="size-4" />
                  </button>
                </div>
                <BotonesExportar armar={() => reportePedidoAldi(p.lineas, { fecha: p.fecha, fechaReporteSifa: p.fechaReporteSifa, factor: p.factor, dias: p.dias, metodo: p.metodo, cobertura: p.cobertura, tipo }, emisor(), { empaques })} />
              </li>
            ))}
          </ul>
        )}
      </section>
      {hojaDesabasto}
      {hojaEmpaque}
      <Hoja abierta={recordando} alCerrar={() => setRecordando(false)} titulo="Antes de guardar el pedido">
        <p className="text-sm">¿Ya cargaste el reporte de existencias de hoy? El pedido se calcula con la existencia de ese reporte.</p>
        <p className={`rounded-xl p-3 text-sm ${fechaReporte === hoyCostaRica() ? 'bg-ok/10 text-ok' : 'bg-warning/10 text-warning'}`}>
          {fechaReporte === null
            ? 'No hay reporte de existencias cargado.'
            : fechaReporte === hoyCostaRica()
              ? `El último reporte cargado es de hoy (${fecha(fechaReporte)}).`
              : `El último reporte cargado es del ${fecha(fechaReporte)}, no de hoy.`}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              setRecordando(false);
              guardar();
            }}
          >
            {fechaReporte === hoyCostaRica() ? 'Sí, guardar pedido' : 'Guardar de todos modos'}
          </Button>
          <Link href="/importar/" className="inline-flex min-h-11 items-center rounded-2xl bg-surface-2 px-4 text-sm font-semibold text-accent">
            Ir a importar
          </Link>
        </div>
      </Hoja>
    </Pantalla>
  );
}
