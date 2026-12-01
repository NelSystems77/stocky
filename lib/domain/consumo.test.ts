import { describe, expect, it } from 'vitest';
import { cobertura, consumoDiario, consumoDiarioPromedio, consumosEnBase } from './consumo';

describe('consumo', () => {
  it('consumo diario = cantidad ÷ días hábiles', () => {
    expect(consumoDiario(100, 5)).toBe(20);
    expect(consumoDiario(100, 0)).toBeNull();
  });
  it('promedia solo las últimas 4 cargas', () => {
    const cargas = [
      { cantidad: 1000, diasHabiles: 1 }, // fuera de ventana
      { cantidad: 10, diasHabiles: 1 },
      { cantidad: 20, diasHabiles: 1 },
      { cantidad: 30, diasHabiles: 1 },
      { cantidad: 40, diasHabiles: 1 },
    ];
    expect(consumoDiarioPromedio(cargas)).toBe(25);
  });
  it('ignora cargas sin días hábiles y devuelve null si no hay ninguna', () => {
    expect(consumoDiarioPromedio([{ cantidad: 5, diasHabiles: 0 }])).toBeNull();
    expect(consumoDiarioPromedio([])).toBeNull();
  });
});

describe('cobertura', () => {
  it('existencia ÷ consumo diario', () => {
    expect(cobertura(100, 20)).toBe(5);
  });
  it('sin consumo → null, nunca divide entre cero', () => {
    expect(cobertura(100, null)).toBeNull();
    expect(cobertura(100, 0)).toBeNull();
  });
});

describe('consumosEnBase (el reporte de consumos de bodega no trae UD)', () => {
  const productos = [
    { codigo: '110-16-0010', ud: 'CN', descripcion: 'PARACETAMOL' },
    { codigo: '110-23-7015', ud: 'FC', descripcion: 'FLUTICASONA' },
  ];
  it('convierte con la UD de las existencias: CN son cientos, los frascos valen 1', () => {
    const r = consumosEnBase([{ codigo: '110-16-0010', despachado: 20950 }, { codigo: '110-23-7015', despachado: 184 }], productos);
    expect(r.consumos.map((c) => [c.codigo, c.ud, c.cantidad])).toEqual([
      ['110-16-0010', 'CN', 2_095_000],
      ['110-23-7015', 'FC', 184],
    ]);
    expect(r.sinProducto).toEqual([]);
  });
  it('lo que no está en las existencias queda aparte: no se adivina su UD', () => {
    const r = consumosEnBase([{ codigo: '110-99-9999', despachado: 5 }], productos);
    expect(r.consumos).toEqual([]);
    expect(r.sinProducto).toEqual([{ codigo: '110-99-9999', despachado: 5 }]);
  });
});
