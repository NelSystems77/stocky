import { describe, expect, it } from 'vitest';
import { resumirFactura, revisarLotes, textoCondicion, unirLineasFactura, vencimientoMasProximo, type LineaFactura } from './facturaAldi';

const linea = (codigo: string, solicitada: number, despachada: number, extra: Partial<LineaFactura> = {}): LineaFactura => ({
  codigo,
  ud: 'CN',
  descripcion: `PRODUCTO ${codigo}`,
  solicitada,
  despachada,
  condicion: despachada === 0 ? '6-0' : '2',
  lotes: despachada > 0 ? [{ lote: 'L1', cantidad: despachada, vence: '2028-05-31' }] : [],
  ...extra,
});

describe('totales del memorando', () => {
  const lineas = [linea('110-16-0010', 6200, 7200), linea('110-32-7070', 2500, 0), linea('110-13-0795', 1400, 1400), linea('460-04-0001', 51200, 0)];

  it('pedidos = recibidos + en cero', () => {
    const r = resumirFactura(lineas);
    expect(r).toMatchObject({ pedidos: 4, recibidos: 2 });
    expect(r.enCero.map((l) => l.codigo)).toEqual(['110-32-7070', '460-04-0001']);
  });
  it('un despacho con menos de lo solicitado cuenta como recibido; solo el 0 es «en cero»', () => {
    expect(resumirFactura([linea('110-16-0010', 100, 40)])).toMatchObject({ pedidos: 1, recibidos: 1, enCero: [] });
  });
  it('sin líneas no hay nada', () => {
    expect(resumirFactura([])).toEqual({ pedidos: 0, recibidos: 0, enCero: [] });
  });
});

describe('unir varios archivos', () => {
  it('el mismo producto en dos facturas suma cantidades y lotes, y queda en el orden de SIFA', () => {
    const r = unirLineasFactura([linea('110-16-0010', 100, 100), linea('110-04-0001', 5, 5)], [linea('110-16-0010', 50, 0)]);
    expect(r.map((l) => l.codigo)).toEqual(['110-04-0001', '110-16-0010']);
    expect(r[1]).toMatchObject({ solicitada: 150, despachada: 100 });
    expect(r[1]?.lotes).toHaveLength(1);
  });
  it('no cambia las líneas originales', () => {
    const a = linea('110-16-0010', 100, 100);
    unirLineasFactura([a], [linea('110-16-0010', 1, 1)]);
    expect(a).toMatchObject({ solicitada: 100, despachada: 100 });
    expect(a.lotes).toHaveLength(1);
  });
});

describe('revisión de lotes y vencimientos', () => {
  it('detecta lo que llegó sin lotes y los lotes que no suman', () => {
    const r = revisarLotes([linea('1', 10, 10, { lotes: [] }), linea('2', 10, 10, { lotes: [{ lote: 'A', cantidad: 4, vence: '2028-01-31' }] }), linea('3', 10, 10), linea('4', 10, 0)]);
    expect(r.sinLotes.map((l) => l.codigo)).toEqual(['1']);
    expect(r.noSuman.map((l) => l.codigo)).toEqual(['2']);
  });
  it('el vencimiento más próximo de varios lotes', () => {
    const l = linea('1', 9, 9, { lotes: [{ lote: 'A', cantidad: 4, vence: '2029-04-30' }, { lote: 'B', cantidad: 5, vence: '2027-06-30' }] });
    expect(vencimientoMasProximo(l)).toBe('2027-06-30');
    expect(vencimientoMasProximo(linea('2', 1, 0))).toBeNull();
  });
  it('explica las condiciones de despacho', () => {
    expect(textoCondicion('6-0')).toBe('Cero abastecimiento');
    expect(textoCondicion('2')).toContain('empaque');
    expect(textoCondicion('')).toBe('');
  });
});
