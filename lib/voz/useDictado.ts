'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

// Lo mínimo del reconocimiento de voz del navegador (no está en los tipos de TypeScript).
interface ResultadoVoz {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface Reconocimiento {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: ResultadoVoz) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}
type Constructor = new () => Reconocimiento;

function constructorVoz(): Constructor | undefined {
  const w = window as unknown as { SpeechRecognition?: Constructor; webkitSpeechRecognition?: Constructor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

const MENSAJES: Record<string, string> = {
  'not-allowed': 'No tengo permiso para usar el micrófono. Actívalo en los ajustes del navegador o escribe tu mensaje.',
  'service-not-allowed': 'Este navegador no permite el reconocimiento de voz aquí. Usa el micrófono del teclado.',
  'no-speech': 'No escuché nada. Inténtalo de nuevo.',
  'audio-capture': 'No encontré un micrófono.',
  network: 'El reconocimiento de voz necesita conexión a internet.',
};

const sinSuscripcion = () => () => undefined;

/**
 * Dictado con el reconocimiento de voz del navegador. `disponible` es `false` donde no existe (queda el micrófono del
 * teclado). `alEscuchar` recibe el texto reconocido hasta el momento.
 */
export function useDictado(alEscuchar: (texto: string) => void, alFallar: (mensaje: string) => void) {
  const disponible = useSyncExternalStore(
    sinSuscripcion,
    () => constructorVoz() !== undefined,
    () => false,
  );
  const [escuchando, setEscuchando] = useState(false);
  const actual = useRef<Reconocimiento | null>(null);
  // Las funciones cambian en cada dibujo; el reconocimiento en curso usa siempre las últimas.
  const avisos = useRef({ alEscuchar, alFallar });
  useEffect(() => {
    avisos.current = { alEscuchar, alFallar };
  });

  const soltar = useCallback(() => {
    const r = actual.current;
    actual.current = null;
    if (!r) return;
    r.onresult = r.onerror = r.onend = null;
    r.abort();
  }, []);

  // Al cerrar el panel se apaga el micrófono.
  useEffect(() => soltar, [soltar]);

  const detener = useCallback(() => {
    soltar();
    setEscuchando(false);
  }, [soltar]);

  const escuchar = useCallback(() => {
    const Voz = constructorVoz();
    if (!Voz) return;
    soltar();
    const r = new Voz();
    r.lang = 'es-CR';
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      avisos.current.alEscuchar(
        Array.from(e.results, (x) => x[0]?.transcript ?? '')
          .join('')
          .trim(),
      );
    };
    r.onerror = (e) => {
      if (e.error !== 'aborted') avisos.current.alFallar(MENSAJES[e.error] ?? 'No pude reconocer la voz. Escribe tu mensaje.');
    };
    r.onend = () => {
      actual.current = null;
      setEscuchando(false);
    };
    actual.current = r;
    try {
      r.start();
      setEscuchando(true);
    } catch {
      actual.current = null;
      avisos.current.alFallar('No pude encender el micrófono.');
    }
  }, [soltar]);

  return { disponible, escuchando, escuchar, detener };
}
