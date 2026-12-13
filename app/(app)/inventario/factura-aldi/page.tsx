'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { ArrowLeft, Trash2, Upload } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { Pantalla } from '@/components/layout/Pantalla';
import { BotonesExportar } from '@/components/reportes/BotonesExportar';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/lib/auth/AuthProvider';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { coincide } from '@/lib/domain/busqueda';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { resumirFactura, revisarLotes, textoCondicion, unirLineasFactura } from '@/lib/domain/facturaAldi';
import { formatearNumero } from '@/lib/domain/formato';
import { parsearFacturaAldi, type FacturaLeida } from '@/lib/pdf/facturaAldi';
import { leerPdfEnNavegador } from '@/lib/pdf/leerPdf';
import { ErrorReporte } from '@/lib/pdf/tipos';
import { reporteMemorandoAldi } from '@/lib/reports/memorandoAldi';

const PAGINA = 50;
const dia = (f: string) => format(parseISO(f), 'd MMM yyyy', { locale: es });

type Vista = 'enCero' | 'ingresan';

/** Factura(s) de despacho del ALDI: qué ingresó, cuánto y con qué vencimiento, y el memorando de lo que llegó en 0. Solo 771. */
export default function FacturaAldiPantalla() {
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const es771 = estado.fase === 'listo' && (estado.sesion.unidad === '771' || estado.sesion.rol === 'superadmin');
  // Las facturas se leen en el dispositivo y no se guardan: solo duran mientras la pantalla está abierta.
  const [leidas, setLeidas] = useState<{ nombre: string; factura: FacturaLeida }[]>([]);
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  const [leyendo, setLeyendo] = useState(false);
  const [errores, setErrores] = useState<string[]>([]);
  const [vista, setVista] = useState<Vista | null>(null);
  const [consulta, setConsulta] = useState('');
  const [visibles, setVisibles] = useState(PAGINA);

  useEffect(() => {
    if (!uid || !es771) return;
    return suscribirExistencias(uid, setExistencias);
  }, [uid, es771]);

  const lineas = useMemo(() => unirLineasFactura(...leidas.map((l) => l.factura.lineas)), [leidas]);
  const resumen = useMemo(() => resumirFactura(lineas), [lineas]);
  const revision = useMemo(() => revisarLotes(lineas), [lineas]);
  // La factura imprime el nombre recortado: se usa el completo de las existencias cuando está.
  const descripciones = useMemo(() => new Map((existencias ?? []).map((e) => [e.codigo, e.descripcion])), [existencias]);
  const nombre = (codigo: string, recortado: string) => descripciones.get(codigo) ?? recortado;
  const ilegibles = leidas.reduce((n, l) => n + l.factura.ilegibles.length, 0);
  const meta = useMemo(() => {
    const facturas = [...new Set(leidas.flatMap((l) => l.factura.facturas))].sort();
    const fechas = leidas.map((l) => l.factura.fecha).filter((f): f is string => f !== null).sort();
    return { facturas, tipo: leidas.find((l) => l.factura.tipo)?.factura.tipo ?? null, mes: leidas.find((l) => l.factura.mes)?.factura.mes ?? null, fecha: fechas.at(-1) ?? null };
  }, [leidas]);

  const activa: Vista = vista ?? (resumen.enCero.length > 0 ? 'enCero' : 'ingresan');
  const ingresan = useMemo(() => lineas.filter((l) => l.despachada > 0 && coincide(consulta, l.codigo, descripciones.get(l.codigo) ?? l.descripcion)), [lineas, consulta, descripciones]);

  if (estado.fase !== 'listo' || !uid) return null;
  if (!es771) {
    return (
      <Pantalla titulo="Factura del ALDI">
        <Card className="text-sm text-text-muted">Las facturas del ALDI son del Almacén Local 771.</Card>
      </Pantalla>
    );
  }
  const sesion = estado.sesion;

  async function importar(archivos: File[]) {
    setLeyendo(true);
    const fallos: string[] = [];
    const nuevas: { nombre: string; factura: FacturaLeida }[] = [];
    for (const a of archivos) {
      try {
        nuevas.push({ nombre: a.name, factura: parsearFacturaAldi(await leerPdfEnNavegador(a)) });
      } catch (e) {
        fallos.push(`${a.name}: ${e instanceof ErrorReporte ? e.message : 'No pude leer el PDF. Verifica que no esté dañado ni protegido.'}`);
      }
    }
    setErrores(fallos);
    // Elegir otra vez un archivo ya leído lo reemplaza, no lo suma.
    setLeidas((previas) => [...previas.filter((p) => !nuevas.some((n) => n.nombre === p.nombre)), ...nuevas]);
    setVista(null);
    setVisibles(PAGINA);
    setLeyendo(false);
  }

  const chip = (activo: boolean) => `min-h-11 shrink-0 rounded-full px-4 text-sm transition duration-200 ${activo ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`;

  return (
    <Pantalla titulo="Factura del ALDI">
      <Link href="/inventario/" className="-mt-2 inline-flex min-h-11 items-center gap-2 self-start text-sm text-text-muted">
        <ArrowLeft aria-hidden className="size-4" />
        Inventario
      </Link>
      <p className="text-sm text-text-muted">
        Importa el PDF de la factura de despacho del ALDI (puedes elegir varios). Verás qué ingresó, cuánto y con qué vencimiento, y Stocky arma el memorando con lo pedido, lo recibido y los productos que ingresaron en 0. El PDF se lee en este dispositivo y no se guarda.
      </p>

      <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 self-start rounded-2xl bg-accent px-4 text-sm font-semibold text-bg focus-within:ring-2 focus-within:ring-text">
        <Upload aria-hidden className="size-4" />
        {leyendo ? 'Leyendo…' : 'Importar factura (PDF)'}
        <input
          type="file"
          accept="application/pdf,.pdf"
          multiple
          disabled={leyendo}
          className="sr-only"
          onChange={(e) => {
            const archivos = [...(e.target.files ?? [])];
            e.target.value = '';
            if (archivos.length > 0) void importar(archivos);
          }}
        />
      </label>
      {errores.map((e) => (
        <p key={e} role="alert" className="text-sm text-critical">
          {e}
        </p>
      ))}

      {leidas.length === 0 ? (
        <Card className="text-sm text-text-muted">Aún no has importado ninguna factura.</Card>
      ) : (
        <>
          <ul className="flex flex-col gap-1" aria-label="Archivos leídos">
            {leidas.map((l) => (
              <li key={l.nombre} className="flex items-center justify-between gap-2 rounded-xl bg-surface px-3 py-2 text-xs">
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{l.nombre}</span>
                  <span className="block text-text-muted">
                    {l.factura.lineas.length} productos · {l.factura.facturas.length} {l.factura.facturas.length === 1 ? 'factura' : 'facturas'}
                    {l.factura.fecha ? ` · ${dia(l.factura.fecha)}` : ''}
                  </span>
                </span>
                <button type="button" aria-label={`Quitar ${l.nombre}`} onClick={() => setLeidas((p) => p.filter((x) => x.nombre !== l.nombre))} className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-text-muted">
                  <Trash2 aria-hidden className="size-4" />
                </button>
              </li>
            ))}
          </ul>

          <section aria-label="Resumen" className="grid grid-cols-3 gap-2">
            <Card className="flex flex-col items-center gap-1 text-center">
              <span className="text-2xl font-semibold tabular-nums">{resumen.pedidos}</span>
              <span className="text-xs text-text-muted">Pedidos</span>
            </Card>
            <Card className="flex flex-col items-center gap-1 text-center">
              <span className="text-2xl font-semibold tabular-nums">{resumen.recibidos}</span>
              <span className="text-xs text-text-muted">Recibidos</span>
            </Card>
            <Card className={`flex flex-col items-center gap-1 text-center ${resumen.enCero.length > 0 ? 'border-l-4 border-critical' : ''}`}>
              <span className={`text-2xl font-semibold tabular-nums ${resumen.enCero.length > 0 ? 'text-critical' : ''}`}>{resumen.enCero.length}</span>
              <span className="text-xs text-text-muted">Ingresaron en 0</span>
            </Card>
          </section>

          {(ilegibles > 0 || revision.sinLotes.length > 0 || revision.noSuman.length > 0) && (
            <Card className="flex flex-col gap-1 text-xs text-warning">
              {ilegibles > 0 && <p>No pude leer {ilegibles} línea(s) de producto: revisa la factura impresa.</p>}
              {revision.sinLotes.length > 0 && <p>{revision.sinLotes.length} producto(s) llegaron con cantidad pero sin lotes en la factura.</p>}
              {revision.noSuman.length > 0 && <p>En {revision.noSuman.length} producto(s) los lotes no suman lo despachado.</p>}
            </Card>
          )}

          <section aria-label="Memorando" className="flex flex-col gap-2 rounded-2xl bg-surface p-3">
            <h2 className="text-sm font-semibold">Memorando de lo detectado</h2>
            <p className="text-xs text-text-muted">Totales de productos pedidos, recibidos e ingresados en 0, y el detalle solo de los que ingresaron en 0.</p>
            <BotonesExportar
              armar={() => reporteMemorandoAldi(resumen, descripciones, { ...meta, hoy: hoyCostaRica() }, { usuario: sesion.nombre, unidad: sesion.unidad ?? '', generadoEn: new Date() })}
            />
          </section>

          <div className="flex gap-2 overflow-x-auto" role="group" aria-label="Qué ver">
            <button type="button" aria-pressed={activa === 'enCero'} onClick={() => setVista('enCero')} className={chip(activa === 'enCero')}>
              En 0 ({resumen.enCero.length})
            </button>
            <button type="button" aria-pressed={activa === 'ingresan'} onClick={() => setVista('ingresan')} className={chip(activa === 'ingresan')}>
              Ingresan ({resumen.recibidos})
            </button>
          </div>

          {activa === 'enCero' ? (
            resumen.enCero.length === 0 ? (
              <Card className="text-center text-sm text-text-muted">Todos los productos pedidos ingresaron con cantidad.</Card>
            ) : (
              <ul className="flex flex-col gap-2">
                {resumen.enCero.map((l) => (
                  <li key={l.codigo} className="flex flex-col gap-1 rounded-2xl border-l-4 border-critical bg-surface p-3">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm">{l.codigo}</span>
                      <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{l.ud}</span>
                    </p>
                    <p className="text-sm">{nombre(l.codigo, l.descripcion)}</p>
                    <p className="text-xs text-text-muted">
                      Solicitado {formatearNumero(l.solicitada)} · despachado 0{l.condicion ? ` · ${l.condicion} ${textoCondicion(l.condicion)}` : ''}
                    </p>
                  </li>
                ))}
              </ul>
            )
          ) : (
            <>
              <input
                type="search"
                inputMode="search"
                aria-label="Buscar entre lo que ingresó"
                placeholder="Buscar por código o nombre"
                value={consulta}
                onChange={(e) => {
                  setConsulta(e.target.value);
                  setVisibles(PAGINA);
                }}
                className="min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text"
              />
              {ingresan.length === 0 ? (
                <Card className="text-center text-sm text-text-muted">Ningún producto coincide con la búsqueda.</Card>
              ) : (
                <ul className="flex flex-col gap-2">
                  {ingresan.slice(0, visibles).map((l) => (
                    <li key={l.codigo} className="flex flex-col gap-1 rounded-2xl bg-surface p-3">
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm">{l.codigo}</span>
                        <span className="rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-text-muted">{l.ud}</span>
                      </p>
                      <p className="text-sm">{nombre(l.codigo, l.descripcion)}</p>
                      <p className="text-xs text-text-muted">
                        Ingresó <strong className="text-text">{formatearNumero(l.despachada)} {l.ud}</strong> · solicitado {formatearNumero(l.solicitada)}
                      </p>
                      {l.lotes.length > 0 && (
                        <ul className="flex flex-col gap-0.5 text-xs">
                          {l.lotes.map((x) => (
                            <li key={`${x.lote}-${x.vence}`} className="flex justify-between gap-2">
                              <span className="font-mono">{x.lote}</span>
                              <span className="tabular-nums">{formatearNumero(x.cantidad)} · vence {dia(x.vence)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {ingresan.length > visibles && (
                <button type="button" onClick={() => setVisibles((v) => v + PAGINA)} className="min-h-11 rounded-2xl bg-surface-2 text-sm font-semibold">
                  Mostrar más ({ingresan.length - visibles})
                </button>
              )}
            </>
          )}
        </>
      )}
    </Pantalla>
  );
}
