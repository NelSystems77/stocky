import { describe, expect, it } from 'vitest';
import { detectarTipoArchivo, etiquetaArchivo, resolverTipoArchivo } from './tipoArchivo';

const EXISTENCIAS = ['Fecha: 12/11/2026', 'Rpt_ExistenciasDespacho.rpt', 'Reporte de existencias de Despacho 771'];
const CONSUMOS = ['CAJA COSTARRICENSE DE SEGURO SOCIAL Fecha: 01/11/2024', 'Reporte de Productos en Despacho RptSIFA032.rpt'];
const BODEGA = ['Fecha 30-nov-2026', 'Rpt_Bod0001.rp', 'Reporte de consumos de bodega'];
const LOTES = ['Fecha: 20/11/2026', 'Rpt_VenceBodega.rpt', 'Reporte por lotes próximos a vencer'];

const POR_LOTE = ['Fecha 11/30/2026', 'Rpt_SIFA066.rpt', 'Existencias por Lotes de vencimiento'];

describe('detectarTipoArchivo', () => {
  it('reconoce los cinco reportes por su encabezado', () => {
    expect(detectarTipoArchivo(POR_LOTE)).toBe('existenciasPorLote');
    expect(detectarTipoArchivo(BODEGA)).toBe('consumosBodega');
    expect(detectarTipoArchivo(EXISTENCIAS)).toBe('existenciasDespacho');
    expect(detectarTipoArchivo(CONSUMOS)).toBe('productosEnDespacho');
    expect(detectarTipoArchivo(LOTES)).toBe('lotesVencimientos');
  });
  it('un PDF cualquiera no se reconoce', () => {
    expect(detectarTipoArchivo(['Factura 123', 'Total 50.000'])).toBeNull();
  });
});

describe('resolverTipoArchivo', () => {
  it('en automático manda lo detectado', () => {
    expect(resolverTipoArchivo('auto', 'lotesVencimientos')).toEqual({ ok: true, tipo: 'lotesVencimientos' });
    expect(resolverTipoArchivo('auto', 'productosEnDespacho')).toEqual({ ok: true, tipo: 'productosEnDespacho' });
  });
  it('si la persona eligió el tipo correcto, pasa', () => {
    expect(resolverTipoArchivo('existenciasDespacho', 'existenciasDespacho')).toEqual({ ok: true, tipo: 'existenciasDespacho' });
  });
  it('si eligió un tipo y el PDF es de otro, no pasa y el mensaje dice cuál es cuál', () => {
    const r = resolverTipoArchivo('lotesVencimientos', 'existenciasDespacho', '771');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toContain('Vencimientos por lote');
      expect(r.error).toContain('Existencias 771');
      expect(r.error).toContain('No se guardó nada');
    }
  });
  it('un PDF no reconocido no pasa, ni en automático ni con un tipo elegido', () => {
    expect(resolverTipoArchivo('auto', null).ok).toBe(false);
    expect(resolverTipoArchivo('productosEnDespacho', null).ok).toBe(false);
  });
});

describe('etiquetaArchivo', () => {
  it('las existencias se nombran por la unidad, sin la palabra «despacho»', () => {
    expect(etiquetaArchivo('existenciasDespacho', '771')).toBe('Existencias 771');
    expect(etiquetaArchivo('existenciasDespacho', '772')).toBe('Existencias 772');
    expect(etiquetaArchivo('existenciasDespacho', null)).toBe('Existencias');
  });
  it('los demás reportes conservan su nombre', () => {
    expect(etiquetaArchivo('consumosBodega', '771')).toBe('Consumos de bodega');
    expect(etiquetaArchivo('productosEnDespacho', '771')).toBe('Productos en despacho');
  });
});
