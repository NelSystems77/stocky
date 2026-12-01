import { describe, expect, it } from 'vitest';
import { proponerAgotados } from './agotados';
import { avisosDeMarcas, normalizarMarcas, sinMarcados, textoMarca, validarMarca, type Marca } from './marcados';

const HOY = '2026-12-01';
const VIEJO = '110-16-0010';
const NUEVO = '110-16-0020';
const entrada = { codigo: VIEJO, motivo: 'reemplazado' as const, reemplazo: NUEVO, nota: '' };
const marca = (extra: Partial<Marca> = {}): Marca => ({ codigo: VIEJO, motivo: 'sinRotacion', reemplazo: null, nota: '', fecha: HOY, ...extra });

describe('validar una marca', () => {
  it('guarda el reemplazo y la fecha', () => {
    expect(validarMarca(entrada, HOY)).toEqual({ ok: true, valor: { codigo: VIEJO, motivo: 'reemplazado', reemplazo: NUEVO, nota: '', fecha: HOY } });
  });
  it('acepta el código largo y el reemplazo en blanco', () => {
    expect(validarMarca({ ...entrada, codigo: '1-10-16-0010', reemplazo: ' ' }, HOY)).toMatchObject({ ok: true, valor: { codigo: VIEJO, reemplazo: null } });
  });
  it('fuera de «reemplazado» no guarda reemplazo', () => {
    expect(validarMarca({ ...entrada, motivo: 'sinRotacion' }, HOY)).toMatchObject({ ok: true, valor: { reemplazo: null } });
  });
  it('rechaza códigos inválidos, reemplazarse a sí mismo y «otro» sin explicar', () => {
    expect(validarMarca({ ...entrada, codigo: 'abc' }, HOY).ok).toBe(false);
    expect(validarMarca({ ...entrada, reemplazo: 'abc' }, HOY).ok).toBe(false);
    expect(validarMarca({ ...entrada, reemplazo: VIEJO }, HOY).ok).toBe(false);
    expect(validarMarca({ ...entrada, motivo: 'otro', nota: '  ' }, HOY).ok).toBe(false);
  });
});

describe('leer las marcas guardadas', () => {
  it('toma las válidas e ignora lo que no se entienda', () => {
    const m = normalizarMarcas({
      [VIEJO]: { motivo: 'reemplazado', reemplazo: NUEVO, nota: 'x', fecha: HOY },
      [NUEVO]: { motivo: 'inventado', fecha: HOY },
      '110-05-0003': { motivo: 'sinRotacion', fecha: 'ayer' },
      basura: { motivo: 'sinRotacion', fecha: HOY },
    });
    expect([...m.keys()]).toEqual([VIEJO]);
    for (const malo of [undefined, null, 'x', 5]) expect(normalizarMarcas(malo).size).toBe(0);
  });
});

describe('efecto de la marca', () => {
  const producto = (codigo: string, existencia: number) => ({ codigo, cuota: 100, existencia, fechaReporte: HOY });

  it('lo marcado deja de contar como agotado', () => {
    const productos = [producto(VIEJO, 0), producto(NUEVO, 0)];
    const marcas = new Map([[VIEJO, marca()]]);
    expect(proponerAgotados(sinMarcados(productos, marcas), []).map((p) => p.codigo)).toEqual([NUEVO]);
  });
  it('describe el motivo', () => {
    expect(textoMarca(marca({ motivo: 'reemplazado', reemplazo: NUEVO }))).toBe(`Reemplazado por ${NUEVO}`);
    expect(textoMarca(marca())).toBe('Sin rotación');
    expect(textoMarca(marca({ motivo: 'otro', nota: 'Descontinuado' }))).toBe('Descontinuado');
  });
});

describe('avisos cuando un marcado reaparece', () => {
  const marcas = new Map([[VIEJO, marca({ fecha: '2026-12-15' })]]);
  const avisos = (existencia: number, consumos: { desde?: string; periodo: string; cantidad: number }[] = []) =>
    avisosDeMarcas(marcas, [{ codigo: VIEJO, existencia }], new Map([[VIEJO, consumos]]));

  it('con existencia', () => {
    expect(avisos(50)[0]).toMatchObject({ existencia: 50, consumo: false });
    expect(avisos(0)).toEqual([]);
  });
  it('con consumo en un mes que termina después de la marca', () => {
    expect(avisos(0, [{ desde: '2026-12-01', periodo: '2026-12-31', cantidad: 10 }])[0]).toMatchObject({ existencia: null, consumo: true });
    expect(avisos(0, [{ desde: '2027-01-01', periodo: '2027-01-31', cantidad: 10 }])).toHaveLength(1);
  });
  it('no avisa por consumo anterior, en cero, ni por un reporte largo que puede ser de antes', () => {
    expect(avisos(0, [{ desde: '2026-11-01', periodo: '2026-11-30', cantidad: 10 }])).toEqual([]);
    expect(avisos(0, [{ desde: '2027-01-01', periodo: '2027-01-31', cantidad: 0 }])).toEqual([]);
    expect(avisos(0, [{ desde: '2026-07-01', periodo: '2026-12-31', cantidad: 10 }])).toEqual([]);
  });
  it('un código que no está en el reporte no avisa', () => {
    expect(avisosDeMarcas(marcas, [])).toEqual([]);
  });
});
