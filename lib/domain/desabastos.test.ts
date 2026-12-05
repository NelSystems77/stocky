import { describe, expect, it } from 'vitest';
import { desabastosAbiertos, entradasPorRevisar, validarDesabasto, type Desabasto } from './desabastos';
import type { RegistroTraslado } from './traslados';

const d = (extra: Partial<Desabasto> = {}): Desabasto => ({ id: '1', codigo: '110-16-0010', desde: '2026-12-01', hasta: null, cuota: null, nota: '', revisado: null, ...extra });
const existencia = (cantidad: number, fecha: string) => [{ codigo: '110-16-0010', existencia: cantidad, fecha }];

describe('desabastos', () => {
  it('solo cuentan los que no se han levantado', () => {
    expect(desabastosAbiertos([d({ hasta: '2026-12-02' })]).size).toBe(0);
    expect(desabastosAbiertos([d()]).size).toBe(1);
  });

  it('no deja marcar dos veces ni con cuota no válida', () => {
    expect(validarDesabasto({ codigo: '1-10-16-0010', cuota: null, nota: '' }, [d()]).ok).toBe(false);
    expect(validarDesabasto({ codigo: '110-16-0010', cuota: 0, nota: '' }, []).ok).toBe(false);
    expect(validarDesabasto({ codigo: '1-10-16-0010', cuota: 500, nota: ' x ' }, [])).toEqual({ ok: true, valor: { codigo: '110-16-0010', cuota: 500, nota: 'x' } });
  });

  it('pregunta cuando un reporte posterior trae existencia', () => {
    expect(entradasPorRevisar([d()], existencia(100, '2026-12-12'))).toMatchObject([{ fecha: '2026-12-12', existencia: 100 }]);
    expect(entradasPorRevisar([d()], existencia(0, '2026-12-12'))).toEqual([]);
    expect(entradasPorRevisar([d()], existencia(100, '2026-12-01'))).toEqual([]);
  });

  it('tras «mantener» no repite la misma entrada, pero sí una posterior', () => {
    expect(entradasPorRevisar([d({ revisado: '2026-12-12' })], existencia(100, '2026-12-12'))).toEqual([]);
    expect(entradasPorRevisar([d({ revisado: '2026-12-12' })], existencia(100, '2026-12-20'))).toHaveLength(1);
  });

  it('un traslado recibido también es una entrada', () => {
    const t: RegistroTraslado = { id: 't', fecha: '2026-12-02', ordenSAP: '500001', tipo: 'recepcion', unidad: 'Hospital', items: [{ codigo: '110-16-0010', cantidad: 50 }], estado: 'recibido', fechaCierre: '2026-12-05', enSAP: false, enSIFA: false, notas: '' };
    expect(entradasPorRevisar([d()], [], [t])).toMatchObject([{ fecha: '2026-12-05', existencia: null }]);
    expect(entradasPorRevisar([d()], [], [{ ...t, items: [{ codigo: '110-16-0010', cantidad: 50, recibida: 0 }] }])).toEqual([]);
  });
});
