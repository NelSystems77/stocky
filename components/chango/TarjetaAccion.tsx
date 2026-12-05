'use client';

import { useProductos } from '@/lib/medicamentos/useMedicamentos';
import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { crearDanado, borrarDanado } from '@/lib/db/danados';
import { suscribirExistencias, type Existencia } from '@/lib/db/existencias';
import { borrarPreconteo, crearPreconteo } from '@/lib/db/preconteos';
import { borrarTarea, guardarTarea } from '@/lib/db/tareas';
import {
  candidatosProducto,
  candidatosTarea,
  danadoDeAccion,
  esFechaReal,
  preconteoDeAccion,
  tareaDeAccion,
  textoRepeticion,
  type AccionChango,
} from '@/lib/domain/accionesChango';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { formatearCantidad, leerCantidad } from '@/lib/domain/conteo';
import { ETIQUETA_MOTIVO, MOTIVOS_DANADO } from '@/lib/domain/danados';
import { idCumplimiento, vistaHoy } from '@/lib/domain/tareas';
import { aUnidadesBase } from '@/lib/domain/unidades';
import { useAcciones } from '@/lib/tareas/useAcciones';
import { useAgenda } from '@/lib/tareas/useAgenda';

interface Props<A extends AccionChango = AccionChango> {
  uid: string;
  accion: A;
  /** `resultado` queda escrito en la conversación. */
  alResolver: (resultado: string) => void;
}

type De<T extends AccionChango['tipo']> = Extract<AccionChango, { tipo: T }>;

const campo = 'min-h-11 w-full rounded-xl bg-surface-2 px-3 text-sm text-text';
const fechaLarga = (f: string) => format(parseISO(f), "EEEE d 'de' MMMM", { locale: es });

/** La propuesta de Chango, editable. Nada se guarda hasta tocar «Guardar». */
export function TarjetaAccion({ uid, accion, alResolver }: Props) {
  switch (accion.tipo) {
    case 'crearTarea':
      return <CrearTarea uid={uid} accion={accion} alResolver={alResolver} />;
    case 'tareaHecha':
      return <TareaHecha uid={uid} accion={accion} alResolver={alResolver} />;
    default:
      return <Registro uid={uid} accion={accion} alResolver={alResolver} />;
  }
}

function Marco({ titulo, puede, alGuardar, alResolver, children }: { titulo: string; puede: boolean; alGuardar: () => void; alResolver: Props['alResolver']; children: ReactNode }) {
  // La tarjeta crece cuando llegan los datos: se mantiene a la vista, con sus botones.
  const formulario = useRef<HTMLFormElement>(null);
  useEffect(() => {
    const f = formulario.current;
    if (!f) return;
    const observador = new ResizeObserver(() => f.scrollIntoView({ block: 'nearest' }));
    observador.observe(f);
    return () => observador.disconnect();
  }, []);

  return (
    <form
      ref={formulario}
      aria-label={titulo}
      className="mt-3 flex flex-col gap-2 rounded-2xl border border-accent/40 p-3 text-xs text-text-muted"
      onSubmit={(e) => {
        e.preventDefault();
        if (puede) alGuardar();
      }}
    >
      <p className="text-sm font-semibold text-text">{titulo}</p>
      {children}
      <div className="mt-1 flex gap-2">
        <Button type="button" variante="secundario" className="flex-1" onClick={() => alResolver('Descartado: no se guardó nada.')}>
          Descartar
        </Button>
        <Button type="submit" className="flex-1" disabled={!puede}>
          Guardar
        </Button>
      </div>
    </form>
  );
}

function Campo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      {etiqueta}
      {children}
    </label>
  );
}

function CrearTarea({ uid, accion, alResolver }: Props<De<'crearTarea'>>) {
  const { mostrar } = useToast();
  const [titulo, setTitulo] = useState(accion.titulo);
  const [fecha, setFecha] = useState(accion.fecha);
  const [hora, setHora] = useState(accion.hora ?? '');
  const puede = titulo.trim() !== '' && esFechaReal(fecha) && fecha >= hoyCostaRica();

  function guardar() {
    const id = crypto.randomUUID();
    const tarea = tareaDeAccion({ ...accion, titulo, fecha, hora: hora || null }, id);
    const error = () => mostrar('No se pudo guardar la tarea.', { tono: 'error' });
    void guardarTarea(uid, tarea).catch(error);
    mostrar('Tarea guardada.', { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => void borrarTarea(uid, id).catch(() => mostrar('No se pudo deshacer.', { tono: 'error' })) } });
    alResolver(`Guardé la tarea «${tarea.titulo}».`);
  }

  return (
    <Marco titulo="Nueva tarea" puede={puede} alGuardar={guardar} alResolver={alResolver}>
      <Campo etiqueta="Tarea">
        <input value={titulo} maxLength={200} onChange={(e) => setTitulo(e.target.value)} className={campo} />
      </Campo>
      <div className="grid grid-cols-2 gap-2">
        <Campo etiqueta="Fecha">
          <input type="date" value={fecha} min={hoyCostaRica()} onChange={(e) => setFecha(e.target.value)} className={campo} />
        </Campo>
        <Campo etiqueta="Hora (opcional)">
          <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} className={campo} />
        </Campo>
      </div>
      <p>
        {esFechaReal(fecha) ? `${textoRepeticion(fecha, accion.repetir)} · ${accion.repetir === 'no' ? '' : 'desde el '}${fechaLarga(fecha)}` : 'Elige la fecha.'}
        {accion.notas && ` · ${accion.notas}`}
      </p>
    </Marco>
  );
}

function TareaHecha({ uid, accion, alResolver }: Props<De<'tareaHecha'>>) {
  const hoy = hoyCostaRica();
  const { feriados, tareas, cumplimientos, cargando } = useAgenda();
  const acciones = useAcciones(uid, cumplimientos);
  const [elegida, setElegida] = useState<string | null>(null);
  const candidatas = useMemo(() => {
    const vista = vistaHoy(tareas, cumplimientos, hoy, feriados);
    return candidatosTarea(accion.tarea, [...vista.hoy, ...vista.atrasadas]);
  }, [accion.tarea, tareas, cumplimientos, hoy, feriados]);
  // Con una sola posibilidad queda elegida; con varias, la persona escoge.
  const clave = elegida ?? (candidatas.length === 1 ? idCumplimiento(candidatas[0]!.tareaId, candidatas[0]!.fechaOrigen) : '');
  const ocurrencia = candidatas.find((o) => idCumplimiento(o.tareaId, o.fechaOrigen) === clave);

  function guardar() {
    if (!ocurrencia) return;
    acciones.hecha(ocurrencia);
    alResolver(`Marqué como hecha «${ocurrencia.titulo}».`);
  }

  return (
    <Marco titulo="Marcar tarea hecha" puede={ocurrencia !== undefined} alGuardar={guardar} alResolver={alResolver}>
      {cargando ? (
        <p role="status">Cargando tareas…</p>
      ) : candidatas.length === 0 ? (
        <p>No hay tareas pendientes de hoy ni atrasadas.</p>
      ) : (
        <Campo etiqueta="Tarea">
          <select value={clave} onChange={(e) => setElegida(e.target.value)} className={campo}>
            <option value="">Elige la tarea</option>
            {candidatas.map((o) => (
              <option key={idCumplimiento(o.tareaId, o.fechaOrigen)} value={idCumplimiento(o.tareaId, o.fechaOrigen)}>
                {o.titulo}
                {o.fechaVence === hoy ? ' · hoy' : ` · ${fechaLarga(o.fechaVence)}`}
              </option>
            ))}
          </select>
        </Campo>
      )}
    </Marco>
  );
}

/** Dañado o preconteo: se confirma el producto, la cantidad y lo propio de cada uno. */
function Registro({ uid, accion, alResolver }: Props<De<'danado'> | De<'preconteo'>>) {
  const { mostrar } = useToast();
  const [existencias, setExistencias] = useState<Existencia[] | undefined>(undefined);
  useEffect(() => suscribirExistencias(uid, setExistencias), [uid]);
  const productos = useProductos(useMemo(() => existencias ?? [], [existencias]));
  const candidatos = useMemo(() => candidatosProducto(accion.producto, productos), [accion.producto, productos]);
  const [elegido, setElegido] = useState<string | null>(null);
  const [cantidad, setCantidad] = useState(String(accion.cantidad));
  const [unidad, setUnidad] = useState(accion.unidad);
  const [lote, setLote] = useState(accion.tipo === 'danado' ? accion.lote : '');
  const [motivo, setMotivo] = useState(accion.tipo === 'danado' ? accion.motivo : 'otro');
  const [presentacion, setPresentacion] = useState(accion.tipo === 'preconteo' ? String(accion.presentacion) : '');

  const codigo = elegido ?? (candidatos.length === 1 ? candidatos[0]!.codigo : '');
  const producto = candidatos.find((p) => p.codigo === codigo);
  const n = leerCantidad(cantidad);

  const propuesta =
    producto && n !== null
      ? accion.tipo === 'danado'
        ? { tipo: 'danado' as const, resultado: danadoDeAccion({ ...accion, cantidad: n, unidad, lote, motivo }, producto) }
        : { tipo: 'preconteo' as const, resultado: preconteoDeAccion({ ...accion, cantidad: n, unidad, presentacion: Number(presentacion) }, producto) }
      : null;

  function guardar() {
    if (!propuesta || !producto || n === null) return;
    const error = (m: string) => mostrar(m, { tono: 'error' });
    if (propuesta.tipo === 'danado') {
      if (!propuesta.resultado.ok) return error(propuesta.resultado.error);
      const { id, escritura } = crearDanado(uid, propuesta.resultado.valor);
      void escritura.catch(() => error('No se pudo guardar el dañado.'));
      mostrar('Dañado registrado.', { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => void borrarDanado(uid, id).catch(() => error('No se pudo deshacer.')) } });
      alResolver(`Registré el dañado de ${producto.descripcion}. La foto se agrega en Registros → Dañados y el acta se hace en SIFA.`);
    } else {
      if (!propuesta.resultado.ok) return error(propuesta.resultado.error);
      const id = crypto.randomUUID();
      void crearPreconteo(uid, propuesta.resultado.valor, id).catch(() => error('No se pudo guardar la entrega.'));
      mostrar('Entrega registrada.', { tono: 'ok', accion: { etiqueta: 'Deshacer', alPulsar: () => void borrarPreconteo(uid, id).catch(() => error('No se pudo deshacer.')) } });
      alResolver(`Registré la entrega para preconteo de ${producto.descripcion}.`);
    }
  }

  const base = producto && n !== null ? (unidad === 'ud' ? aUnidadesBase(n, producto.ud) : n) : null;

  return (
    <Marco
      titulo={accion.tipo === 'danado' ? 'Registrar dañado' : 'Registrar entrega para preconteo'}
      puede={propuesta?.resultado.ok === true}
      alGuardar={guardar}
      alResolver={alResolver}
    >
      {existencias === undefined ? (
        <p role="status">Buscando el producto…</p>
      ) : candidatos.length === 0 ? (
        <p className="text-warning">
          No encontré «{accion.producto}» en tus existencias. Descarta esto y dímelo con el código, o regístralo en Registros.
        </p>
      ) : (
        <>
          <Campo etiqueta="Producto">
            <select value={codigo} onChange={(e) => setElegido(e.target.value)} className={campo}>
              <option value="">Elige el producto</option>
              {candidatos.map((p) => (
                <option key={p.codigo} value={p.codigo}>
                  {p.codigo} · {p.descripcion}
                </option>
              ))}
            </select>
          </Campo>
          <div className="grid grid-cols-2 gap-2">
            <Campo etiqueta="Cantidad">
              <input value={cantidad} inputMode="decimal" onChange={(e) => setCantidad(e.target.value)} className={campo} />
            </Campo>
            <Campo etiqueta="En">
              <select value={unidad} onChange={(e) => setUnidad(e.target.value === 'ud' ? 'ud' : 'sueltas')} className={campo}>
                <option value="sueltas">Unidades sueltas</option>
                <option value="ud">{producto?.ud || 'UD del producto'}</option>
              </select>
            </Campo>
          </div>
          {producto && base !== null && (
            <p className="text-text">
              Son {formatearCantidad(base, producto.ud)} ({formatearCantidad(base, '')} unidades).
            </p>
          )}
          {accion.tipo === 'danado' ? (
            <div className="grid grid-cols-2 gap-2">
              <Campo etiqueta="Motivo">
                <select value={motivo} onChange={(e) => setMotivo(MOTIVOS_DANADO.find((m) => m === e.target.value) ?? 'otro')} className={campo}>
                  {MOTIVOS_DANADO.map((m) => (
                    <option key={m} value={m}>
                      {ETIQUETA_MOTIVO[m]}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Lote (opcional)">
                <input value={lote} maxLength={40} onChange={(e) => setLote(e.target.value)} className={campo} />
              </Campo>
            </div>
          ) : (
            <Campo etiqueta="De a cuántas unidades">
              <input value={presentacion} inputMode="numeric" onChange={(e) => setPresentacion(e.target.value)} className={campo} />
            </Campo>
          )}
          <p>
            Fecha: {fechaLarga(accion.fecha)}
            {accion.notas && ` · ${accion.notas}`}
          </p>
        </>
      )}
    </Marco>
  );
}
