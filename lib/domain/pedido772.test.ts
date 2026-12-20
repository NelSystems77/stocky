import { describe, expect, it } from 'vitest';
import { armarPedido772, grupoDeSemana, grupoPorDefecto, lineaDe, paraEnviar, proponer772, proximoMiercoles, sobraPorVencer, type Producto772 } from './pedido772';

describe('grupos', () => {
  it('propone por UD y descripción', () => {
    expect(grupoPorDefecto('110-16-0010', 'CN', 'PARACETAMOL 500 MG, TABLETA')).toBe('solidos');
    expect(grupoPorDefecto('1-10-46-2670', 'TU', 'OXIDO DE ZINC CREMA')).toBe('solidos');
    expect(grupoPorDefecto('110-02-3270', 'FA', 'CEFTRIAXONA INYECTABLE')).toBe('liquidos');
    expect(grupoPorDefecto('110-49-2440', 'CN', 'PREPARACION ANTIHEMORROIDAL. SUPOSITORIO')).toBe('liquidos');
    expect(grupoPorDefecto('110-23-7525', 'FC', 'FORMOTEROL INHALADOR')).toBe('liquidos');
    expect(grupoPorDefecto('227-02-0140', 'UD', 'PRESERVATIVO')).toBe('otros');
  });
  it('alternan cada semana desde el 09/12 (líquidos)', () => {
    expect(['2026-12-07', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-02'].map(grupoDeSemana)).toEqual(['liquidos', 'liquidos', 'solidos', 'liquidos', 'solidos']);
    expect(proximoMiercoles('2026-12-05')).toBe('2026-12-09');
    expect(proximoMiercoles('2026-12-09')).toBe('2026-12-09');
  });
});

const p = (extra: Partial<Producto772> = {}): Producto772 => ({ codigo: '110-16-0010', descripcion: 'X', ud: 'FC', cuota: 500, existencia: 40, consumoMensual: (100 * 30.4) / 15, ...extra });

describe('pedido de 15 días', () => {
  it('consumo diario × (15 días + colchón) − existencia, sin restar el consumo previo a la llegada', () => {
    // 100 en 15 días = 6,667 por día; existencia 40.
    expect(lineaDe(p(), 0).calculada).toBe(60); // sin colchón: 15 días = 100 − 40
    expect(lineaDe(p(), 1)).toMatchObject({ consumo: 100, calculada: 67, alcanza: 6 }); // 16 días = 106,67 − 40
    expect(lineaDe(p(), 2).calculada).toBe(74); // 113,33 − 40 = 73,33, hacia arriba
    expect(lineaDe(p(), 3).calculada).toBe(80); // 120 − 40
  });
  it('lo que ya alcanza no se propone; en 0 sin consumo va a revisar hasta la cuota', () => {
    expect(proponer772([p({ existencia: 200 })], 1)).toEqual([]);
    expect(proponer772([p({ existencia: 0, consumoMensual: null })], 1)[0]).toMatchObject({ calculada: 500, revisar: true });
    expect(proponer772([p({ existencia: 10, consumoMensual: null })], 1)).toEqual([]);
  });
  it('ordena por lo que antes se acaba y la cuota no es tope', () => {
    const r = proponer772([p(), p({ codigo: '110-00-0002', existencia: 0, cuota: 10 })], 1);
    expect(r.map((l) => [l.codigo, l.calculada])).toEqual([['110-00-0002', 107], ['110-16-0010', 67]]);
  });
  it('la persona cambia, quita y agrega lo que quiera', () => {
    const propuesta = proponer772([p(), p({ codigo: '110-00-0002' })], 1);
    const extra = lineaDe(p({ codigo: '110-00-0009', existencia: 900 }), 1);
    const r = armarPedido772(propuesta, { cantidades: { '110-16-0010': '90', '110-00-0009': '3' }, quitadas: new Set(['110-00-0002']), agregadas: [extra] });
    expect(r.map((l) => [l.codigo, l.cantidad, l.manual ?? false])).toEqual([['110-00-0009', 3, true], ['110-16-0010', 90, false]]);
    expect(paraEnviar(armarPedido772(propuesta, { cantidades: { '110-16-0010': '0' }, quitadas: new Set(), agregadas: [] }))).toHaveLength(1);
  });
});

describe('lo que podría vencer sin gastarse', () => {
  const lote = (vence: string, cantidad: number) => ({ codigo: 'x', vence, cantidad });
  it('gasta primero lo que antes vence', () => {
    // 10 por día: hasta el 15/12 caben 100 de los 150 del primer lote.
    expect(sobraPorVencer([lote('2027-06-01', 100), lote('2026-12-15', 150)], 304, '2026-12-05')).toBe(50);
    expect(sobraPorVencer([lote('2026-12-15', 80)], 304, '2026-12-05')).toBe(0);
    expect(sobraPorVencer([lote('2026-12-15', 80)], null, '2026-12-05')).toBe(0);
  });
});
