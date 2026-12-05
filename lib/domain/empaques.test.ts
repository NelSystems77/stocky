import { describe, expect, it } from 'vitest';
import { cajasAprox, leerArchivoEmpaques, normalizarEmpaques, textoEmpaque, validarEmpaque } from './empaques';

const entrada = { usaMenor: true, menor: '100', usaMayor: true, mayor: '14400' };

describe('empaques', () => {
  it('valida una o las dos cajas', () => {
    expect(validarEmpaque(entrada)).toEqual({ ok: true, valor: { menor: 100, mayor: 14400 } });
    expect(validarEmpaque({ ...entrada, usaMenor: false })).toEqual({ ok: true, valor: { menor: null, mayor: 14400 } });
    expect(validarEmpaque({ ...entrada, menor: '1,5' }).ok).toBe(false);
    expect(validarEmpaque({ ...entrada, mayor: '50' }).ok).toBe(false);
    expect(validarEmpaque({ ...entrada, usaMenor: false, usaMayor: false }).ok).toBe(false);
  });

  it('dice cuántas cajas son: grandes si llena una, si no pequeñas', () => {
    const e = { menor: 100, mayor: 14400 };
    expect(cajasAprox(1111800, e)).toBe('77,2 grandes'); // 11 118 CN de irbesartán, cajas de 144 CN
    expect(cajasAprox(1200, e)).toBe('12 pequeñas');
    expect(cajasAprox(-28800, e)).toBe('-2 grandes');
    expect(cajasAprox(50, { menor: null, mayor: 100 })).toBe('0,5 grandes');
    expect(cajasAprox(42, { menor: 28, mayor: null })).toBe('1,5 pequeñas');
    expect(cajasAprox(42, undefined)).toBe('—');
  });

  it('lee lo guardado y descarta lo inválido', () => {
    const m = normalizarEmpaques({ '110-16-0010': { menor: 28, mayor: null }, '110-16-0011': { menor: 0 }, basura: { menor: 3 } });
    expect([...m]).toEqual([['110-16-0010', { menor: 28, mayor: null }]]);
  });

  it('lee el archivo de «Cajas» sin pisar lo ya registrado', () => {
    const archivo = JSON.stringify([
      { codigo: '1-10-07-1780', menor: 28, mayor: 2688 },
      { codigo: '110-16-0010', menor: null, mayor: 60 },
      { codigo: 'x', menor: 1 },
    ]);
    expect(leerArchivoEmpaques(archivo, new Map([['110-16-0010', { menor: 1, mayor: null }]]))).toEqual({
      nuevos: [['110-07-1780', { menor: 28, mayor: 2688 }]],
      yaRegistrados: 1,
      invalidos: 1,
    });
    expect(leerArchivoEmpaques('no es json', new Map())).toBeNull();
    expect(leerArchivoEmpaques('{}', new Map())).toBeNull();
  });

  it('texto del empaque', () => {
    expect(textoEmpaque({ menor: 100, mayor: 14400 })).toContain('(144 pequeñas)');
  });
});
