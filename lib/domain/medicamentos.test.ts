import { describe, expect, it } from 'vitest';
import {
  categoriaDe,
  categoriaPorDefecto,
  conPropios,
  contarFueraDelPedido,
  normalizarCategorias,
  normalizarPropios,
  soloAlmacenables,
  validarPropio,
} from './medicamentos';

const lista = [{ codigo: '110-16-0010' }, { codigo: '111-17-0014' }, { codigo: '110-09-0785' }];

describe('categorías', () => {
  it('los 1-11 / 111 son compra y el resto almacenable', () => {
    expect(categoriaPorDefecto('111-17-0014')).toBe('compras');
    expect(categoriaPorDefecto('1-11-17-0014')).toBe('compras');
    expect(categoriaPorDefecto('110-16-0010')).toBe('almacenable');
    expect(categoriaPorDefecto('450-02-0109')).toBe('almacenable');
  });

  it('lo que la persona asigna manda sobre el valor por defecto', () => {
    const c = normalizarCategorias({ '111-17-0014': 'almacenable', '110-09-0785': 'transito' });
    expect(categoriaDe('111-17-0014', c)).toBe('almacenable');
    expect(categoriaDe('110-09-0785', c)).toBe('transito');
    expect(categoriaDe('110-16-0010', c)).toBe('almacenable');
  });

  it('al pedido y a las cuotas solo entra lo almacenable', () => {
    const c = normalizarCategorias({ '110-09-0785': 'transito' });
    expect(soloAlmacenables(lista, c)).toEqual([{ codigo: '110-16-0010' }]);
    expect(contarFueraDelPedido(lista, c)).toEqual({ compras: 1, transito: 1 });
  });

  it('ignora lo que no entiende', () => {
    expect(normalizarCategorias(null).size).toBe(0);
    expect(normalizarCategorias({ basura: 'compras', '110-16-0010': 'otra' }).size).toBe(0);
  });
});

describe('medicamentos agregados a mano', () => {
  const entrada = { codigo: '1-10-16-0099', descripcion: '  Producto nuevo ', ud: 'cn' };

  it('normaliza el código, el nombre y la UD', () => {
    expect(validarPropio(entrada, [])).toEqual({ ok: true, valor: { codigo: '110-16-0099', descripcion: 'Producto nuevo', ud: 'CN' } });
  });

  it('exige código válido, nombre y UD', () => {
    expect(validarPropio({ ...entrada, codigo: '110160099' }, []).ok).toBe(false);
    expect(validarPropio({ ...entrada, descripcion: ' ' }, []).ok).toBe(false);
    expect(validarPropio({ ...entrada, ud: '' }, []).ok).toBe(false);
  });

  it('no duplica un código que ya se puede elegir', () => {
    expect(validarPropio(entrada, [{ codigo: '110-16-0099' }]).ok).toBe(false);
  });

  it('lee lo guardado y descarta lo incompleto', () => {
    expect(
      normalizarPropios({
        '111-17-0014': { descripcion: 'B', ud: 'FC' },
        '110-16-0010': { descripcion: 'A', ud: 'CN' },
        '110-16-0011': { descripcion: '', ud: 'CN' },
        basura: { descripcion: 'C', ud: 'CN' },
      }).map((p) => p.codigo),
    ).toEqual(['110-16-0010', '111-17-0014']);
  });

  it('cuando el reporte ya lo trae, manda el reporte', () => {
    const reporte = [{ codigo: '110-16-0010', descripcion: 'Del reporte', ud: 'CN' }];
    const propios = [
      { codigo: '110-16-0010', descripcion: 'A mano', ud: 'FC' },
      { codigo: '110-16-0099', descripcion: 'Nuevo', ud: 'FC' },
    ];
    expect(conPropios(reporte, propios).map((p) => p.descripcion)).toEqual(['Del reporte', 'Nuevo']);
  });
});
