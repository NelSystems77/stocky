'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { claveChango, mensajeErrorClave } from '@/lib/functions/chango';

/** Ajustes de la farmacia 772: su propia clave de Gemini para Chango IA. La clave no se vuelve a mostrar. Requiere conexión. */
export function SeccionClaveChango() {
  const { mostrar } = useToast();
  // `undefined` = cargando; `null` = sin clave.
  const [terminacion, setTerminacion] = useState<string | null | undefined>(undefined);
  const [sinRed, setSinRed] = useState(false);
  const [clave, setClave] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [confirmando, setConfirmando] = useState(false);

  useEffect(() => {
    let vigente = true;
    claveChango({ accion: 'estado' }).then(
      (t) => vigente && setTerminacion(t),
      () => vigente && setSinRed(true),
    );
    return () => {
      vigente = false;
    };
  }, []);

  async function enviar(peticion: { accion: 'guardar'; clave: string } | { accion: 'quitar' }) {
    setOcupado(true);
    try {
      setTerminacion(await claveChango(peticion));
      setClave('');
      setConfirmando(false);
      mostrar(peticion.accion === 'guardar' ? 'Clave guardada. Ya puedes usar Chango IA.' : 'Clave quitada.', { tono: 'ok' });
    } catch (e) {
      mostrar(mensajeErrorClave(e), { tono: 'error' });
    } finally {
      setOcupado(false);
    }
  }

  return (
    <section aria-label="Chango IA" className="mt-8 flex flex-col gap-3">
      <h2 className="text-lg font-semibold">Chango IA: tu clave</h2>
      <Card className="flex flex-col gap-3 text-sm">
        <p className="text-text-muted">
          Para usar Chango necesitas tu propia clave de Gemini: el uso, y cualquier costo, queda en tu cuenta de Google. Créala en{' '}
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-accent underline">
            Google AI Studio
          </a>{' '}
          («Create API key»), cópiala y pégala aquí. No la compartas con nadie.
        </p>
        {sinRed && <p className="text-warning">No se pudo consultar. Necesitas conexión a internet.</p>}
        {!sinRed && terminacion === undefined && (
          <p role="status" className="animate-pulse text-text-muted">
            Cargando…
          </p>
        )}
        {terminacion !== undefined && (
          <>
            <p>
              {terminacion === null ? (
                'Todavía no has puesto una clave.'
              ) : (
                <>
                  Clave guardada, termina en <span className="font-mono">{terminacion}</span>.
                </>
              )}
            </p>
            <form
              className="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void enviar({ accion: 'guardar', clave });
              }}
            >
              <label className="flex flex-col gap-1">
                {terminacion === null ? 'Tu clave' : 'Cambiar por otra clave'}
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={clave}
                  onChange={(e) => setClave(e.target.value)}
                  className="min-h-11 w-full rounded-2xl bg-surface-2 px-4 font-mono text-text"
                />
              </label>
              <Button type="submit" disabled={ocupado || clave.trim() === ''} className="self-start">
                {ocupado ? 'Comprobando…' : 'Guardar clave'}
              </Button>
            </form>
            {terminacion !== null && (
              <Button variante="secundario" disabled={ocupado} className="self-start" onClick={() => (confirmando ? void enviar({ accion: 'quitar' }) : setConfirmando(true))}>
                {confirmando ? 'Confirmar: quitar la clave' : 'Quitar clave'}
              </Button>
            )}
          </>
        )}
      </Card>
    </section>
  );
}
