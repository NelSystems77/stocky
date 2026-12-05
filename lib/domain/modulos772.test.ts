import { describe, expect, it } from 'vitest';
import { elegirClaveGemini, limpiarClaveGemini, probarClaveGemini, puedeUsarChango, usaClavePropia } from './chango';
import { modulosRegistrosVisibles, veRegistros } from './modulos772';

describe('Chango IA', () => {
  it('el 771 y el superadmin siempre; el 772 solo con el módulo', () => {
    expect([puedeUsarChango('771', false, []), puedeUsarChango(null, true, []), puedeUsarChango('772', false, []), puedeUsarChango('772', false, ['chango']), puedeUsarChango(null, false, ['chango'])]).toEqual([true, true, false, true, false]);
  });
  it('la clave del proyecto nunca atiende a la 772', () => {
    const proyecto = () => 'del-proyecto';
    expect(elegirClaveGemini(usaClavePropia('772', false), null, proyecto)).toBeNull();
    expect(elegirClaveGemini(usaClavePropia('772', false), 'suya', proyecto)).toBe('suya');
    expect(elegirClaveGemini(usaClavePropia('771', false), 'otra', proyecto)).toBe('del-proyecto');
    expect(elegirClaveGemini(usaClavePropia(null, true), null, proyecto)).toBe('del-proyecto');
  });
  it('limpia la clave pegada y rechaza lo que no lo parece', () => {
    expect(limpiarClaveGemini('  abcdefghij_KLMNOP-123456  ')).toBe('abcdefghij_KLMNOP-123456');
    expect([limpiarClaveGemini('corta'), limpiarClaveGemini('con espacios en medio de la clave')]).toEqual([null, null]);
  });
  it('comprueba la clave sin ponerla en la dirección', async () => {
    const con = (status: number) => probarClaveGemini(async (url, init) => {
      expect(url).not.toContain('secreta');
      expect(init.headers['x-goog-api-key']).toBe('secreta');
      return { status };
    }, 'secreta');
    expect(await Promise.all([con(200), con(429), con(400), con(403), con(500)])).toEqual(['ok', 'ok', 'invalida', 'invalida', 'sin-respuesta']);
  });
});

describe('módulos de Registros según la unidad', () => {
  it('el 771 y el superadmin ven todos', () => {
    expect(modulosRegistrosVisibles('771', false, [])).toEqual(['preconteo', 'traslados', 'vencidos', 'danados']);
    expect(modulosRegistrosVisibles(null, true, [])).toHaveLength(4);
    expect(modulosRegistrosVisibles('772', true, [])).toHaveLength(4);
  });
  it('el 772 sin módulos habilitados no ve nada y no ve el acceso a Registros', () => {
    expect(modulosRegistrosVisibles('772', false, [])).toEqual([]);
    expect(veRegistros('772', false, [])).toBe(false);
  });
  it('el 772 ve solo los de Registros que el 771 le habilitó', () => {
    expect(modulosRegistrosVisibles('772', false, ['traslados', 'danados'])).toEqual(['traslados', 'danados']);
    expect(veRegistros('772', false, ['danados'])).toBe(true);
  });
  it('un módulo habilitado que no es de Registros (pedidos, chango…) no abre Registros', () => {
    expect(veRegistros('772', false, ['pedidos', 'envios', 'chango', 'ubicaciones'])).toBe(false);
  });
  it('Vencidos nunca se muestra al 772, aunque aparezca en su lista', () => {
    expect(modulosRegistrosVisibles('772', false, ['vencidos', 'preconteo'])).toEqual(['preconteo']);
  });
  it('el 771 siempre ve Registros', () => {
    expect(veRegistros('771', false, [])).toBe(true);
  });
});
