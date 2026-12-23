'use client';

import { FileUp } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useRef, useState, type DragEvent } from 'react';
import { CargaMultiple } from '@/components/importar/CargaMultiple';
import { VistaPrevia } from '@/components/importar/VistaPrevia';
import { VistaPreviaConsumos } from '@/components/importar/VistaPreviaConsumos';
import { VistaPreviaLotes } from '@/components/importar/VistaPreviaLotes';
import { Pantalla } from '@/components/layout/Pantalla';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/lib/auth/AuthProvider';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { TABLA_UD_INICIAL } from '@/lib/domain/unidades';
import { crearCodigosCatalogo, leerCodigosCatalogo } from '@/lib/db/catalogo';
import { leerExistencias } from '@/lib/db/existencias';
import { leerConsumosHistoricos } from '@/lib/db/consumos';
import { promediosDeConsumo } from '@/lib/domain/promedioConsumo';
import { guardarCargaConsumos, guardarImportacion } from '@/lib/db/importaciones';
import { guardarCargaLotes, leerLotes } from '@/lib/db/lotes';
import { useEstadoSync } from '@/lib/db/sync';
import {
  leerInforme,
  prepararCarga,
  prepararConsumos,
  prepararExistencias,
  prepararLotes,
  type ArchivoLeido,
  type ContextoCarga,
  type ElementoCarga,
  type PreviaConsumos,
  type PreviaExistencias,
  type PreviaLotes,
} from '@/lib/pdf/carga';
import { esExcel, leerCeldasEnNavegador, leerInformeExcel } from '@/lib/pdf/excel';
import { leerPdfEnNavegador } from '@/lib/pdf/leerPdf';
import { etiquetaArchivo, nombreExistencias, TIPOS_ARCHIVO, type EleccionArchivo } from '@/lib/pdf/tipoArchivo';
import { ErrorReporte } from '@/lib/pdf/tipos';

const MAX_BYTES = 25 * 1024 * 1024;
const MAX_ARCHIVOS = 30;

type Fase =
  | { tipo: 'inicio' }
  | { tipo: 'leyendo'; archivo: string }
  | { tipo: 'previa'; previa: PreviaExistencias }
  | { tipo: 'previaConsumos'; previa: PreviaConsumos }
  | { tipo: 'previaLotes'; previa: PreviaLotes }
  /** Varios archivos a la vez: se revisan juntos. */
  | { tipo: 'carga'; archivos: ArchivoLeido[]; ctx: ContextoCarga; excluidos: ReadonlySet<number> }
  | { tipo: 'listo'; resumen: string; omitidos: { archivo: string; motivo: string }[] };

const mensajeDe = (e: unknown) => (e instanceof ErrorReporte ? e.message : 'No pude leer el archivo. Verifica que no esté dañado ni protegido.');

/** Lo que se puede rechazar sin abrir el archivo; `null` si pasa. */
function revisarArchivo(archivo: File): string | null {
  if (archivo.type !== 'application/pdf' && !archivo.name.toLowerCase().endsWith('.pdf') && !esExcel(archivo.name)) return 'El archivo debe ser un PDF o un Excel.';
  if (archivo.size > MAX_BYTES) return 'El archivo pesa más de 25 MB. Revisa que sea el reporte correcto.';
  return null;
}

export default function Importar() {
  const { estado } = useAuth();
  const { mostrar } = useToast();
  const { online } = useEstadoSync();
  const [fase, setFase] = useState<Fase>({ tipo: 'inicio' });
  const [error, setError] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  // Qué reporte es: la persona lo elige o deja que Stocky lo detecte por el encabezado del PDF.
  const [eleccion, setEleccion] = useState<EleccionArchivo>('auto');
  // Cada carga de lotes exige confirmar que se revisaron los cambios.
  const [revisado, setRevisado] = useState(false);
  // «Productos en despacho» no imprime desde cuándo cuenta su consumo: lo dice la persona.
  const [consumoDesde, setConsumoDesde] = useState('');
  const entrada = useRef<HTMLInputElement>(null);

  const elementos = useMemo(() => (fase.tipo === 'carga' ? prepararCarga(fase.archivos, fase.ctx, fase.excluidos) : []), [fase]);

  if (estado.fase !== 'listo') return null;
  const { sesion } = estado;

  async function leer(archivo: File): Promise<ArchivoLeido> {
    const rechazo = revisarArchivo(archivo);
    if (rechazo) return { archivo: archivo.name, error: rechazo };
    try {
      const informe = esExcel(archivo.name)
        ? leerInformeExcel(await leerCeldasEnNavegador(archivo), eleccion, sesion.unidad)
        : leerInforme(await leerPdfEnNavegador(archivo), eleccion, sesion.unidad);
      return { archivo: archivo.name, informe };
    } catch (e) {
      return { archivo: archivo.name, error: mensajeDe(e) };
    }
  }

  /**
   * Lo guardado que hace falta para revisar estos reportes (solo se lee lo necesario). Sin red y sin copia local queda
   * en `null` y cada reporte decide si puede seguir.
   */
  async function leerContexto(leidos: readonly ArchivoLeido[]): Promise<ContextoCarga> {
    const hay = (...clases: string[]) => leidos.some((a) => 'informe' in a && clases.includes(a.informe.clase));
    const intentar = <T,>(necesario: boolean, f: () => Promise<T>): Promise<T | null> => (necesario ? f().catch(() => null) : Promise.resolve(null));
    const [catalogo, existencias, lotes, consumoMensual] = await Promise.all([
      intentar(hay('existencias'), leerCodigosCatalogo),
      intentar(hay('existencias', 'lotes', 'consumos'), async () => (await leerExistencias(sesion.uid)).map((e) => ({ ...e, fecha: hoyCostaRica(e.actualizadoEn.toDate()) }))),
      intentar(hay('lotes'), () => leerLotes(sesion.uid)),
      intentar(hay('existencias'), async () => new Map([...promediosDeConsumo(await leerConsumosHistoricos(sesion.uid))].map(([codigo, p]) => [codigo, p.mensual]))),
    ]);
    return { unidad: sesion.unidad, esSuperadmin: sesion.rol === 'superadmin', hoy: hoyCostaRica(), catalogo, existencias, lotes, consumoMensual };
  }

  async function procesar(archivos: readonly File[]) {
    setConsumoDesde('');
    const primero = archivos[0];
    if (!primero) return;
    setError(null);
    if (archivos.length > MAX_ARCHIVOS) {
      setError(`Elige como máximo ${MAX_ARCHIVOS} archivos a la vez.`);
      return;
    }
    try {
      // De uno en uno: leer varios PDF grandes a la vez agota la memoria del celular.
      const leidos: ArchivoLeido[] = [];
      for (const [i, a] of archivos.entries()) {
        setFase({ tipo: 'leyendo', archivo: archivos.length > 1 ? `${a.name} (${i + 1} de ${archivos.length})` : a.name });
        leidos.push(await leer(a));
      }
      const ctx = await leerContexto(leidos);
      if (leidos.length > 1) {
        setFase({ tipo: 'carga', archivos: leidos, ctx, excluidos: new Set() });
        return;
      }
      const unico = leidos[0]!;
      if ('error' in unico) {
        setFase({ tipo: 'inicio' });
        setError(unico.error);
        return;
      }
      const { informe } = unico;
      if (informe.clase === 'lotes') {
        setRevisado(false);
        setFase({ tipo: 'previaLotes', previa: prepararLotes(unico.archivo, informe.resultado, ctx) });
      } else if (informe.clase === 'consumos') {
        setFase({ tipo: 'previaConsumos', previa: prepararConsumos(unico.archivo, informe.resultado, ctx) });
      } else {
        setFase({ tipo: 'previa', previa: prepararExistencias(unico.archivo, informe.resultado, ctx) });
      }
    } catch (e) {
      setFase({ tipo: 'inicio' });
      setError(mensajeDe(e));
    }
  }

  // Las tres escrituras quedan en el dispositivo de inmediato y se sincronizan solas: no se esperan.
  function escribirConsumos(p: PreviaConsumos) {
    const { confirmada } = guardarCargaConsumos({ uid: sesion.uid, desde: p.resultado.desde, hasta: p.resultado.hasta, archivo: p.archivo, consumos: p.consumos });
    void confirmada.catch(() => mostrar('No se pudieron sincronizar los consumos con el servidor. Se reintentará.', { tono: 'error' }));
  }

  function escribirLotes(p: PreviaLotes) {
    const { confirmada } = guardarCargaLotes({
      uid: sesion.uid,
      fechaReporte: p.resultado.fechaReporte ?? hoyCostaRica(),
      archivo: p.archivo,
      lotes: p.lotes,
      anteriores: p.anteriores,
      cambios: p.revision.cambios,
      hayAnterior: p.revision.hayAnterior,
      reemplazados: p.reemplazados,
    });
    void confirmada.catch(() => mostrar('No se pudieron sincronizar los lotes con el servidor. Se reintentará.', { tono: 'error' }));
  }

  function escribirExistencias(p: PreviaExistencias) {
    const { confirmada } = guardarImportacion({
      consumoDesde: p.resultado.tipo === 'productosEnDespacho' ? consumoDesde : undefined,
      uid: sesion.uid,
      tipo: p.resultado.tipo,
      fechaReporte: p.resultado.fechaReporte ?? hoyCostaRica(),
      archivo: p.archivo,
      productos: p.productos,
      codigosNuevos: p.nuevos.length,
      soloConsumo: p.soloConsumo,
    });
    void confirmada.catch(() => mostrar('No se pudo sincronizar el reporte con el servidor. Se reintentará.', { tono: 'error' }));
    if (p.aCrear.length > 0) {
      void crearCodigosCatalogo(p.aCrear, !p.sembrar, TABLA_UD_INICIAL).catch(() =>
        mostrar('No se pudieron registrar los códigos nuevos en el catálogo.', { tono: 'error' }),
      );
    }
  }

  function terminar(resumen: string, omitidos: { archivo: string; motivo: string }[] = []) {
    mostrar(online ? resumen : 'Guardado en este dispositivo. Se sincroniza al volver la conexión.', { tono: 'ok' });
    setFase({ tipo: 'listo', resumen, omitidos });
  }

  function guardarConsumos(p: PreviaConsumos) {
    escribirConsumos(p);
    terminar(`Consumos guardados · ${p.consumos.length} productos.`);
  }

  function guardarLotes(p: PreviaLotes) {
    escribirLotes(p);
    terminar(`Lotes guardados · ${p.lotes.length} lotes.`);
  }

  function guardar(p: PreviaExistencias) {
    escribirExistencias(p);
    terminar(p.soloConsumo ? 'Consumo guardado. Las existencias no cambiaron.' : `Reporte guardado · ${p.productos.length} productos.`);
  }

  /** Los elementos ya vienen en el orden en que se deben guardar. */
  function guardarCarga(lista: readonly ElementoCarga[]) {
    for (const e of lista) {
      if (!e.seGuarda) continue;
      if (e.clase === 'existencias') escribirExistencias(e.previa);
      else if (e.clase === 'lotes') escribirLotes(e.previa);
      else if (e.clase === 'consumos') escribirConsumos(e.previa);
    }
    const guardados = lista.filter((e) => e.seGuarda).length;
    terminar(
      guardados === 1 ? 'Se guardó 1 reporte.' : `Se guardaron ${guardados} reportes.`,
      lista.filter((e) => !e.seGuarda).map((e) => ({ archivo: e.archivo, motivo: e.bloqueo ?? 'Lo dejaste fuera.' })),
    );
  }

  function alternar(indice: number) {
    setFase((f) => {
      if (f.tipo !== 'carga') return f;
      const excluidos = new Set(f.excluidos);
      if (!excluidos.delete(indice)) excluidos.add(indice);
      return { ...f, excluidos };
    });
  }

  /** Falta decir desde cuándo cuenta el consumo, o la fecha es posterior a la del reporte. */
  const faltaDesde = (p: PreviaExistencias) => p.resultado.tipo === 'productosEnDespacho' && (consumoDesde === '' || consumoDesde > (p.resultado.fechaReporte ?? hoyCostaRica()));
  const campoDesde = (hasta: string) => (
    <label className="flex flex-col gap-1 rounded-2xl bg-warning/10 p-3 text-sm">
      ¿Desde qué día cuenta el consumo de «Productos en despacho»? (hasta el {hasta})
      <input type="date" value={consumoDesde} max={hasta} onChange={(e) => setConsumoDesde(e.target.value)} className="min-h-11 rounded-xl bg-surface-2 px-3 text-text" />
      <span className="text-xs text-text-muted">Es la fecha inicial que pusiste al sacar el reporte. Sin ella no se puede saber cuánto se gasta por día.</span>
    </label>
  );
  const enDespacho = elementos.flatMap((e) => (e.clase === 'existencias' && e.seGuarda && e.previa.resultado.tipo === 'productosEnDespacho' ? [e.previa] : []));

  function alSoltar(e: DragEvent) {
    e.preventDefault();
    setArrastrando(false);
    void procesar([...e.dataTransfer.files]);
  }

  return (
    <Pantalla titulo="Importar reporte">
      {fase.tipo === 'inicio' && (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold">¿Qué reporte es?</legend>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['auto', 'Detectar solo', 'Por el encabezado del PDF'],
                  ...TIPOS_ARCHIVO.map((t) => [t, etiquetaArchivo(t, sesion.unidad), ''] as const),
                ] as const
              ).map(([id, etiqueta, detalle]) => (
                <label
                  key={id}
                  className={`flex min-h-11 cursor-pointer flex-col justify-center rounded-2xl px-3 py-2 text-sm transition duration-200 ${eleccion === id ? 'bg-accent font-semibold text-bg' : 'bg-surface-2 text-text-muted'}`}
                >
                  <input type="radio" name="tipo-reporte" value={id} checked={eleccion === id} onChange={() => setEleccion(id)} className="sr-only" />
                  <span>{etiqueta}</span>
                  {detalle && <span className="text-[11px] font-normal opacity-80">{detalle}</span>}
                </label>
              ))}
            </div>
            <p className="text-xs text-text-muted">Si eliges un tipo y el PDF es de otro, no se guarda nada y te aviso.</p>
          </fieldset>
          <Card
            onDragOver={(e) => {
              e.preventDefault();
              setArrastrando(true);
            }}
            onDragLeave={() => setArrastrando(false)}
            onDrop={alSoltar}
            className={`flex flex-col items-center gap-3 border-2 border-dashed p-8 text-center transition duration-200 ${arrastrando ? 'border-accent bg-surface-2' : 'border-white/10'}`}
          >
            <FileUp aria-hidden className="size-8 text-accent" />
            <p className="font-semibold">Arrastra aquí uno o varios reportes de SIFA (PDF o Excel)</p>
            <p className="text-sm text-text-muted">
              o elígelos desde tu dispositivo: puedes subir todos los del mes juntos. Se leen en tu equipo y no se suben a ningún servidor.
            </p>
            <Button onClick={() => entrada.current?.click()}>Elegir archivos</Button>
            <input
              ref={entrada}
              type="file"
              accept="application/pdf,.pdf,.xls,.xlsx"
              multiple
              className="hidden"
              aria-label="Elegir los archivos de los reportes"
              onChange={(e) => {
                // La lista se copia antes de vaciar el campo.
                void procesar([...(e.target.files ?? [])]);
                e.target.value = '';
              }}
            />
          </Card>
          {error && (
            <p role="alert" className="rounded-2xl bg-critical/10 p-3 text-sm text-critical">
              {error}
            </p>
          )}
          <p className="text-xs text-text-muted">Reportes reconocidos: {nombreExistencias(sesion.unidad).toLowerCase()}, consumos de bodega, productos por consumo, existencias por lote, vencimientos por lote y productos en despacho. Los consumos de bodega usan la UD de las {nombreExistencias(sesion.unidad).toLowerCase()}: súbelos juntos o importa primero ese. En Excel se admiten las {nombreExistencias(sesion.unidad).toLowerCase()} y los consumos de bodega; productos por consumo, solo en PDF.</p>
        </>
      )}

      {fase.tipo === 'leyendo' && (
        <Card role="status" className="animate-pulse text-center text-sm text-text-muted">
          Leyendo {fase.archivo}…
        </Card>
      )}

      {fase.tipo === 'previa' && (
        <>
          <VistaPrevia
            resultado={fase.previa.resultado}
            archivo={fase.previa.archivo}
            nuevos={fase.previa.nuevos}
            sembrar={fase.previa.sembrar}
            catalogoDisponible={fase.previa.catalogoDisponible}
            bajas={fase.previa.bajas}
          />
          {fase.previa.bloqueo && (
            <p role="alert" className="rounded-2xl bg-critical/10 p-3 text-sm text-critical">
              {fase.previa.bloqueo}
            </p>
          )}
          {fase.previa.resultado.tipo === 'productosEnDespacho' && campoDesde(fase.previa.resultado.fechaReporte ?? hoyCostaRica())}
          <div className="sticky bottom-20 flex gap-3 pr-18 lg:bottom-4">
            <Button variante="secundario" className="flex-1" onClick={() => setFase({ tipo: 'inicio' })}>
              Cancelar
            </Button>
            <Button className="flex-1" disabled={fase.previa.bloqueo !== null || faltaDesde(fase.previa)} onClick={() => guardar(fase.previa)}>
              Guardar
            </Button>
          </div>
        </>
      )}

      {fase.tipo === 'previaConsumos' && (
        <>
          <VistaPreviaConsumos resultado={fase.previa.resultado} archivo={fase.previa.archivo} consumos={fase.previa.consumos} sinProducto={fase.previa.sinProducto} />
          {fase.previa.bloqueo && (
            <p role="alert" className="rounded-2xl bg-critical/10 p-3 text-sm text-critical">
              {fase.previa.bloqueo}
            </p>
          )}
          <div className="sticky bottom-20 flex gap-3 pr-18 lg:bottom-4">
            <Button variante="secundario" className="flex-1" onClick={() => setFase({ tipo: 'inicio' })}>
              Cancelar
            </Button>
            <Button className="flex-1" disabled={fase.previa.bloqueo !== null} onClick={() => guardarConsumos(fase.previa)}>
              Guardar consumos
            </Button>
          </div>
        </>
      )}

      {fase.tipo === 'previaLotes' && (
        <>
          <VistaPreviaLotes resultado={fase.previa.resultado} archivo={fase.previa.archivo} lotes={fase.previa.lotes} revision={fase.previa.revision} dudosas={fase.previa.dudosas} conNombreDeExistencias={fase.previa.conNombreDeExistencias} />
          {fase.previa.bloqueo && (
            <p role="alert" className="rounded-2xl bg-critical/10 p-3 text-sm text-critical">
              {fase.previa.bloqueo}
            </p>
          )}
          <div className="sticky bottom-20 flex flex-col gap-3 rounded-2xl bg-bg/95 p-3 pr-18 lg:bottom-4">
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-[#2DD4BF]"
                checked={revisado}
                disabled={fase.previa.bloqueo !== null}
                onChange={(e) => setRevisado(e.target.checked)}
              />
              Revisé los cambios, las cantidades y las fechas de vencimiento contra el PDF
            </label>
            <div className="flex gap-3">
              <Button variante="secundario" className="flex-1" onClick={() => setFase({ tipo: 'inicio' })}>
                Cancelar
              </Button>
              <Button className="flex-1" disabled={fase.previa.bloqueo !== null || !revisado} onClick={() => guardarLotes(fase.previa)}>
                Guardar lotes
              </Button>
            </div>
          </div>
        </>
      )}

      {fase.tipo === 'carga' && enDespacho.length > 0 && campoDesde(enDespacho[0]!.resultado.fechaReporte ?? hoyCostaRica())}
      {fase.tipo === 'carga' && (
        <CargaMultiple unidad={sesion.unidad} elementos={elementos} alAlternar={alternar} alCancelar={() => setFase({ tipo: 'inicio' })} alGuardar={() => (enDespacho.some(faltaDesde) ? mostrar('Falta decir desde qué día cuenta el consumo.', { tono: 'error' }) : guardarCarga(elementos))} />
      )}

      {fase.tipo === 'listo' && (
        <Card className="flex flex-col items-start gap-3">
          <p className="font-semibold text-ok">{fase.resumen}</p>
          {fase.omitidos.length > 0 && (
            <div className="text-sm">
              <p className="font-semibold text-warning">No se guardaron:</p>
              <ul className="mt-1 flex flex-col gap-1 text-text-muted">
                {fase.omitidos.map((o, i) => (
                  <li key={i}>
                    <span className="text-text">{o.archivo}</span>: {o.motivo}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex gap-3">
            <Link href="/hoy/" className="inline-flex min-h-11 items-center rounded-2xl bg-accent px-4 text-sm font-semibold text-bg">
              Ir a Hoy
            </Link>
            <Button variante="secundario" onClick={() => setFase({ tipo: 'inicio' })}>
              Importar otro
            </Button>
          </div>
        </Card>
      )}
    </Pantalla>
  );
}
