'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, Save, Trash2, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Pantalla } from '@/components/layout/Pantalla';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { leerLotes } from '@/lib/db/lotes';
import { borrarPedido772, guardarPedido772, suscribirPedidos772, type Pedido772 } from '@/lib/db/pedidos772';
import { guardarGrupo772, suscribirUsuario, type DatosUsuario } from '@/lib/db/usuario';
import { coincide } from '@/lib/domain/busqueda';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { formatearNumero } from '@/lib/domain/formato';
import type { LoteGuardado } from '@/lib/domain/lotes';
import { sinMarcados } from '@/lib/domain/marcados';
import {
  armarPedido772,
  DIAS_COBERTURA_772,
  ETIQUETA_GRUPO_772,
  FACTORES_772,
  grupoDe,
  grupoDeSemana,
  GRUPOS_772,
  lineaDe,
  paraEnviar,
  proponer772,
  proximoMiercoles,
  sobraPorVencer,
  type Grupo772,
  type Linea772,
  type Producto772,
} from '@/lib/domain/pedido772';
import { promediosDeConsumo } from '@/lib/domain/promedioConsumo';
import { deUnidadesBase } from '@/lib/domain/unidades';
import { reportePedido772 } from '@/lib/reports/pedido772';
import { useRiesgo } from '@/lib/riesgo/useRiesgo';

const PAGINA = 50;
const fechaLarga = (f: string) => format(parseISO(f), "EEEE d 'de' MMMM", { locale: es });

export default function Pedido772Pantalla() {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es772 = estado.fase === 'listo' && (estado.sesion.unidad === '772' || estado.sesion.rol === 'superadmin');
  // `undefined` = cargando.
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [datos, setDatos] = useState<DatosUsuario | undefined>(undefined);
  const [lotes, setLotes] = useState<LoteGuardado[]>([]);
  const [guardados, setGuardados] = useState<Pedido772[]>([]);
  const { consumos, hayConsumos } = useRiesgo(es772 ? existencias : undefined);
  const [fecha, setFecha] = useState(() => proximoMiercoles(hoyCostaRica()));
  const [grupoElegido, setGrupoElegido] = useState<Grupo772 | null>(null);
  const [factor, setFactor] = useState<number>(1.25);
  const [factorOtro, setFactorOtro] = useState<string | null>(null);
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const [quitadas, setQuitadas] = useState<ReadonlySet<string>>(new Set());
  const [agregadas, setAgregadas] = useState<string[]>([]);
  const [consulta, setConsulta] = useState('');
  const [visibles, setVisibles] = useState(PAGINA);

  useEffect(() => {
    if (!uid || !es772) return;
    let vivo = true;
    leerLotes(uid).then(
      (l) => vivo && setLotes(l),
      () => undefined,
    );
    const bajas = [suscribirExistencias(uid, setExistencias), suscribirUsuario(uid, setDatos), suscribirPedidos772(uid, setGuardados)];
    return () => {
      vivo = false;
      bajas.forEach((b) => b());
    };
  }, [uid, es772]);

  const grupo = grupoElegido ?? grupoDeSemana(fecha);
  const factorUsado = factorOtro === null ? factor : Number(factorOtro.replace(',', '.'));
  const factorValido = Number.isFinite(factorUsado) && factorUsado > 0 && factorUsado <= 10;

  const productos = useMemo<Producto772[]>(() => {
    if (!existencias || !datos) return [];
    const promedios = promediosDeConsumo(consumos ?? new Map(), datos.feriados, { ventana: 92 });
    return sinMarcados(existencias, datos.codigosMarcados).map((e) => ({ ...e, consumoMensual: promedios.get(e.codigo)?.mensual ?? null }));
  }, [existencias, datos, consumos]);
  const porCodigo = useMemo(() => new Map(productos.map((p) => [p.codigo, p])), [productos]);
  const grupos = useMemo(() => datos?.grupos772 ?? new Map<string, Grupo772>(), [datos]);

  const propuesta = useMemo(
    () => (factorValido ? proponer772(productos.filter((p) => grupoDe(p, grupos) === grupo), factorUsado) : []),
    [productos, grupos, grupo, factorUsado, factorValido],
  );
  const lineas = useMemo(
    () =>
      armarPedido772(propuesta, {
        cantidades,
        quitadas,
        agregadas: agregadas.flatMap((c) => {
          const p = porCodigo.get(c);
          return p ? [lineaDe(p, factorValido ? factorUsado : 1)] : [];
        }),
      }),
    [propuesta, cantidades, quitadas, agregadas, porCodigo, factorUsado, factorValido],
  );
  const enviar = paraEnviar(lineas);
  const enLista = useMemo(() => new Set(lineas.map((l) => l.codigo)), [lineas]);
  const resultados = consulta.trim().length < 2 ? [] : productos.filter((p) => !enLista.has(p.codigo) && coincide(consulta, p.codigo, p.descripcion)).slice(0, 8);
  const vencen = useMemo(() => {
    const hoy = hoyCostaRica();
    const porProducto = new Map<string, LoteGuardado[]>();
    for (const l of lotes) if (l.estado === 'activo') porProducto.set(l.codigo, [...(porProducto.get(l.codigo) ?? []), l]);
    return new Map([...porProducto].map(([codigo, l]) => [codigo, sobraPorVencer(l, porCodigo.get(codigo)?.consumoMensual, hoy)]));
  }, [lotes, porCodigo]);

  if (estado.fase !== 'listo' || !uid) return null;
  if (!es772) {
    return (
      <Pantalla titulo="Pedido semanal">
        <Card className="text-sm text-text-muted">El pedido semanal es de la farmacia 772.</Card>
      </Pantalla>
    );
  }
  const sesion = estado.sesion;
  const emisor = () => ({ usuario: sesion.nombre, unidad: sesion.unidad ?? '', generadoEn: new Date() });
  const lineasPedido = () => enviar.map((l) => ({ codigo: l.codigo, descripcion: l.descripcion, ud: l.ud, cantidad: l.cantidad }));

  function reiniciar() {
    setCantidades({});
    setQuitadas(new Set());
    setAgregadas([]);
    setVisibles(PAGINA);
  }

  function quitar(l: Linea772) {
    setQuitadas((q) => new Set(q).add(l.codigo));
    mostrar(`${l.codigo} quitado del pedido.`, {
      accion: {
        etiqueta: 'Deshacer',
        alPulsar: () =>
          setQuitadas((q) => {
            const n = new Set(q);
            n.delete(l.codigo);
            return n;
          }),
      },
    });
  }

  function agregar(codigo: string) {
    setAgregadas((a) => (a.includes(codigo) ? a : [codigo, ...a]));
    setQuitadas((q) => {
      const n = new Set(q);
      n.delete(codigo);
      return n;
    });
    setConsulta('');
  }

  function guardar() {
    if (!uid || enviar.length === 0) return;
    const pedido: Pedido772 = { id: crypto.randomUUID(), fecha, grupo, factor: factorUsado, lineas: lineasPedido() };
    const fallo = () => mostrar('No se pudo guardar el pedido.', { tono: 'error' });
    void guardarPedido772(uid, pedido).catch(fallo);
    mostrar('Pedido guardado.', { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => void borrarPedido772(uid, pedido.id).catch(fallo) } });
  }

  function borrar(p: Pedido772) {
    if (!uid) return;
    const fallo = () => mostrar('No se pudo cambiar el pedido.', { tono: 'error' });
    void borrarPedido772(uid, p.id).catch(fallo);
    mostrar('Pedido borrado.', { accion: { etiqueta: 'Deshacer', alPulsar: () => void guardarPedido772(uid, p).catch(fallo) } });
  }

  const chip = (activo: boolean) => `min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;
  const enUD = (base: number, ud: string) => formatearNumero(deUnidadesBase(base, ud));

  return (
    <Pantalla titulo="Pedido semanal">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">
        A pedir = consumo de {DIAS_COBERTURA_772} días × factor − existencia. Cada grupo se pide cada dos semanas. Tú agregas, quitas y cambias lo que quieras.
      </p>

      <section aria-label="Parámetros" className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
        <label className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          Día del pedido
          <input
            type="date"
            value={fecha}
            onChange={(e) => {
              if (!e.target.value) return;
              setFecha(e.target.value);
              reiniciar();
            }}
            className="min-h-11 rounded-xl bg-surface-2 px-3 font-normal text-text"
          />
          <span className="font-normal text-text-muted">{fechaLarga(fecha)}</span>
        </label>
        <p className="text-xs text-text-muted">Si es feriado, adelanta o atrasa la fecha; el grupo es el de esa semana.</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Grupo">
          {GRUPOS_772.map((g) => (
            <button
              key={g}
              type="button"
              aria-pressed={grupo === g}
              onClick={() => {
                setGrupoElegido(g);
                reiniciar();
              }}
              className={chip(grupo === g)}
            >
              {ETIQUETA_GRUPO_772[g]}
              {grupoDeSemana(fecha) === g ? ' · toca' : ''}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Factor">
          {FACTORES_772.map((f) => (
            <button key={f} type="button" aria-pressed={factorOtro === null && factor === f} onClick={() => { setFactor(f); setFactorOtro(null); setCantidades({}); }} className={chip(factorOtro === null && factor === f)}>
              × {formatearNumero(f)}
            </button>
          ))}
          <button type="button" aria-pressed={factorOtro !== null} onClick={() => setFactorOtro('')} className={chip(factorOtro !== null)}>
            Otro
          </button>
          {factorOtro !== null && <input inputMode="decimal" aria-label="Factor" value={factorOtro} onChange={(e) => { setFactorOtro(e.target.value); setCantidades({}); }} className="min-h-11 w-24 rounded-xl bg-surface-2 px-3 text-sm text-text" />}
        </div>
      </section>

      {existencias === undefined || !datos ? (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Cargando…
        </Card>
      ) : existencias.length === 0 || hayConsumos === false ? (
        <Card className="text-sm text-text-muted">
          Para proponer el pedido necesitas las existencias y los consumos de tu despacho.{' '}
          <Link href="/importar/" className="font-semibold text-accent">
            Importar reportes
          </Link>
          .
        </Card>
      ) : (
        <>
          <Card className="flex flex-col gap-1 text-sm">
            <p className="font-semibold">
              {enviar.length} {enviar.length === 1 ? 'línea' : 'líneas'} · {ETIQUETA_GRUPO_772[grupo]}
            </p>
            <p className="text-xs text-text-muted">En el orden de los códigos de SIFA.</p>
          </Card>

          <label className="flex flex-col gap-1 text-xs text-text-muted">
            Agregar cualquier producto (de cualquier grupo)
            <input value={consulta} onChange={(e) => setConsulta(e.target.value)} placeholder="Código o nombre" autoComplete="off" className="min-h-11 rounded-2xl bg-surface-2 px-3 text-sm text-text" />
          </label>
          {resultados.length > 0 && (
            <ul className="flex flex-col gap-1">
              {resultados.map((p) => (
                <li key={p.codigo}>
                  <button type="button" onClick={() => agregar(p.codigo)} className="flex min-h-11 w-full flex-col rounded-xl bg-surface-2 px-3 py-1 text-left">
                    <span className="font-mono text-xs text-text-muted">
                      {p.codigo} · {p.ud} · {ETIQUETA_GRUPO_772[grupoDe(p, grupos)]}
                    </span>
                    <span className="truncate text-sm">{p.descripcion}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <section aria-label="Guardar y exportar" className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
            <Button onClick={guardar} disabled={enviar.length === 0} className="self-start">
              <Save aria-hidden className="size-4" />
              Guardar pedido
            </Button>
            <BotonesExportar deshabilitado={enviar.length === 0} armar={() => reportePedido772(lineasPedido(), { fecha, grupo }, emisor())} />
          </section>

          {lineas.length === 0 ? (
            <Card className="text-center text-sm text-text-muted">No hay nada que pedir de este grupo.</Card>
          ) : (
            <ul className="flex flex-col gap-2">
              {lineas.slice(0, visibles).map((l) => {
                const sobra = vencen.get(l.codigo) ?? 0;
                const p = porCodigo.get(l.codigo);
                return (
                  <li key={l.codigo} className={`flex flex-col gap-1 rounded-2xl bg-surface p-3 ${l.revisar ? 'border-l-4 border-critical' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm">{l.codigo}</span>
                        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{l.ud}</span>
                        {l.manual && <span className="rounded-md bg-info/15 px-1.5 py-0.5 text-[10px] font-semibold text-info">Agregado</span>}
                        {l.revisar && <span className="rounded-md bg-critical/15 px-1.5 py-0.5 text-[10px] font-semibold text-critical">En 0 sin consumo: revisar</span>}
                      </p>
                      <button type="button" aria-label={`Quitar ${l.codigo}`} onClick={() => quitar(l)} className="grid size-11 shrink-0 place-items-center rounded-xl text-text-muted">
                        <X aria-hidden className="size-4" />
                      </button>
                    </div>
                    <p className="text-sm">{l.descripcion}</p>
                    <p className="text-xs text-text-muted">
                      Hay {enUD(l.existencia, l.ud)}
                      {l.consumo !== null && ` · gasta ${enUD(l.consumo, l.ud)} en ${DIAS_COBERTURA_772} días`}
                      {l.alcanza !== null && ` · alcanza ${l.alcanza} días`}
                      {l.cuota > 0 && ` · cuota ${enUD(l.cuota, l.ud)}`}
                    </p>
                    {sobra > 0 && (
                      <p className="rounded-md bg-warning/15 px-2 py-1 text-xs font-semibold text-warning">
                        De lo que hay, {enUD(sobra, l.ud)} podría vencer sin gastarse: revisa antes de pedir.
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="flex items-center gap-2 text-sm">
                        <span className="text-xs text-text-muted">A pedir ({l.ud})</span>
                        <input
                          inputMode="decimal"
                          aria-label={`A pedir de ${l.codigo}`}
                          value={cantidades[l.codigo] ?? String(l.calculada)}
                          onChange={(e) => setCantidades((c) => ({ ...c, [l.codigo]: e.target.value }))}
                          className="min-h-11 w-24 rounded-xl bg-surface-2 px-3 text-right tabular-nums text-text"
                        />
                      </label>
                      {p && (
                        <select
                          aria-label={`Grupo de ${l.codigo}`}
                          value={grupoDe(p, grupos)}
                          onChange={(e) => void guardarGrupo772(uid, l.codigo, e.target.value as Grupo772).catch(() => mostrar('No se pudo cambiar el grupo.', { tono: 'error' }))}
                          className="min-h-11 rounded-xl bg-surface-2 px-2 text-xs text-text-muted"
                        >
                          {GRUPOS_772.map((g) => (
                            <option key={g} value={g}>
                              {ETIQUETA_GRUPO_772[g]}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          {lineas.length > visibles && (
            <button type="button" onClick={() => setVisibles((v) => v + PAGINA)} className="min-h-11 rounded-2xl bg-surface-2 text-sm font-semibold">
              Mostrar más ({lineas.length - visibles})
            </button>
          )}
        </>
      )}

      {guardados.length > 0 && (
        <section aria-label="Pedidos guardados" className="mt-4 flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Pedidos guardados</h2>
          <ul className="flex flex-col gap-2">
            {guardados.map((p) => (
              <li key={p.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm">
                    <span className="block font-semibold">{fechaLarga(p.fecha)}</span>
                    <span className="block text-xs text-text-muted">
                      {ETIQUETA_GRUPO_772[p.grupo]} · {p.lineas.length} líneas
                    </span>
                  </span>
                  <button type="button" aria-label={`Borrar el pedido del ${p.fecha}`} onClick={() => borrar(p)} className="grid size-11 shrink-0 place-items-center rounded-xl text-text-muted">
                    <Trash2 aria-hidden className="size-4" />
                  </button>
                </div>
                <BotonesExportar armar={() => reportePedido772(p.lineas, { fecha: p.fecha, grupo: p.grupo }, emisor())} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </Pantalla>
  );
}
