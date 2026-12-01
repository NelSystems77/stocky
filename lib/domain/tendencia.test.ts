import { describe, expect, it } from 'vitest';
import type { ConsumoImportado } from './riesgo';
import { armarTramos, calcularTendencia, enUDAlMes, notaTendencia, textoCambio, type ProductoTendencia } from './tendencia';

const c = (desde: string, periodo: string, cantidad: number): ConsumoImportado => ({ desde, periodo, cantidad });
const OCT = ['2026-10-01', '2026-10-31'] as const;
const NOV = ['2026-11-01', '2026-11-30'] as const;
const DIC = ['2026-12-01', '2026-12-31'] as const;
const SEIS = ['2026-05-30', '2026-11-30'] as const; // 185 días

const tramos = (...lista: ConsumoImportado[]) => armarTramos(new Map([['a', lista]]));

describe('armarTramos', () => {
  it('meses seguidos: un tramo cada uno, del más antiguo al más reciente', () => {
    const r = tramos(c(...NOV, 300), c(...OCT, 310));
    expect(r.tramos.map((t) => [t.desde, t.hasta, t.dias, t.resto])).toEqual([[...OCT, 31, false], [...NOV, 30, false]]);
    expect(r.descartados).toEqual([]);
  });
  it('del reporte de 6 meses se usa lo que sobra al quitar el mes que contiene', () => {
    const r = tramos(c(...SEIS, 1850), c(...NOV, 300));
    expect(r.tramos).toHaveLength(2);
    expect(r.tramos[0]).toMatchObject({ desde: '2026-05-30', hasta: '2026-10-31', dias: 155, resto: true });
    expect(r.tramos[0]?.consumo.get('a')).toBe(1550);
    expect(r.tramos[1]).toMatchObject({ desde: NOV[0], dias: 30, resto: false });
  });
  it('un mes posterior al de 6 meses no lo toca', () => {
    const r = tramos(c(...SEIS, 1850), c(...DIC, 310));
    expect(r.tramos.map((t) => [t.dias, t.resto])).toEqual([[185, false], [31, false]]);
  });
  it('descarta los períodos cortos y los que se cruzan a medias', () => {
    const r = tramos(c(...NOV, 300), c('2026-12-01', '2026-12-05', 40), c('2026-11-15', '2027-01-15', 600));
    expect(r.tramos).toHaveLength(1);
    expect(r.descartados.map((d) => d.motivo)).toEqual(['traslapado', 'corto']);
  });
  it('un reporte largo cubierto del todo por meses no aporta nada', () => {
    const r = tramos(c(...OCT, 310), c(...NOV, 300), c('2026-10-01', '2026-11-30', 610));
    expect(r.tramos).toHaveLength(2);
    expect(r.descartados).toEqual([{ desde: '2026-10-01', hasta: '2026-11-30', motivo: 'repetido' }]);
  });
  it('el resto nunca es negativo', () => {
    expect(tramos(c(...SEIS, 100), c(...NOV, 300)).tramos[0]?.consumo.get('a')).toBe(0);
  });
  it('un «Productos en despacho» sin «desde» cuenta desde el día 1 del mes', () => {
    expect(tramos({ periodo: '2026-11-30', cantidad: 10 }).tramos[0]).toMatchObject({ desde: '2026-11-01', dias: 30 });
  });
  it('un producto que no aparece en un período del reporte largo no genera consumo negativo en otros', () => {
    const r = armarTramos(new Map([['a', [c(...SEIS, 1850)]], ['b', [c(...NOV, 50)]]]));
    expect(r.tramos[0]?.consumo.get('b')).toBe(0);
    expect(r.tramos[0]?.consumo.get('a')).toBe(1850);
  });
});

const producto = (codigo: string, extra: Partial<ProductoTendencia> = {}): ProductoTendencia => ({ codigo, descripcion: codigo, ud: 'CN', existencia: 1000, ...extra });
const mensual = (octubre: number, noviembre: number) => [c(...OCT, octubre), c(...NOV, noviembre)];

describe('calcularTendencia', () => {
  // Cantidades diarias fáciles: octubre 31 días, noviembre 30.
  const consumos = new Map([
    ['sube', mensual(3100, 6000)],
    ['baja', mensual(6200, 3000)],
    ['igual', mensual(3100, 3300)],
    ['nuevo', [c(...NOV, 3000)]],
    ['parado', [c(...OCT, 3100)]],
    ['poquito', mensual(31, 60)],
  ]);
  const productos = ['sube', 'baja', 'igual', 'nuevo', 'parado', 'poquito', 'sinnada'].map((x) => producto(x));
  const r = calcularTendencia(productos, consumos, 20);
  const fila = (codigo: string) => r.filas.find((f) => f.codigo === codigo);

  it('compara el último período con el anterior, llevados a un mes', () => {
    expect(fila('sube')).toMatchObject({ grupo: 'sube', antes: 3040, reciente: 6080, cambio: 100, muyBajo: false });
    expect(fila('baja')).toMatchObject({ grupo: 'baja', cambio: -50 });
    expect(fila('igual')).toMatchObject({ grupo: 'estable', cambio: 10 });
  });
  it('nuevo consumo, sin movimiento y sin nada', () => {
    expect(fila('nuevo')).toMatchObject({ grupo: 'nuevo', antes: 0, cambio: null });
    expect(fila('parado')).toMatchObject({ grupo: 'sinMovimiento', reciente: 0, cambio: -100 });
    expect(fila('sinnada')).toBeUndefined();
  });
  it('marca el consumo muy bajo (menos de 1 UD al mes)', () => {
    expect(fila('poquito')).toMatchObject({ grupo: 'sube', muyBajo: true });
  });
  it('el umbral decide qué es un cambio', () => {
    expect(calcularTendencia(productos, consumos, 50).filas.find((f) => f.codigo === 'baja')?.grupo).toBe('estable');
    expect(calcularTendencia(productos, consumos, 5).filas.find((f) => f.codigo === 'igual')?.grupo).toBe('sube');
  });
  it('ordena por grupo y por tamaño del cambio', () => {
    expect(r.filas.map((f) => f.grupo)).toEqual(['sube', 'sube', 'baja', 'nuevo', 'sinMovimiento', 'estable']);
  });
  it('el «antes» es el promedio de todos los anteriores, ponderado por sus días', () => {
    const tres = new Map([['a', [c(...OCT, 3100), c(...NOV, 6000), c(...DIC, 3100)]]]);
    // Antes: (3100 + 6000) / 61 días ≈ 149,18 al día.
    expect(calcularTendencia([producto('a')], tres, 20).filas[0]).toMatchObject({ grupo: 'baja', cambio: -33 });
  });
  it('con un solo período da la línea base: el consumo medio mensual, sin tendencia', () => {
    const uno = calcularTendencia([producto('a'), producto('b')], new Map([['a', [c(...SEIS, 185000)]]]), 20);
    expect(uno.filas).toEqual([]);
    expect(uno.tramos).toHaveLength(1);
    expect(uno.base).toEqual([{ codigo: 'a', descripcion: 'a', ud: 'CN', mensual: 30400, enCero: false, muyBajo: false }]);
  });
  it('con dos períodos ya no hay línea base', () => {
    expect(r.base).toEqual([]);
  });
  it('muestra el promedio mensual con un decimal', () => {
    expect(enUDAlMes(12258.064, 'CN')).toBe(122.6);
    expect(enUDAlMes(30400, 'CN')).toBe(304);
  });
  it('avisa si está en 0', () => {
    const f = calcularTendencia([producto('a', { existencia: 0 })], new Map([['a', mensual(3100, 300)]]), 20).filas[0]!;
    expect(notaTendencia(f)).toContain('En 0');
    expect([textoCambio(35), textoCambio(-20), textoCambio(null)]).toEqual(['+35 %', '-20 %', '—']);
  });
});
