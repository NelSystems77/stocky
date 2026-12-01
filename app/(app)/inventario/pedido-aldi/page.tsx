'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, Save, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Pantalla } from '@/components/layout/Pantalla';
import { FactorProducto } from '@/components/pedidos/FactorProducto';
import { OmitidosAldi } from '@/components/pedidos/OmitidosAldi';
import { VentanaAldi } from '@/components/pedidos/VentanaAldi';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { suscribirTraslados } from '@/lib/db/traslados';
import { guardarFactorAldi, suscribirUsuario } from '@/lib/db/usuario';
import { useRiesgo } from '@/lib/riesgo/useRiesgo';
import { borrarPedidoAldi, guardarPedidoAldi, restaurarPedidoAldi, suscribirPedidosAldi, type PedidoAldi } from '@/lib/db/pedidosAldi';
import { hoyCostaRica, proximoIngreso } from '@/lib/domain/calendario';
import { formatearNumero } from '@/lib/domain/formato';
import {
  aplicarAjustes,
  calcularPedidoAldi,
  diasHabilesDelPeriodo,
  enCaminoPorCodigo,
  etiquetaPeriodo,
  FACTORES_ALDI,
  PERIODOS_ALDI,
  resumenPedidoAldi,
  textoFaltaAntes,
  validarParametrosAldi,
} from '@/lib/domain/pedidoAldi';
import type { RegistroTraslado } from '@/lib/domain/traslados';
import { deUnidadesBase } from '@/lib/domain/unidades';
import { reportePedidoAldi } from '@/lib/reports/pedidoAldi';
import { sinMarcados, type Marcas } from '@/lib/domain/marcados';

const PAGINA = 50;
const fecha = (f: string) => format(parseISO(f), "d 'de' MMM yyyy", { locale: es });

/** `'otro'` = el valor lo escribe la persona. */
type Eleccion<T> = T | 'otro';

export default function PedidoAldiPantalla() {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');
  // `undefined` = cargando.
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [guardados, setGuardados] = useState<PedidoAldi[] | undefined>(undefined);
  const [factorElegido, setFactorElegido] = useState<Eleccion<number>>(1.5);
  const [factorOtro, setFactorOtro] = useState('');
  const [diasElegidos, setDiasElegidos] = useState<Eleccion<number>>(30);
  const [diasOtro, setDiasOtro] = useState('');
  // Ajustes a mano: código → texto escrito (en la UD del producto).
  const [ajustes, setAjustes] = useState<Record<string, string>>({});
  const [visibles, setVisibles] = useState(PAGINA);
  // Ver todo el pedido, solo lo que no llega al ingreso o solo lo que hay que revisar.
  const [filtro, setFiltro] = useState<'todo' | 'urgentes' | 'revisar'>('todo');
  // Feriados (los días hábiles del período salen del calendario laboral) y factores propios; `undefined` = cargando.
  const [datosUsuario, setDatosUsuario] = useState<{ feriados: readonly string[]; factores: Record<string, number>; marcas: Marcas } | undefined>(undefined);
  const feriados = useMemo(() => datosUsuario?.feriados ?? [], [datosUsuario]);
  // Traslados: las recepciones por recibir son lo que viene en camino. `undefined` = cargando.
  const [traslados, setTraslados] = useState<RegistroTraslado[] | undefined>(undefined);
  // Consumo diario por producto (el mismo que usa el riesgo de agotamiento); `hayConsumos` es `undefined` mientras carga.
  const { riesgos, hayConsumos } = useRiesgo(es771 ? existencias : undefined);

  useEffect(() => {
    if (!uid || !es771) return;
    const bajas = [
      suscribirExistencias(uid, setExistencias),
      suscribirPedidosAldi(uid, setGuardados),
      suscribirUsuario(uid, (d) => setDatosUsuario({ feriados: d.feriados, factores: d.factoresAldi, marcas: d.codigosMarcados })),
      suscribirTraslados(uid, setTraslados),
    ];
    return () => bajas.forEach((b) => b());
  }, [uid, es771]);

  const parametros = useMemo(
    () =>
      validarParametrosAldi({
        factor: factorElegido === 'otro' ? Number(factorOtro.replace(',', '.')) : factorElegido,
        dias: diasElegidos === 'otro' ? Number(diasOtro) : diasElegidos,
      }),
    [factorElegido, factorOtro, diasElegidos, diasOtro],
  );

  const diasHabiles = useMemo(() => (parametros.ok ? diasHabilesDelPeriodo(hoyCostaRica(), parametros.valor.dias, feriados) : 0), [parametros, feriados]);

  const enCamino = useMemo(() => enCaminoPorCodigo(traslados ?? []), [traslados]);
  const calculado = useMemo(
    () =>
      // Sin los traslados y los factores propios la propuesta saldría distinta: se espera a tenerlos.
      parametros.ok && existencias && hayConsumos !== undefined && datosUsuario && traslados && diasHabiles > 0
        ? calcularPedidoAldi(
            sinMarcados(existencias, datosUsuario.marcas).map((e) => ({
              ...e,
              consumoDiario: riesgos.get(e.codigo)?.consumoDiario ?? null,
              diasAlIngreso: riesgos.get(e.codigo)?.diasAlIngreso,
              enCamino: enCamino.get(e.codigo)?.cantidad,
              factor: datosUsuario.factores[e.codigo],
            })),
            { ...parametros.valor, diasHabiles },
          )
        : null,
    [parametros, existencias, hayConsumos, riesgos, diasHabiles, enCamino, datosUsuario, traslados],
  );
  // Productos del pedido (o cubiertos) a los que se les descontó algo en camino, y las órdenes que lo traen.
  const conCamino = useMemo(() => [...(calculado?.lineas ?? []), ...(calculado?.omitidos ?? [])].filter((x) => x.enCamino), [calculado]);
  const ordenesEnCamino = useMemo(
    () => [...new Set(conCamino.flatMap((x) => enCamino.get(x.codigo)?.traslados.map((t) => `${t.ordenSAP} (${t.unidad}, ${fecha(t.fecha)})`) ?? []))],
    [conCamino, enCamino],
  );
  const lineas = useMemo(() => (calculado ? aplicarAjustes(calculado.lineas, ajustes) : []), [calculado, ajustes]);
  const resumen = resumenPedidoAldi(lineas);
  // Las líneas por revisar se cuentan sobre lo calculado: ponerlas en 0 no las saca de la lista a revisar.
  const porRevisar = useMemo(() => calculado?.lineas.filter((l) => l.criterio === 'agotadoSinConsumo') ?? [], [calculado]);
  // Lo que no llega al ingreso, primero lo que antes se acaba.
  const urgentes = useMemo(
    () => (calculado?.lineas.filter((l) => l.antesDelIngreso) ?? []).toSorted((a, b) => a.antesDelIngreso!.cobertura - b.antesDelIngreso!.cobertura),
    [calculado],
  );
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
      <Pantalla titulo="Pedido al ALDI">
        <Card className="text-sm text-text-muted">El pedido al ALDI es del Almacén Local 771.</Card>
      </Pantalla>
    );
  }
  const sesion = estado.sesion;
  const factores = datosUsuario?.factores ?? {};

  function cambiarFactor(codigo: string, factor: number | null, anterior: number | null) {
    if (!uid) return;
    const fallo = () => mostrar('No se pudo guardar el factor.', { tono: 'error' });
    void guardarFactorAldi(uid, codigo, factor).catch(fallo);
    // Con otro factor cambia lo calculado: el ajuste a mano de ese producto ya no vale.
    setAjustes((a) => {
      const resto = { ...a };
      delete resto[codigo];
      return resto;
    });
    mostrar(factor === null ? `Factor propio quitado de ${codigo}.` : `Factor propio de ${codigo}: × ${formatearNumero(factor)}.`, {
      accion: { etiqueta: 'Deshacer', alPulsar: () => void guardarFactorAldi(uid, codigo, anterior).catch(fallo) },
    });
  }
  const emisor = () => ({ usuario: sesion.nombre, unidad: sesion.unidad ?? '', generadoEn: new Date() });

  function cambiarParametro(fn: () => void) {
    fn();
    // Otro factor u otro período cambia todo lo calculado: los ajustes a mano ya no valdrían.
    setAjustes({});
    setVisibles(PAGINA);
  }

  function guardar() {
    if (!uid || !parametros.ok || lineas.length === 0) return;
    void guardarPedidoAldi(uid, { fecha: hoyCostaRica(), fechaReporteSifa: fechaReporte, factor: parametros.valor.factor, dias: parametros.valor.dias, lineas }).catch(() =>
      mostrar('No se pudo guardar el pedido.', { tono: 'error' }),
    );
    mostrar('Pedido guardado en el historial.', { tono: 'ok' });
  }

  function borrar(p: PedidoAldi) {
    if (!uid) return;
    void borrarPedidoAldi(uid, p.id).catch(() => mostrar('No se pudo borrar el pedido.', { tono: 'error' }));
    mostrar('Pedido borrado.', {
      accion: { etiqueta: 'Deshacer', alPulsar: () => void restaurarPedidoAldi(uid, p).catch(() => mostrar('No se pudo restaurar.', { tono: 'error' })) },
    });
  }

  const chip = (activo: boolean) =>
    `min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;
  const campo = 'min-h-11 w-28 rounded-xl bg-surface-2 px-3 text-sm text-text';

  return (
    <Pantalla titulo="Pedido al ALDI">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>

      <p className="text-sm text-text-muted">
        Propuesta para reponer las existencias del 771: se repone hasta lo menor entre la cuota (el tope permitido) y el consumo del período × el factor, menos la existencia y lo que viene en camino, hacia arriba a la UD entera sin pasar la cuota (un producto en 0 pide al menos 1). Los productos sin cuota que se consumen se calculan solo con el consumo. Tú la revisas y ajustas; el pedido se tramita en SIFA/SAP.
      </p>

      <VentanaAldi uid={uid} feriados={feriados} />

      <section aria-label="Parámetros del pedido" className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Factor</h2>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Factor">
            {FACTORES_ALDI.map((f) => (
              <button key={f} type="button" aria-pressed={factorElegido === f} onClick={() => cambiarParametro(() => setFactorElegido(f))} className={chip(factorElegido === f)}>
                × {formatearNumero(f)}
              </button>
            ))}
            <button type="button" aria-pressed={factorElegido === 'otro'} onClick={() => cambiarParametro(() => setFactorElegido('otro'))} className={chip(factorElegido === 'otro')}>
              Otro
            </button>
            {factorElegido === 'otro' && (
              <input
                inputMode="decimal"
                aria-label="Factor (ej. 1.75)"
                placeholder="ej. 1.75"
                value={factorOtro}
                onChange={(e) => cambiarParametro(() => setFactorOtro(e.target.value))}
                className={campo}
              />
            )}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Período que cubre el pedido</h2>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Período">
            {PERIODOS_ALDI.map((p) => (
              <button key={p.dias} type="button" aria-pressed={diasElegidos === p.dias} onClick={() => cambiarParametro(() => setDiasElegidos(p.dias))} className={chip(diasElegidos === p.dias)}>
                {p.etiqueta}
              </button>
            ))}
            <button type="button" aria-pressed={diasElegidos === 'otro'} onClick={() => cambiarParametro(() => setDiasElegidos('otro'))} className={chip(diasElegidos === 'otro')}>
              Otro
            </button>
            {diasElegidos === 'otro' && (
              <input
                inputMode="numeric"
                aria-label="Días del período"
                placeholder="días"
                value={diasOtro}
                onChange={(e) => cambiarParametro(() => setDiasOtro(e.target.value))}
                className={campo}
              />
            )}
          </div>
          <p className="text-xs text-text-muted">El consumo se calcula con los días hábiles del período. El factor es el margen de seguridad sobre el consumo; la cuota, cuando existe, nunca se pasa.</p>
        </div>

        {!parametros.ok && (
          <p role="alert" className="text-sm text-critical">
            {parametros.error}
          </p>
        )}
        {parametros.ok && diasHabiles === 0 && (
          <p role="alert" className="text-sm text-critical">
            Ese período no tiene días hábiles: elige uno más largo.
          </p>
        )}
      </section>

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
                {resumen.productos} {resumen.productos === 1 ? 'producto' : 'productos'} a pedir · {etiquetaPeriodo(parametros.valor.dias)} · × {formatearNumero(parametros.valor.factor)}
              </p>
              <p className="text-xs text-text-muted">
                {datosUsuario && datosUsuario.marcas.size > 0 && `${datosUsuario.marcas.size} código(s) marcado(s) no entran. `}Existencias del reporte de SIFA{fechaReporte ? ` del ${fecha(fechaReporte)}` : ''}. Omitidos: sin cuota ni consumo {calculado.sinCuota} · sin existencia en el reporte {calculado.sinExistencia} · sin movimiento (consumo 0) {calculado.sinMovimiento} · ya cubiertos {calculado.yaCubiertos}{calculado.porTope > 0 ? ` · pedir pasaría la cuota ${calculado.porTope}` : ''}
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
                    {filtroActivo === 'urgentes' ? 'Ver todo el pedido' : `Ver solo estos, por urgencia (${urgentes.length})`}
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

            {Object.keys(factores).length > 0 && (
              <details className="rounded-2xl bg-surface p-3 text-sm">
                <summary className="min-h-11 cursor-pointer content-center font-semibold">Productos con factor propio ({Object.keys(factores).length})</summary>
                <ul className="flex flex-col gap-1">
                  {Object.entries(factores)
                    .toSorted(([a], [b]) => a.localeCompare(b))
                    .map(([codigo, f]) => (
                      <li key={codigo} className="flex items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2">
                        <span className="min-w-0">
                          <span className="font-mono text-xs">{codigo}</span> · × {formatearNumero(f)}
                          <span className="block truncate text-xs text-text-muted">{existencias.find((e) => e.codigo === codigo)?.descripcion ?? ''}</span>
                        </span>
                        <button type="button" onClick={() => cambiarFactor(codigo, null, f)} className="min-h-11 shrink-0 rounded-xl px-3 text-xs font-semibold text-accent">
                          Quitar
                        </button>
                      </li>
                    ))}
                </ul>
              </details>
            )}

            <OmitidosAldi omitidos={calculado.omitidos} />

            {(resumen.limitadasPorCuota > 0 || resumen.sinConsumo > 0 || resumen.sinCuota > 0 || hayConsumos === false) && (
              <Card className="flex flex-col gap-1 text-xs text-text-muted">
                {hayConsumos === false && <p className="text-warning">No hay consumos cargados: todo se repone hasta la cuota. Importa el reporte de consumos de bodega para ajustar por consumo.</p>}
                {resumen.limitadasPorCuota > 0 && (
                  <p>
                    <span className="font-semibold text-warning">{resumen.limitadasPorCuota} limitadas por la cuota:</span> el consumo × factor pide más de lo permitido; puede que su cuota esté desactualizada.
                  </p>
                )}
                {resumen.sinCuota > 0 && (
                  <p>
                    <span className="font-semibold text-warning">{resumen.sinCuota} sin cuota en SIFA:</span> entran porque se consumen, calculados sin tope. Revísalos antes de tramitar.
                  </p>
                )}
                {resumen.sinConsumo > 0 && hayConsumos !== false && <p>{resumen.sinConsumo} sin consumo cargado: se repuso hasta la cuota.</p>}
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
                <Button onClick={guardar} disabled={lineas.length === 0}>
                  <Save aria-hidden className="size-4" />
                  Guardar pedido
                </Button>
                <BotonesExportar
                  deshabilitado={lineas.length === 0}
                  armar={() => reportePedidoAldi(lineas, { fecha: hoyCostaRica(), fechaReporteSifa: fechaReporte, ...parametros.valor, urgentesFuera: urgentesFuera.map((x) => x.codigo) }, emisor())}
                />
              </div>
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
                        {l.criterio === 'limitadaPorCuota' && <span className="rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">Limitada por la cuota</span>}
                        {l.criterio === 'agotadoSinConsumo' && <span className="rounded-md bg-critical/15 px-1.5 py-0.5 text-[10px] font-semibold text-critical">En 0 sin consumo: revisar</span>}
                        {l.pasaCuota && <span className="rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">En 0: pide 1 aunque pase la cuota</span>}
                        {l.criterio === 'sinCuota' && <span className="rounded-md bg-warning/15 px-1.5 py-0.5 text-[10px] font-semibold text-warning">Sin cuota</span>}
                        {l.criterio === 'sinConsumo' && <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">Sin consumo</span>}
                      </p>
                      <p className="truncate text-sm">{l.descripcion}</p>
                      {l.antesDelIngreso && <p className="rounded-md bg-critical/15 px-2 py-1 text-xs font-semibold text-critical">{textoFaltaAntes(l.antesDelIngreso)}</p>}
                      <p className="text-xs text-text-muted">
                        Cuota {l.criterio === 'sinCuota' ? '—' : formatearNumero(deUnidadesBase(l.cuota, l.ud))} · hay {formatearNumero(deUnidadesBase(l.existencia, l.ud))}
                        {l.enCamino ? ` · en camino ${formatearNumero(deUnidadesBase(l.enCamino, l.ud))}` : ''} · consumo del período {l.consumo == null ? '—' : formatearNumero(deUnidadesBase(l.consumo, l.ud))} · objetivo {formatearNumero(deUnidadesBase(l.objetivo, l.ud))} · sugerido {l.calculada} {l.ud}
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
                      {l.criterio !== 'sinConsumo' && l.criterio !== 'agotadoSinConsumo' && (
                        <FactorProducto
                          codigo={l.codigo}
                          propio={factores[l.codigo]}
                          general={parametros.valor.factor}
                          alGuardar={(f) => cambiarFactor(l.codigo, f, factores[l.codigo] ?? null)}
                          alFallar={(mensaje) => mostrar(mensaje, { tono: 'error' })}
                        />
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
                      {p.lineas.length} productos · {etiquetaPeriodo(p.dias)} · × {formatearNumero(p.factor)}
                      {p.fechaReporteSifa ? ` · SIFA del ${fecha(p.fechaReporteSifa)}` : ''}
                    </span>
                  </span>
                  <button type="button" aria-label={`Borrar el pedido del ${fecha(p.fecha)}`} onClick={() => borrar(p)} className="grid size-11 shrink-0 place-items-center rounded-xl text-text-muted hover:bg-surface-2">
                    <Trash2 aria-hidden className="size-4" />
                  </button>
                </div>
                <BotonesExportar armar={() => reportePedidoAldi(p.lineas, { fecha: p.fecha, fechaReporteSifa: p.fechaReporteSifa, factor: p.factor, dias: p.dias }, emisor())} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </Pantalla>
  );
}
