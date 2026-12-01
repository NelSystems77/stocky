'use client';

import { useState } from 'react';
import { formatearNumero } from '@/lib/domain/formato';
import { factorPropio, FACTOR_MAXIMO } from '@/lib/domain/pedidoAldi';

interface Props {
  codigo: string;
  /** Factor propio guardado; sin él se usa el del pedido. */
  propio: number | undefined;
  /** Factor del pedido, como ayuda. */
  general: number;
  /** `null` quita el factor propio. */
  alGuardar: (factor: number | null) => void;
  alFallar: (mensaje: string) => void;
}

/** Campo «factor de este producto»: se guarda al salir del campo o con Enter y vale para los próximos pedidos. */
export function FactorProducto({ codigo, propio, general, alGuardar, alFallar }: Props) {
  // `null` = la persona no está escribiendo: se muestra lo guardado.
  const [texto, setTexto] = useState<string | null>(null);
  const guardado = propio === undefined ? '' : String(propio);

  function confirmar() {
    if (texto === null) return;
    const limpio = texto.trim().replace(',', '.');
    setTexto(null);
    if (limpio === guardado) return;
    if (limpio === '') return alGuardar(null);
    const n = factorPropio(Number(limpio));
    if (n === null) return alFallar(`El factor debe ser mayor que 0 y no pasar de ${FACTOR_MAXIMO}.`);
    alGuardar(n);
  }

  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="text-xs text-text-muted">Factor propio</span>
      <input
        inputMode="decimal"
        aria-label={`Factor propio de ${codigo}`}
        placeholder={formatearNumero(general)}
        value={texto ?? guardado}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={confirmar}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        className="min-h-11 w-20 rounded-xl bg-surface-2 px-3 text-right tabular-nums text-text"
      />
    </label>
  );
}
