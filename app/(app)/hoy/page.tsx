'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { AlertTriangle, ArrowRightLeft, Ban, CalendarClock, ClipboardCheck, Clock, FileClock, PackageCheck, PackageMinus, PackageX, Scale, Upload } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Pantalla } from '@/components/layout/Pantalla';
import { Card } from '@/components/ui/Card';
import { SeccionPedidosEnvios } from '@/components/pedidos/SeccionPedidosEnvios';
import { SeccionTareasHoy } from '@/components/tareas/SeccionTareasHoy';
import { ChipAlerta } from '@/components/ui/ChipAlerta';
import { useAuth } from '@/lib/auth/AuthProvider';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { suscribirUltimaCargaConsumos } from '@/lib/db/consumos';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { suscribirImportacionesRecientes, suscribirUltimaImportacion, type Importacion } from '@/lib/db/importaciones';
import { cambioAbastecimiento, fotoAbastecimiento, fotoPrevia, resumirAbastecimiento } from '@/lib/domain/abastecimiento';
import { TarjetaAbastecimiento } from '@/components/hoy/TarjetaAbastecimiento';
import { suscribirPreconteos } from '@/lib/db/preconteos';
import { resumenEntregasPendientes, type RegistroPreconteo } from '@/lib/domain/preconteo';
import { suscribirTraslados } from '@/lib/db/traslados';
import { trasladosPendientes, type RegistroTraslado } from '@/lib/domain/traslados';
import { estadoConsumos } from '@/lib/domain/reporteDesactualizado';
import { estadoStock } from '@/lib/domain/stock';
import { contarPendientes, vistaPedidosEnvios } from '@/lib/domain/pedidosEnvios';
import { usePedidosEnvios } from '@/lib/pedidos/usePedidosEnvios';
import { contarUrgentes } from '@/lib/domain/vencimientos';
import { useVencimientos } from '@/lib/vencimientos/useVencimientos';
import { useRiesgo } from '@/lib/riesgo/useRiesgo';
import { nombreExistencias } from '@/lib/pdf/tipoArchivo';
import { avisosDeMarcas, sinMarcados } from '@/lib/domain/marcados';
import { useMarcas } from '@/lib/marcados/useMarcas';
import { ETIQUETA_GRUPO_772, proximoMiercoles, tiposDeSemana } from '@/lib/domain/pedido772';
import { useDesabastos } from '@/lib/desabastos/useDesabastos';
import { entradasPorRevisar } from '@/lib/domain/desabastos';

function saludo(ahora: Date): string {
  const hora = Number(
    new Intl.DateTimeFormat('es-CR', { hour: '2-digit', hour12: false, timeZone: 'America/Costa_Rica' }).format(ahora),
  );
  if (hora < 12) return 'Buenos días';
  if (hora < 18) return 'Buenas tardes';
  return 'Buenas noches';
}

const ETIQUETA_TIPO = {
  productosEnDespacho: 'Productos en despacho',
  consumosBodega: 'Consumos',
  lotesVencimientos: 'Lotes y vencimientos',
} as const;

export default function Hoy() {
  const { estado } = useAuth();
  // `undefined` = todavía cargando; `null` = no hay importaciones.
  const [ultima, setUltima] = useState<Importacion | null | undefined>(undefined);
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [recientes, setRecientes] = useState<Importacion[]>([]);
  const [traslados, setTraslados] = useState<RegistroTraslado[] | undefined>(undefined);
  const [entregas, setEntregas] = useState<RegistroPreconteo[] | undefined>(undefined);
  // `undefined` = cargando; `null` = nunca se cargó un reporte de consumos.
  const [ultimaCargaConsumos, setUltimaCargaConsumos] = useState<string | null | undefined>(undefined);
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');

  useEffect(() => {
    if (!uid) return;
    const bajas = [suscribirUltimaImportacion(uid, setUltima), suscribirExistencias(uid, setExistencias), suscribirImportacionesRecientes(uid, 12, setRecientes)];
    if (es771) bajas.push(suscribirTraslados(uid, setTraslados), suscribirPreconteos(uid, setEntregas), suscribirUltimaCargaConsumos(uid, setUltimaCargaConsumos));
    return () => bajas.forEach((b) => b());
  }, [uid, es771]);

  const pe = usePedidosEnvios();
  // `null` mientras carga o si aún no hay pedidos ni envíos cargados.
  const pedidosEnvios = useMemo(() => {
    if (!pe.aplica || pe.cargando || pe.programados.length === 0) return null;
    return contarPendientes(vistaPedidosEnvios(pe.programados, pe.seguimientos, hoyCostaRica(), pe.feriados));
  }, [pe.aplica, pe.cargando, pe.programados, pe.seguimientos, pe.feriados]);

  const venc = useVencimientos();
  // `null` mientras carga o si aún no hay lotes cargados.
  const vencimientos = venc.cargando || venc.lotes.length === 0 ? null : contarUrgentes(venc.resumen);
  // Lotes contra existencias de SIFA: `null` si no se pueden comparar (faltan reportes o son de distinta fecha).
  const diferenciasLotes = venc.cargando || !venc.sifa.comparable ? null : venc.sifa.total;

  const { riesgos, hayConsumos, consumos: cargasDeConsumo } = useRiesgo(existencias);
  const { marcas } = useMarcas();

  // `null` mientras no haya existencias importadas (el chip muestra un guion, sin color de alerta).
  const conteos = useMemo(() => {
    if (!existencias || existencias.length === 0) return { agotados: null, bajos: null };
    let agotados = 0;
    let bajos = 0;
    for (const p of sinMarcados(existencias, marcas)) {
      const e = estadoStock(p);
      if (e === 'agotado') agotados++;
      else if (e === 'bajo') bajos++;
    }
    return { agotados, bajos };
  }, [existencias, marcas]);

  // Abastecimiento contra la cuota (sin los productos marcados, igual que Agotados); `null` sin existencias con cuota.
  const abastecimiento = useMemo(() => {
    if (!existencias || existencias.length === 0) return null;
    const excluir = new Set(marcas.keys());
    const resumen = resumirAbastecimiento(fotoAbastecimiento(existencias), excluir);
    if (!resumen) return null;
    const reporte = existencias.reduce((max, e) => (e.actualizadoEn.toMillis() > max.toMillis() ? e.actualizadoEn : max), existencias[0]!.actualizadoEn).toDate();
    const previa = fotoPrevia(recientes.map((i) => ({ tipoReporte: i.tipoReporte, fechaReporte: i.fechaReporte.toDate(), abastecimiento: i.abastecimiento })), reporte);
    const resumenPrevio = previa?.abastecimiento ? resumirAbastecimiento(previa.abastecimiento, excluir) : null;
    return {
      resumen,
      reporte: hoyCostaRica(reporte),
      cambio: cambioAbastecimiento(resumen, resumenPrevio),
      desde: previa && resumenPrevio ? hoyCostaRica(previa.fechaReporte) : null,
      sinCuota: existencias.filter((e) => !(e.cuota !== undefined && e.cuota > 0) && !marcas.has(e.codigo)).length,
    };
  }, [existencias, recientes, marcas]);

  // `null` sin consumos importados: no se calcula riesgo.
  const enRiesgo = useMemo(() => {
    if (!hayConsumos) return null;
    let n = 0;
    for (const [codigo, a] of riesgos) if (!marcas.has(codigo) && (a.nivel === 'critico' || a.nivel === 'riesgo')) n++;
    return n;
  }, [riesgos, hayConsumos, marcas]);

  // Códigos marcados que volvieron a tener existencia o consumo: hay que decidir si siguen marcados.
  const reaparecidos = useMemo(() => avisosDeMarcas(marcas, existencias ?? [], cargasDeConsumo).length, [marcas, existencias, cargasDeConsumo]);

  // Desabastos a los que les entró producto: falta decidir si se levanta la marca.
  const desabastos = useDesabastos();
  const entraron = useMemo(
    () => entradasPorRevisar(desabastos ?? [], (existencias ?? []).map((e) => ({ codigo: e.codigo, existencia: e.existencia, fecha: hoyCostaRica(e.actualizadoEn.toDate()) })), traslados ?? []).length,
    [desabastos, existencias, traslados],
  );

  if (estado.fase !== 'listo') return null;
  const { sesion } = estado;

  // Entregas de preconteo que todavía no han vuelto (solo el 771); `null` mientras carga.
  const entregasPendientes = entregas === undefined ? null : resumenEntregasPendientes(entregas, hoyCostaRica());

  // Alerta A8: más de 8 días sin cargar consumos (solo el 771 los carga).
  const consumos = ultimaCargaConsumos === undefined ? null : estadoConsumos(ultimaCargaConsumos, hoyCostaRica());

  const ahora = new Date();
  const fecha = format(parseISO(hoyCostaRica(ahora)), "EEEE d 'de' MMMM", { locale: es });

  return (
    <Pantalla titulo={`${saludo(ahora)}, ${sesion.nombre.split(' ')[0] ?? ''}`}>
      <p className="-mt-3 text-sm text-text-muted first-letter:uppercase">{fecha}</p>

      {sesion.unidad === '772' && (
        <Link href="/inventario/pedido-772/" className="flex min-h-11 flex-col rounded-2xl bg-surface p-4">
          <span className="font-semibold text-accent">Pedido semanal al 771</span>
          <span className="text-sm text-text-muted">
            Miércoles {format(parseISO(proximoMiercoles(hoyCostaRica(ahora))), "d 'de' MMMM", { locale: es })}: {tiposDeSemana(proximoMiercoles(hoyCostaRica(ahora))).map((t) => ETIQUETA_GRUPO_772[t]).join(' y ')}
          </span>
        </Link>
      )}

      {abastecimiento && <TarjetaAbastecimiento resumen={abastecimiento.resumen} cambio={abastecimiento.cambio} desde={abastecimiento.desde} reporte={abastecimiento.reporte} sinCuota={abastecimiento.sinCuota} />}

      <section aria-label="Alertas" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <ChipAlerta href="/inventario/agotados/" etiqueta="Agotados" valor={conteos.agotados} tono="critical" icono={PackageX} />
        <ChipAlerta href="/inventario/" etiqueta="Bajos" valor={conteos.bajos} tono="low" icono={PackageMinus} />
        <ChipAlerta href="/inventario/vencimientos/" etiqueta="Vencimientos" valor={vencimientos} tono="critical" icono={Clock} />
        <ChipAlerta href="/inventario/vencimientos/#diferencias" etiqueta="Lotes vs SIFA" valor={diferenciasLotes} tono="warning" icono={Scale} />
        <ChipAlerta href="/inventario/" etiqueta="Riesgo de agotamiento" valor={enRiesgo} tono="warning" icono={AlertTriangle} />
        {entraron > 0 && <ChipAlerta href="/inventario/desabastos/" etiqueta="Desabastos con entrada" valor={entraron} tono="info" icono={PackageCheck} />}
        {reaparecidos > 0 && <ChipAlerta href="/inventario/marcados/" etiqueta="Marcados para revisar" valor={reaparecidos} tono="warning" icono={Ban} />}
        {es771 && (
          <ChipAlerta href="/registros/traslados/" etiqueta="Traslados pendientes" valor={traslados === undefined ? null : trasladosPendientes(traslados).length} tono="info" icono={ArrowRightLeft} />
        )}
        {es771 && <ChipAlerta href="/agenda/" etiqueta="Pedidos y envíos" valor={pedidosEnvios} tono="info" icono={CalendarClock} />}
        {es771 && (
          <ChipAlerta
            href="/registros/preconteo/"
            etiqueta="Entregas sin recibir"
            valor={entregasPendientes === null ? null : entregasPendientes.total}
            tono="info"
            icono={ClipboardCheck}
            detalle={
              entregasPendientes && entregasPendientes.total > 0
                ? `la más antigua, hace ${entregasPendientes.masAntiguaDias} ${entregasPendientes.masAntiguaDias === 1 ? 'día' : 'días'}`
                : undefined
            }
          />
        )}
        {es771 && consumos && (
          <ChipAlerta
            href="/importar/"
            etiqueta="Consumos sin actualizar"
            valor={consumos.tipo === 'desactualizado' ? consumos.dias : consumos.tipo === 'alDia' ? 0 : null}
            tono="warning"
            icono={FileClock}
            detalle={
              consumos.tipo === 'desactualizado'
                ? 'días sin cargar: importa el reporte'
                : consumos.tipo === 'alDia'
                  ? `al día (hace ${consumos.dias} ${consumos.dias === 1 ? 'día' : 'días'})`
                  : 'aún no hay consumos cargados'
            }
          />
        )}
      </section>

      {ultima === null && (
        <Card className="flex flex-col items-start gap-3">
          <p className="font-semibold">Todavía no hay reportes cargados</p>
          <p className="text-sm text-text-muted">
            Importa tu primer PDF de SIFA para ver vencimientos, riesgo de agotamiento y bajos.
          </p>
          <Link
            href="/importar/"
            className="inline-flex min-h-11 items-center gap-2 rounded-2xl bg-accent px-4 text-sm font-semibold text-bg"
          >
            <Upload aria-hidden className="size-4" />
            Importar reporte
          </Link>
        </Card>
      )}
      {ultima && (
        <Card className="flex items-center justify-between gap-3 text-sm">
          <div>
            <p className="font-semibold">Último reporte: {ultima.tipoReporte === 'existenciasDespacho' ? nombreExistencias(estado.fase === 'listo' ? estado.sesion.unidad : null) : ETIQUETA_TIPO[ultima.tipoReporte]}</p>
            <p className="text-text-muted">
              {format(ultima.fechaReporte.toDate(), "d 'de' MMMM yyyy", { locale: es })} · {ultima.filas} {ultima.tipoReporte === 'lotesVencimientos' ? 'lotes' : 'productos'}
            </p>
          </div>
          <Link href="/importar/" className="inline-flex min-h-11 items-center rounded-2xl bg-surface-2 px-4 font-semibold">
            Importar
          </Link>
        </Card>
      )}

      <SeccionPedidosEnvios />

      <SeccionTareasHoy />
    </Pantalla>
  );
}
