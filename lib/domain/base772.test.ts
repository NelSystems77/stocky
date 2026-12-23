import { describe, expect, it } from 'vitest';
import { baseDe, enLaBase, fueraDeBase, normalizarBases772, TIPOS_772, type Bases772 } from './pedido772';

const sin: Bases772 = new Map();

describe('bases de los pedidos de la 772', () => {
  it('cada base trae las líneas de su solicitud y ninguna se repite', () => {
    const porTipo = TIPOS_772.map((t) => enLaBase(t, sin).map((p) => p.codigo));
    expect(porTipo.map((l) => l.length)).toEqual([153, 86, 70]);
    expect(new Set(porTipo.flat()).size).toBe(309);
  });
  it('los inyectables van con las cremas y los suministros con los líquidos', () => {
    expect(baseDe('110-39-4145', sin)).toBe('cremas');
    expect(baseDe('110-46-2500', sin)).toBe('cremas');
    expect(baseDe('110-45-4169', sin)).toBe('liquidos');
    expect(baseDe('460-04-0001', sin)).toBe('liquidos');
    expect(baseDe('110-16-0010', sin)).toBe('comprimidos');
  });
  it('la persona mueve, saca o agrega líneas a cada base', () => {
    const cambios: Bases772 = new Map([
      ['110-16-0010', 'fuera'],
      ['110-39-4145', 'liquidos'],
      ['110-99-9999', 'comprimidos'],
    ]);
    expect(baseDe('110-16-0010', cambios)).toBeNull();
    expect(baseDe('110-39-4145', cambios)).toBe('liquidos');
    expect(enLaBase('comprimidos', cambios).map((p) => p.codigo)).not.toContain('110-16-0010');
    expect(baseDe('110-99-9999', cambios)).toBe('comprimidos');
  });
  it('lo que no está en ninguna base se avisa en el tipo que más se le parece', () => {
    const p = (codigo: string, ud: string, descripcion: string) => ({ codigo, ud, descripcion });
    expect(fueraDeBase(p('110-99-0001', 'CN', 'ALGO TABLETAS'), sin)).toBe('comprimidos');
    expect(fueraDeBase(p('110-99-0002', 'AM', 'ALGO INYECTABLE'), sin)).toBe('cremas');
    expect(fueraDeBase(p('110-99-0003', 'FC', 'ALGO JARABE'), sin)).toBe('liquidos');
    expect(fueraDeBase(p('110-16-0010', 'CN', 'PARACETAMOL'), sin)).toBeNull();
    // Si la persona la sacó a propósito, no se vuelve a ofrecer.
    expect(fueraDeBase(p('110-16-0010', 'CN', 'PARACETAMOL'), new Map([['110-16-0010', 'fuera']]))).toBeNull();
  });
  it('ignora lo guardado con los grupos anteriores que ya no existen', () => {
    expect([...normalizarBases772({ a: 'solidos', b: 'otros', c: 'liquidos', d: 'fuera', e: 3 })]).toEqual([
      ['c', 'liquidos'],
      ['d', 'fuera'],
    ]);
  });
});
