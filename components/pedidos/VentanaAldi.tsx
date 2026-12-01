'use client';

import { format, parseISO } from 'date-fns';
import { es } from 'date-fns/locale';
import { BellRing } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { guardarProgramado, suscribirProgramados } from '@/lib/db/pedidosEnvios';
import { hoyCostaRica } from '@/lib/domain/calendario';
import { ID_RECORDATORIO_ALDI, ventanaPedidoAldi } from '@/lib/domain/pedidoAldi';
import { recordatorioPedidoAldi, type Programado } from '@/lib/domain/pedidosEnvios';

const dia = (f: string) => format(parseISO(f), "EEEE d 'de' MMM", { locale: es });

/** Cuándo hacer el pedido (de 15 a 9 días antes del ingreso) y el recordatorio en Agenda → Pedidos. */
export function VentanaAldi({ uid, feriados }: { uid: string; feriados: readonly string[] }) {
  const { mostrar } = useToast();
  // `undefined` = cargando.
  const [pedidos, setPedidos] = useState<Programado[] | undefined>(undefined);
  useEffect(() => suscribirProgramados(uid, 'pedido', setPedidos), [uid]);

  const hoy = hoyCostaRica();
  const v = ventanaPedidoAldi(hoy, feriados);
  const recordatorio = pedidos?.find((p) => p.id === ID_RECORDATORIO_ALDI);

  function activar() {
    const nuevo = recordatorio ? { ...recordatorio, activo: true } : recordatorioPedidoAldi(hoyCostaRica());
    void guardarProgramado(uid, nuevo).catch(() => mostrar('No se pudo activar el recordatorio.', { tono: 'error' }));
    mostrar('Recordatorio activado. Lo ves en Agenda → Pedidos.', { tono: 'ok' });
  }

  return (
    <section aria-label="Cuándo hacer el pedido" className={`flex flex-col gap-2 rounded-2xl bg-surface p-3 text-sm ${v.abierta ? 'border border-warning/50' : ''}`}>
      <p>
        <span className={`font-semibold ${v.abierta ? 'text-warning' : ''}`}>{v.abierta ? 'Toca hacer el pedido' : 'Próximo pedido'}:</span> del {dia(v.desde)} al {dia(v.limite)}
        {hoy === v.limite ? ' (hoy es el último día)' : ''}. Se recibe el {dia(v.ingreso)}.
      </p>
      {pedidos !== undefined &&
        (recordatorio?.activo ? (
          <p className="text-xs text-text-muted">
            Recordatorio activo en{' '}
            <Link href="/agenda/" className="font-semibold text-accent">
              Agenda → Pedidos
            </Link>
            .
          </p>
        ) : (
          <Button variante="secundario" className="self-start" onClick={activar}>
            <BellRing aria-hidden className="size-4" />
            Activar recordatorio
          </Button>
        ))}
    </section>
  );
}
