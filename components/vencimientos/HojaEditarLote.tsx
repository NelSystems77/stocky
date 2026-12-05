'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Hoja } from '@/components/ui/Hoja';
import { MAX_LOTE } from '@/lib/domain/correccionLotes';
import type { LoteGuardado } from '@/lib/domain/lotes';

interface Props {
  lote: LoteGuardado | null;
  alCerrar: () => void;
  /** Devuelve el motivo si no se pudo (para mostrarlo en la hoja). */
  alConfirmar: (lote: LoteGuardado, entrada: { lote: string; vence: string }) => string | null;
}

export function HojaEditarLote({ lote, alCerrar, alConfirmar }: Props) {
  return (
    <Hoja abierta={lote !== null} alCerrar={alCerrar} titulo="Corregir lote">
      {lote && <Formulario key={lote.id} actual={lote} alConfirmar={alConfirmar} />}
    </Hoja>
  );
}

function Formulario({ actual, alConfirmar }: { actual: LoteGuardado; alConfirmar: Props['alConfirmar'] }) {
  const [lote, setLote] = useState(actual.lote);
  const [vence, setVence] = useState(actual.vence);
  const [error, setError] = useState('');
  const campo = 'min-h-11 rounded-xl bg-surface-2 px-3 text-sm text-text';

  return (
    <form
      className="flex flex-col gap-3 text-xs text-text-muted"
      onSubmit={(e) => {
        e.preventDefault();
        setError(alConfirmar(actual, { lote, vence }) ?? '');
      }}
    >
      <p className="text-sm text-text">
        <span className="font-mono">{actual.codigo}</span> · {actual.descripcion}
      </p>
      {actual.original && (
        <p>
          El reporte dice: lote {actual.original.lote}, vence {actual.original.vence}.
        </p>
      )}
      <label className="flex flex-col gap-1">
        Número de lote
        <input value={lote} maxLength={MAX_LOTE} onChange={(e) => setLote(e.target.value)} autoComplete="off" className={`${campo} font-mono`} />
      </label>
      <label className="flex flex-col gap-1">
        Vence
        <input type="date" value={vence} onChange={(e) => setVence(e.target.value)} className={campo} />
      </label>
      <p>Tu corrección se mantiene aunque importes otro reporte; te avisaré si este dice otra cosa.</p>
      {error && (
        <p role="alert" className="text-critical">
          {error}
        </p>
      )}
      <Button type="submit">Guardar corrección</Button>
    </form>
  );
}
