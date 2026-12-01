'use client';

import { ArrowLeft, Bot, History, Mic, Send, Square, Trash2, WifiOff, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { HistorialChango } from './HistorialChango';
import { TarjetaAccion } from './TarjetaAccion';
import { TextoRespuesta } from './TextoRespuesta';
import { useAuth } from '@/lib/auth/AuthProvider';
import { useToast } from '@/components/ui/Toast';
import { useEstadoSync } from '@/lib/db/sync';
import type { AccionChango } from '@/lib/domain/accionesChango';
import { MAX_PREGUNTA, SUGERENCIAS_CHANGO, type TurnoChango } from '@/lib/domain/chango';
import { mensajeErrorChango, preguntarAChango } from '@/lib/functions/chango';
import { useDictado } from '@/lib/voz/useDictado';

interface Mensaje extends TurnoChango {
  id: number;
  /** Respuesta que no es un dato de Chango (sin cuota, error): se muestra distinta y no entra al historial. */
  aviso?: boolean;
  fechaDatos?: string | null;
  /** Propuesta para confirmar; `resuelta` cuando ya se guardó o se descartó. */
  accion?: AccionChango;
  resuelta?: boolean;
}

/** Marca la última pregunta como sin respuesta útil para que no se reenvíe como historial. */
function marcarUltimaPregunta(mensajes: Mensaje[]): Mensaje[] {
  const i = mensajes.findLastIndex((m) => m.rol === 'usuario');
  return mensajes.map((m, j) => (j === i ? { ...m, aviso: true } : m));
}

/** Panel de chat de Chango IA. La conversación vive solo en pantalla; cada pregunta lleva los últimos turnos como contexto. */
export function PanelChango({ alCerrar }: { alCerrar: () => void }) {
  const { online } = useEstadoSync();
  const { estado } = useAuth();
  const uid = estado.fase === 'listo' ? estado.sesion.uid : null;
  const [verHistorial, setVerHistorial] = useState(false);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const fin = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLTextAreaElement>(null);
  const contador = useRef(0);
  const { mostrar } = useToast();
  // Lo dictado se escribe en el campo para revisarlo antes de enviar.
  const dictado = useDictado(
    (t) => setTexto(t.slice(0, MAX_PREGUNTA)),
    (m) => mostrar(m, { tono: 'error' }),
  );

  useEffect(() => {
    // En el celular no se enfoca solo: iOS acerca la página y abre el teclado sin que la persona lo pida (tocar el campo basta).
    if (!window.matchMedia('(pointer: coarse)').matches) entrada.current?.focus();
  }, []);
  useEffect(() => {
    fin.current?.scrollIntoView({ block: 'end' });
  }, [mensajes, enviando]);

  async function enviar(pregunta: string) {
    const limpia = pregunta.trim();
    if (limpia === '' || enviando || !online) return;
    dictado.detener();
    // Lo que terminó en aviso (sin cuota, error) no entra al historial, ni la pregunta ni el aviso.
    const historial = mensajes.filter((m) => !m.aviso).map(({ rol, texto: t }) => ({ rol, texto: t }));
    setMensajes((m) => [...m, { id: ++contador.current, rol: 'usuario', texto: limpia }]);
    setTexto('');
    setVerHistorial(false);
    setEnviando(true);
    try {
      const r = await preguntarAChango(limpia, historial);
      const aviso = r.estado !== 'ok';
      setMensajes((m) => [
        ...(aviso ? marcarUltimaPregunta(m) : m),
        {
          id: ++contador.current,
          rol: 'chango',
          texto: r.respuesta,
          aviso,
          ...(r.estado === 'ok' ? { fechaDatos: r.accion ? undefined : r.fechaDatos, accion: r.accion } : {}),
        },
      ]);
    } catch (e) {
      setMensajes((m) => [...marcarUltimaPregunta(m), { id: ++contador.current, rol: 'chango', texto: mensajeErrorChango(e), aviso: true }]);
    } finally {
      setEnviando(false);
    }
  }

  /** La propuesta se guardó o se descartó: queda anotado en la conversación para que Chango no la repita. */
  function resolver(id: number, resultado: string) {
    setMensajes((m) => [...m.map((x) => (x.id === id ? { ...x, resuelta: true } : x)), { id: ++contador.current, rol: 'chango', texto: resultado }]);
  }

  return (
    <div
      role="dialog"
      aria-label="Chango IA"
      className="fixed inset-x-0 bottom-0 z-40 flex max-h-[85dvh] min-h-[50dvh] flex-col rounded-t-3xl bg-surface-2 shadow-2xl lg:inset-x-auto lg:top-0 lg:right-0 lg:max-h-none lg:w-[26rem] lg:rounded-none lg:rounded-l-3xl"
    >
      <header className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
        <p className="flex items-center gap-2 font-semibold text-accent">
          {verHistorial ? <History aria-hidden className="size-5" /> : <Bot aria-hidden className="size-5" />}
          {verHistorial ? 'Historial de Chango' : 'Chango IA'}
        </p>
        <div className="flex items-center">
          {uid && (
            <button
              type="button"
              aria-label={verHistorial ? 'Volver a la conversación' : 'Ver el historial de preguntas'}
              onClick={() => setVerHistorial((v) => !v)}
              className="grid size-11 place-items-center rounded-xl text-text-muted hover:bg-surface"
            >
              {verHistorial ? <ArrowLeft aria-hidden className="size-4" /> : <History aria-hidden className="size-4" />}
            </button>
          )}
          {!verHistorial && mensajes.length > 0 && (
            <button type="button" aria-label="Borrar la conversación" onClick={() => setMensajes([])} className="grid size-11 place-items-center rounded-xl text-text-muted hover:bg-surface">
              <Trash2 aria-hidden className="size-4" />
            </button>
          )}
          <button type="button" aria-label="Cerrar Chango IA" onClick={alCerrar} className="grid size-11 place-items-center rounded-xl text-text-muted hover:bg-surface">
            <X aria-hidden className="size-5" />
          </button>
        </div>
      </header>

      {verHistorial && uid ? (
        <div className="flex-1 overflow-y-auto px-4 pb-4 text-sm">
          <HistorialChango uid={uid} puedePreguntar={online && !enviando} alPreguntarDeNuevo={(p) => void enviar(p)} />
        </div>
      ) : (
      <div aria-live="polite" className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 pb-2 text-sm">
        {mensajes.length === 0 && (
          <div className="flex flex-col gap-3">
            <p className="text-text-muted">
              Pregúntame por tu inventario, tus pendientes o tu mes. Respondo solo con los datos que hay en Stocky y te digo de qué fecha son. También puedes pedirme crear una tarea,
              marcarla hecha o registrar un dañado o un preconteo: yo lo preparo y tú lo confirmas.
            </p>
            <ul className="flex flex-col gap-2">
              {SUGERENCIAS_CHANGO.map((s) => (
                <li key={s}>
                  <button type="button" disabled={!online || enviando} onClick={() => void enviar(s)} className="min-h-11 w-full rounded-2xl bg-surface px-3 py-2 text-left text-sm disabled:opacity-50">
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {mensajes.map((m) =>
          m.rol === 'usuario' ? (
            <p key={m.id} className="max-w-[85%] self-end rounded-2xl rounded-br-md bg-accent px-3 py-2 text-bg">
              {m.texto}
            </p>
          ) : (
            <div key={m.id} className={`max-w-[92%] self-start rounded-2xl rounded-bl-md px-3 py-2 ${m.aviso ? 'bg-surface text-warning' : 'bg-surface'}`}>
              <TextoRespuesta texto={m.texto} />
              {m.fechaDatos && <p className="mt-2 text-[11px] text-text-muted">Datos del reporte de SIFA del {m.fechaDatos}. Chango sugiere; tú decides.</p>}
              {m.accion && !m.resuelta && uid && <TarjetaAccion uid={uid} accion={m.accion} alResolver={(r) => resolver(m.id, r)} />}
            </div>
          ),
        )}
        {enviando && (
          <p role="status" className="self-start animate-pulse rounded-2xl bg-surface px-3 py-2 text-text-muted">
            Chango está pensando…
          </p>
        )}
        <div ref={fin} />
      </div>
      )}

      {!online && (
        <p role="status" className="mx-4 mb-2 flex items-center gap-2 rounded-xl bg-surface px-3 py-2 text-xs text-warning">
          <WifiOff aria-hidden className="size-4 shrink-0" />
          Chango necesita conexión a internet. El resto de Stocky sigue funcionando sin ella.
        </p>
      )}
      {dictado.escuchando && (
        <p role="status" className="mx-4 mb-1 text-[11px] text-text-muted">
          El reconocimiento de voz lo hace tu navegador, que envía el audio a su proveedor. No dictes datos de pacientes.
        </p>
      )}
      <form
        hidden={verHistorial}
        className="flex items-end gap-2 px-4 pt-1 pb-4"
        onSubmit={(e) => {
          e.preventDefault();
          void enviar(texto);
        }}
      >
        <label className="sr-only" htmlFor="pregunta-chango">
          Pregunta para Chango
        </label>
        {dictado.disponible && (
          <button
            type="button"
            aria-label={dictado.escuchando ? 'Dejar de escuchar' : 'Hablarle a Chango'}
            aria-pressed={dictado.escuchando}
            disabled={enviando || !online}
            onClick={() => (dictado.escuchando ? dictado.detener() : dictado.escuchar())}
            className={`grid size-11 shrink-0 place-items-center rounded-2xl disabled:opacity-50 ${dictado.escuchando ? 'animate-pulse bg-critical text-bg' : 'bg-surface text-accent'}`}
          >
            {dictado.escuchando ? <Square aria-hidden className="size-4" /> : <Mic aria-hidden className="size-5" />}
          </button>
        )}
        <textarea
          id="pregunta-chango"
          ref={entrada}
          value={texto}
          rows={1}
          maxLength={MAX_PREGUNTA}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void enviar(texto);
            }
          }}
          placeholder={dictado.escuchando ? 'Te escucho…' : 'Escribe tu pregunta'}
          className="max-h-28 min-h-11 flex-1 resize-none rounded-2xl bg-surface px-3 py-2.5 text-sm text-text"
        />
        <button type="submit" aria-label="Enviar pregunta" disabled={enviando || !online || texto.trim() === ''} className="grid size-11 shrink-0 place-items-center rounded-2xl bg-accent text-bg disabled:opacity-50">
          <Send aria-hidden className="size-5" />
        </button>
      </form>
    </div>
  );
}
