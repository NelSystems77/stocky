'use client';

import { useId, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { validarPropio, MAX_DESCRIPCION, MAX_UD, type ProductoBase } from '@/lib/domain/medicamentos';

interface Props {
  codigoInicial?: string;
  /** Lo que ya se puede elegir: no se duplica un código. */
  existentes: readonly { codigo: string }[];
  alGuardar: (p: ProductoBase) => void;
}

/**
 * Datos de un medicamento nuevo. No es un `<form>` porque también se dibuja dentro del formulario de otro registro:
 * por eso Enter se atiende aquí y no envía el de afuera.
 */
export function FormularioMedicamento({ codigoInicial = '', existentes, alGuardar }: Props) {
  const idUD = useId();
  const [codigo, setCodigo] = useState(codigoInicial);
  const [descripcion, setDescripcion] = useState('');
  const [ud, setUd] = useState('');
  const [error, setError] = useState('');
  const campo = 'min-h-11 rounded-xl border border-text-muted/30 bg-surface px-3 text-sm text-text';

  function guardar() {
    const r = validarPropio({ codigo, descripcion, ud }, existentes);
    if (!r.ok) return setError(r.error);
    setCodigo('');
    setDescripcion('');
    setUd('');
    setError('');
    alGuardar(r.valor);
  }

  return (
    <div
      className="flex flex-col gap-2 rounded-xl border border-surface-2 p-2 text-xs text-text-muted"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return;
        e.preventDefault();
        guardar();
      }}
    >
      <label className="flex flex-col gap-1">
        Código
        <input value={codigo} onChange={(e) => setCodigo(e.target.value)} autoComplete="off" placeholder="110-16-0010" className={`${campo} font-mono`} />
      </label>
      <label className="flex flex-col gap-1">
        Nombre del medicamento
        <input value={descripcion} maxLength={MAX_DESCRIPCION} onChange={(e) => setDescripcion(e.target.value)} autoComplete="off" className={campo} />
      </label>
      <label className="flex flex-col gap-1">
        UD (CN, FC, TR…)
        <input value={ud} list={idUD} maxLength={MAX_UD} onChange={(e) => setUd(e.target.value)} autoComplete="off" className={campo} />
        <datalist id={idUD}>
          <option value="CN" />
          <option value="FC" />
          <option value="TR" />
        </datalist>
      </label>
      {error && (
        <p role="alert" className="text-critical">
          {error}
        </p>
      )}
      <Button type="button" onClick={guardar}>
        Guardar medicamento
      </Button>
    </div>
  );
}
