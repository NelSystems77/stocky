'use client';

import { useProductos } from '@/lib/medicamentos/useMedicamentos';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, Ban, Check, Plus } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { FormularioAgotadoManual } from '@/components/agotados/FormularioAgotadoManual';
import { Pantalla } from '@/components/layout/Pantalla';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Hoja } from '@/components/ui/Hoja';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { cerrarAgotados, confirmarAgotados, crearAgotadoManual, guardarNotas, suscribirAgotados } from '@/lib/db/agotados';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import {
  diasAgotado,
  ordenarPorRotacion,
  proponerAgotados,
  registrosACerrar,
  separarRegistros,
  type AgotadoManualValido,
  type ProductoStock,
  type RegistroAgotado,
} from '@/lib/domain/agotados';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { formatearEnUD } from '@/lib/domain/formato';
import { promediosDeConsumo } from '@/lib/domain/promedioConsumo';
import { useRiesgo } from '@/lib/riesgo/useRiesgo';
import { rangoPeriodo, type TipoPeriodo } from '@/lib/domain/periodos';
import { reporteAgotados } from '@/lib/reports/construir';
import type { FechaISO } from '@/lib/domain/types';
import { useMarcarCodigo } from '@/components/marcados/useMarcarCodigo';
import { avisosDeMarcas, sinMarcados } from '@/lib/domain/marcados';
import { useMarcas } from '@/lib/marcados/useMarcas';

const fecha = (f: FechaISO) => format(parseISO(f), "d 'de' MMM yyyy", { locale: es });
const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

function aProducto(e: Existencia): ProductoStock {
  return {
    codigo: e.codigo,
    cuota: e.cuota,
    cuotaMinima: e.cuotaMinima,
    existencia: e.existencia,
    fechaReporte: hoyCostaRica(e.actualizadoEn.toDate()),
  };
}

export default function Agotados() {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [registros, setRegistros] = useState<RegistroAgotado[] | undefined>(undefined);
  const hoy = hoyCostaRica();
  const cerrando = useRef(new Set<string>());
  const [tipoPeriodo, setTipoPeriodo] = useState<TipoPeriodo>('mes');
  const [manual, setManual] = useState(false);
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const { marcas, cargando: cargandoMarcas } = useMarcas();
  const { abrir: marcar, hoja: hojaMarcar } = useMarcarCodigo(marcas);

  useEffect(() => {
    if (!uid) return;
    const bajas = [suscribirExistencias(uid, setExistencias), suscribirAgotados(uid, setRegistros)];
    return () => bajas.forEach((b) => b());
  }, [uid]);

  const productos = useMemo(() => (existencias ?? []).map(aProducto), [existencias]);
  const seleccionables = useProductos(useMemo(() => existencias ?? [], [existencias]));
  const porCodigo = useMemo(() => new Map(seleccionables.map((e) => [e.codigo, e])), [seleccionables]);
  // Lo marcado no es un agotado real: ni se propone ni se lista (el registro guardado se conserva).
  const propuestos = useMemo(() => sinMarcados(proponerAgotados(productos, registros ?? []), marcas), [productos, registros, marcas]);
  const reales = useMemo(() => sinMarcados(registros ?? [], marcas), [registros, marcas]);
  const { activos, cerrados } = useMemo(() => separarRegistros(reales), [reales]);
  const reaparecidos = useMemo(() => avisosDeMarcas(marcas, existencias ?? []), [marcas, existencias]);

  // Lo que rota al mes (promedio de los últimos 6 meses cargados): los agotados que sí rotan van primero.
  const { consumos } = useRiesgo(existencias);
  const mensuales = useMemo(() => new Map([...promediosDeConsumo(consumos ?? new Map())].map(([codigo, p]) => [codigo, p.mensual])), [consumos]);
  const udDe = useMemo(() => new Map((existencias ?? []).map((e) => [e.codigo, e.ud])), [existencias]);
  const [soloRotan, setSoloRotan] = useState(false);
  const porConfirmar = useMemo(() => ordenarPorRotacion(propuestos, mensuales), [propuestos, mensuales]);
  const queRotan = porConfirmar.filter((x) => x.mensual !== null).length;
  const listaPorConfirmar = soloRotan ? porConfirmar.filter((x) => x.mensual !== null) : porConfirmar;
  const activosOrdenados = useMemo(() => ordenarPorRotacion(activos, mensuales), [activos, mensuales]);
  const rotacion = (codigo: string, mensual: number | null) => (mensual === null ? null : `Rota ${formatearEnUD(mensual, udDe.get(codigo) ?? 'UD')} al mes`);

  // Los registros abiertos se cierran solos cuando un reporte posterior trae existencia (idempotente).
  useEffect(() => {
    if (!uid || !registros) return;
    const pendientes = registrosACerrar(productos, registros).filter((c) => !cerrando.current.has(c.id));
    if (pendientes.length === 0) return;
    pendientes.forEach((c) => cerrando.current.add(c.id));
    void cerrarAgotados(uid, pendientes).catch(() => {
      pendientes.forEach((c) => cerrando.current.delete(c.id));
      mostrar('No se pudieron cerrar algunos agotados.', { tono: 'error' });
    });
  }, [uid, productos, registros, mostrar]);

  if (!uid) return null;

  function confirmar(items: ProductoStock[]) {
    if (!uid || items.length === 0) return;
    void confirmarAgotados(
      uid,
      items.map((p) => ({ codigo: p.codigo, fechaAgotado: p.fechaReporte })),
    ).catch(() => mostrar('No se pudo guardar el registro.', { tono: 'error' }));
    mostrar(items.length === 1 ? 'Agotado registrado.' : `${items.length} agotados registrados.`, { tono: 'ok' });
  }

  function registrarManual(v: AgotadoManualValido) {
    if (!uid) return;
    void crearAgotadoManual(uid, v).catch(() => mostrar('No se pudo guardar el registro.', { tono: 'error' }));
    mostrar('Agotado registrado.', { tono: 'ok' });
    setManual(false);
  }

  function guardar(id: string, notas: string) {
    if (!uid) return;
    void guardarNotas(uid, id, notas).catch(() => mostrar('No se pudo guardar la observación.', { tono: 'error' }));
  }

  const nombre = (codigo: string) => porCodigo.get(codigo)?.descripcion ?? 'Producto fuera del último reporte';

  return (
    <Pantalla titulo="Agotados">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>

      {existencias === undefined || registros === undefined || cargandoMarcas ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando…
        </Card>
      ) : (
        <>
          {marcas.size > 0 && (
            <Link href="/inventario/marcados/" className={`flex min-h-11 items-center gap-2 rounded-2xl bg-surface p-3 text-sm ${reaparecidos.length > 0 ? 'text-warning' : 'text-text-muted'}`}>
              <Ban aria-hidden className="size-4 shrink-0" />
              {marcas.size === 1 ? '1 código marcado no cuenta aquí' : `${marcas.size} códigos marcados no cuentan aquí`}
              {reaparecidos.length > 0 && ` · ${reaparecidos.length} con existencia: revisa`}
            </Link>
          )}

          {existencias.length === 0 && (
            <Card className="text-sm text-text-muted">Importa un reporte de existencias para detectar agotados.</Card>
          )}

          {propuestos.length > 0 && (
            <section aria-label="Por confirmar" className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Por confirmar ({propuestos.length})</h2>
                <Button variante="secundario" onClick={() => confirmar(propuestos)}>
                  Confirmar todos
                </Button>
              </div>
              <p className="text-xs text-text-muted">
                Productos con cuota y existencia 0 en el último reporte. Si uno ya no rota o se reemplazó, márcalo con el círculo tachado y dejará de contar.
              </p>
              {consumos !== undefined && (
                <>
                  <p className="text-xs">
                    {queRotan === 0 ? 'Ninguno tiene consumo cargado.' : `${queRotan} de ${propuestos.length} sí rotan (tienen consumo): van primero.`}
                  </p>
                  {queRotan > 0 && queRotan < propuestos.length && (
                    <div className="flex gap-2" role="group" aria-label="Qué ver">
                      <button type="button" aria-pressed={!soloRotan} onClick={() => setSoloRotan(false)} className={`min-h-11 rounded-full px-4 text-sm transition duration-200 ${!soloRotan ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`}>
                        Todos ({propuestos.length})
                      </button>
                      <button type="button" aria-pressed={soloRotan} onClick={() => setSoloRotan(true)} className={`min-h-11 rounded-full px-4 text-sm transition duration-200 ${soloRotan ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`}>
                        Que rotan ({queRotan})
                      </button>
                    </div>
                  )}
                </>
              )}
              <ul className="flex flex-col gap-2">
                {listaPorConfirmar.map(({ item: p, mensual }) => (
                  <li key={p.codigo} className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3">
                    <span className="min-w-0">
                      <span className="block font-mono text-xs text-text-muted">{p.codigo}</span>
                      <span className="block truncate text-sm">{nombre(p.codigo)}</span>
                      {rotacion(p.codigo, mensual) && <span className="block text-xs font-semibold text-accent">{rotacion(p.codigo, mensual)}</span>}
                      <span className="block text-xs text-text-muted">Reporte del {fecha(p.fechaReporte)}</span>
                    </span>
                    <span className="flex shrink-0 gap-1">
                    <button
                      type="button"
                      aria-label={`Marcar ${p.codigo} como sin rotación o reemplazado`}
                      onClick={() => marcar({ codigo: p.codigo, descripcion: nombre(p.codigo) })}
                      className="grid size-11 place-items-center rounded-xl bg-surface-2 text-text-muted"
                    >
                      <Ban aria-hidden className="size-5" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Confirmar agotado ${p.codigo}`}
                      onClick={() => confirmar([p])}
                      className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-bg"
                    >
                      <Check aria-hidden className="size-5" />
                    </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-label="Agotados activos" className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Activos ({activos.length})</h2>
              <Button variante="secundario" onClick={() => setManual(true)}>
                <Plus aria-hidden className="size-4" />
                Registrar a mano
              </Button>
            </div>
            {activos.length === 0 ? (
              <p className="text-sm text-text-muted">No hay agotados registrados.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {activosOrdenados.map(({ item: r, mensual }) => (
                  <FilaRegistro
                    key={r.id}
                    r={r}
                    nombre={nombre(r.codigo)}
                    rotacion={rotacion(r.codigo, mensual)}
                    hoy={hoy}
                    alGuardar={(t) => guardar(r.id, t)}
                    alMarcar={() => marcar({ codigo: r.codigo, descripcion: nombre(r.codigo) })}
                  />
                ))}
              </ul>
            )}
          </section>

          {(reales.length > 0) && (
            <section aria-label="Reporte de agotados" className="flex flex-col gap-3 rounded-2xl bg-surface p-3">
              <h2 className="text-lg font-semibold">Reporte</h2>
              <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Período del reporte">
                {(
                  [
                    ['semana', 'Esta semana'],
                    ['mes', 'Este mes'],
                    ['personalizado', 'Personalizado'],
                  ] as const
                ).map(([id, etiqueta]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={tipoPeriodo === id}
                    onClick={() => setTipoPeriodo(id)}
                    className={`min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${tipoPeriodo === id ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`}
                  >
                    {etiqueta}
                  </button>
                ))}
              </div>
              {tipoPeriodo === 'personalizado' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-xs text-text-muted">
                    Desde
                    <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text" />
                  </label>
                  <label className="flex flex-col gap-1 text-xs text-text-muted">
                    Hasta
                    <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text" />
                  </label>
                </div>
              )}
              <BotonesExportar
                armar={() => {
                  const periodo = rangoPeriodo(tipoPeriodo, hoy, desde, hasta);
                  if (!periodo || estado.fase !== 'listo') return null;
                  const descripciones = new Map(seleccionables.map((e) => [e.codigo, e.descripcion]));
                  return reporteAgotados(reales, descripciones, periodo, hoy, {
                    usuario: estado.sesion.nombre,
                    unidad: estado.sesion.unidad ?? '',
                    generadoEn: new Date(),
                  });
                }}
              />
            </section>
          )}

          {cerrados.length > 0 && (
            <section aria-label="Reabastecidos" className="flex flex-col gap-2">
              <h2 className="text-lg font-semibold">Reabastecidos ({cerrados.length})</h2>
              <ul className="flex flex-col gap-2">
                {cerrados.map((r) => (
                  <FilaRegistro key={r.id} r={r} nombre={nombre(r.codigo)} hoy={hoy} alGuardar={(t) => guardar(r.id, t)} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {hojaMarcar}

      <Hoja abierta={manual} alCerrar={() => setManual(false)} titulo="Registrar un agotado">
        <FormularioAgotadoManual existencias={seleccionables} registros={registros ?? []} hoy={hoy} alGuardar={registrarManual} />
      </Hoja>
    </Pantalla>
  );
}

function FilaRegistro({ r, nombre, hoy, alGuardar, alMarcar, rotacion }: { r: RegistroAgotado; nombre: string; hoy: FechaISO; alGuardar: (notas: string) => void; alMarcar?: () => void; rotacion?: string | null }) {
  const [notas, setNotas] = useState(r.notas);
  return (
    <li className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
      <span className="block font-mono text-xs text-text-muted">{r.codigo}</span>
      <span className="block text-sm">{nombre}</span>
      {rotacion && <span className="block text-xs font-semibold text-accent">{rotacion}</span>}
      <p className="text-xs text-text-muted">
        Agotado desde el {fecha(r.fechaAgotado)}
        {r.fechaIngreso === null ? (
          <>
            {' · '}
            <span className="font-semibold text-critical">{dias(diasAgotado(r, hoy))} agotado</span>
          </>
        ) : (
          <>
            {' · Ingresó el '}
            {fecha(r.fechaIngreso)} · {dias(diasAgotado(r, hoy))} agotado
          </>
        )}
      </p>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Observaciones
        <textarea
          value={notas}
          maxLength={500}
          rows={2}
          onChange={(e) => setNotas(e.target.value)}
          onBlur={() => notas !== r.notas && alGuardar(notas)}
          className="w-full rounded-xl bg-surface-2 p-2 text-sm text-text"
        />
      </label>
      {alMarcar && (
        <button type="button" onClick={alMarcar} className="inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
          <Ban aria-hidden className="size-4" />
          Ya no rota o se reemplazó
        </button>
      )}
    </li>
  );
}
