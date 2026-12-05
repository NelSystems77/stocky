import { describe, expect, it } from 'vitest';
import { aplicarCorrecciones, corregirLote } from './correccionLotes';
import { idLote, type Lote, type LoteGuardado } from './lotes';

const base: Lote = { codigo: '110-16-0010', ud: 'CN', descripcion: 'X', lote: 'A1', vence: '2027-01-31', cantidad: 100, valor: 10 };
const guardado = (extra: Partial<LoteGuardado> = {}): LoteGuardado => ({
  ...base,
  id: idLote(base.codigo, base.lote, base.vence),
  estado: 'activo',
  cantidadIngresada: 100,
  fechaIngreso: '2026-11-01',
  ultimaVez: '2026-11-30',
  ...extra,
});
const hoy = '2026-12-05';
const corregido = () => {
  const r = corregirLote(guardado(), { lote: 'A2', vence: '2026-12-01' }, [guardado()], hoy);
  if (!r.ok) throw new Error(r.error);
  return r.valor;
};

describe('corregir un lote', () => {
  it('cambia el id, recuerda lo que decía el reporte y recalcula si venció', () => {
    expect(corregido()).toMatchObject({ id: '110-16-0010_A2_2026-12-01', lote: 'A2', vence: '2026-12-01', estado: 'vencido', original: { lote: 'A1', vence: '2027-01-31' } });
  });
  it('al volver al dato original deja de ser corrección y conserva el primer original', () => {
    const otra = corregirLote(corregido(), { lote: 'A3', vence: '2027-03-01' }, [], hoy);
    expect(otra.ok && otra.valor.original).toEqual({ lote: 'A1', vence: '2027-01-31' });
    const vuelta = corregirLote(corregido(), { lote: 'A1', vence: '2027-01-31' }, [], hoy);
    expect(vuelta.ok && 'original' in vuelta.valor).toBe(false);
  });
  it('rechaza vacíos, fechas que no existen, sin cambios y duplicados', () => {
    const otro = guardado({ id: idLote(base.codigo, 'B', base.vence), lote: 'B' });
    for (const e of [{ lote: ' ', vence: base.vence }, { lote: 'A1', vence: '2027-02-30' }, { lote: 'A1', vence: base.vence }, { lote: 'B', vence: base.vence }]) {
      expect(corregirLote(guardado(), e, [guardado(), otro], hoy).ok).toBe(false);
    }
  });
});

describe('importar con correcciones', () => {
  it('mantiene lo corregido y lo informa', () => {
    const r = aplicarCorrecciones([{ ...base, cantidad: 60 }], [corregido()]);
    expect(r.lotes).toEqual([{ ...base, lote: 'A2', vence: '2026-12-01', cantidad: 60 }]);
    expect(r.aplicadas).toEqual([{ codigo: base.codigo, reporte: { lote: 'A1', vence: '2027-01-31' }, tuyo: { lote: 'A2', vence: '2026-12-01' } }]);
  });
  it('si el reporte ya trae lo corregido, no hay nada que aplicar; y suma si coinciden', () => {
    expect(aplicarCorrecciones([{ ...base, lote: 'A2', vence: '2026-12-01' }], [corregido()]).aplicadas).toEqual([]);
    const r = aplicarCorrecciones([base, { ...base, lote: 'A2', vence: '2026-12-01', cantidad: 5 }], [corregido()]);
    expect(r.lotes.map((l) => l.cantidad)).toEqual([105]);
  });
});
