import { describe, expect, it } from 'vitest';
import {
  candidatosProducto,
  candidatosTarea,
  danadoDeAccion,
  describirAccion,
  herramientasChango,
  interpretarLlamada,
  normalizarHora,
  preconteoDeAccion,
  recurrenciaDe,
  tareaDeAccion,
  textoRepeticion,
  type AccionChango,
} from './accionesChango';

const HOY = '2026-12-01'; // martes
const TODO = { tareas: true, danados: true, preconteo: true };

const PARACETAMOL = { codigo: '110-16-0010', descripcion: 'PARACETAMOL 500 MG TABLETAS', ud: 'CN' };
const PARA_JARABE = { codigo: '110-16-0020', descripcion: 'PARACETAMOL JARABE 120 ML', ud: 'FC' };
const AMOXI = { codigo: '110-05-0003', descripcion: 'AMOXICILINA 500 MG CAPSULAS', ud: 'CN' };
const PRODUCTOS = [AMOXI, PARACETAMOL, PARA_JARABE];

const accion = (nombre: string, args: object, permisos = TODO): AccionChango => {
  const r = interpretarLlamada(nombre, args, HOY, permisos);
  if (!r.ok) throw new Error(r.error);
  return r.accion;
};
const error = (nombre: string, args: object, permisos = TODO) => {
  const r = interpretarLlamada(nombre, args, HOY, permisos);
  return r.ok ? null : r.error;
};

describe('herramientas según los módulos', () => {
  const nombres = (p: typeof TODO) => herramientasChango(p)?.[0]?.functionDeclarations.map((d) => d.name);
  it('ofrece solo lo habilitado', () => {
    expect(nombres(TODO)).toEqual(['crear_tarea', 'marcar_tarea_hecha', 'registrar_danado', 'registrar_preconteo']);
    expect(nombres({ tareas: true, danados: false, preconteo: false })).toEqual(['crear_tarea', 'marcar_tarea_hecha']);
  });
  it('sin ningún módulo no hay herramientas', () => {
    expect(herramientasChango({ tareas: false, danados: false, preconteo: false })).toBeUndefined();
  });
  it('no ejecuta lo que la cuenta no tiene aunque el modelo lo pida', () => {
    expect(error('registrar_danado', { producto: 'x', cantidad: 1, motivo: 'quebrado' }, { ...TODO, danados: false })).toContain('no lo puedo hacer');
    expect(error('borrar_todo', {})).toContain('no lo puedo hacer');
  });
});

describe('crear tarea', () => {
  it('con hora y repetición', () => {
    expect(accion('crear_tarea', { titulo: ' Revisar  refrigeradora ', fecha: '2026-12-02', hora: '9:00', repetir: 'semanal' })).toEqual({
      tipo: 'crearTarea',
      titulo: 'Revisar refrigeradora',
      fecha: '2026-12-02',
      hora: '09:00',
      repetir: 'semanal',
      notas: '',
    });
  });
  it('sin fecha es hoy, sin hora ni repetición', () => {
    expect(accion('crear_tarea', { titulo: 'X' })).toMatchObject({ fecha: HOY, hora: null, repetir: 'no' });
  });
  it('pregunta lo que falta o está mal', () => {
    expect(error('crear_tarea', {})).toContain('Qué tarea');
    expect(error('crear_tarea', { titulo: 'X', fecha: '2026-11-30' })).toContain('ya pasó');
    expect(error('crear_tarea', { titulo: 'X', fecha: '2026-02-30' })).toContain('fecha');
    expect(error('crear_tarea', { titulo: 'X', hora: '25:00' })).toContain('hora');
  });
  it('arma la tarea con su recurrencia', () => {
    expect(recurrenciaDe('2026-12-02', 'semanal')).toEqual({ tipo: 'diasSemana', dias: [3] });
    expect(recurrenciaDe('2026-12-02', 'mensual')).toEqual({ tipo: 'mensual', diaMes: 2 });
    expect(recurrenciaDe('2026-12-02', 'diaria')).toEqual({ tipo: 'diaria' });
    expect(textoRepeticion('2026-12-02', 'semanal')).toBe('Cada miércoles');
    const a = accion('crear_tarea', { titulo: 'X', fecha: '2026-12-02' }) as Extract<AccionChango, { tipo: 'crearTarea' }>;
    expect(tareaDeAccion(a, 'id1')).toMatchObject({ id: 'id1', recurrencia: { tipo: 'unica', fecha: '2026-12-02' }, desde: '2026-12-02', activa: true, prioridad: 'media' });
  });
  it('normaliza la hora', () => {
    expect(normalizarHora('7:05')).toBe('07:05');
    expect(normalizarHora('7')).toBeNull();
    expect(normalizarHora('12:60')).toBeNull();
  });
});

describe('dañado y preconteo', () => {
  const danado = (extra: object = {}) =>
    accion('registrar_danado', { producto: PARACETAMOL.codigo, cantidad: 2, motivo: 'quebrado', ...extra }) as Extract<AccionChango, { tipo: 'danado' }>;

  it('un dañado se entiende en unidades sueltas salvo que se diga la UD', () => {
    expect(danadoDeAccion(danado({ cantidad: 20 }), PARACETAMOL)).toMatchObject({ ok: true, valor: { cantidad: 20, codigo: PARACETAMOL.codigo, fecha: HOY } });
    expect(danadoDeAccion(danado({ unidad: 'ud' }), PARACETAMOL)).toMatchObject({ ok: true, valor: { cantidad: 200 } });
  });
  it('el preconteo se entiende en la UD salvo que se digan unidades', () => {
    const p = (extra: object = {}) =>
      accion('registrar_preconteo', { producto: 'paracetamol', cantidad: 5, presentacion: 30, ...extra }) as Extract<AccionChango, { tipo: 'preconteo' }>;
    expect(preconteoDeAccion(p(), PARACETAMOL)).toMatchObject({ ok: true, valor: { cantidad: 500, presentacion: 30 } });
    expect(preconteoDeAccion(p({ unidad: 'sueltas', cantidad: 500 }), PARACETAMOL)).toMatchObject({ ok: true, valor: { cantidad: 500 } });
  });
  it('pregunta lo que falta', () => {
    expect(error('registrar_danado', { cantidad: 1, motivo: 'quebrado' })).toContain('producto');
    expect(error('registrar_danado', { producto: 'x', cantidad: -1, motivo: 'quebrado' })).toContain('cantidad');
    expect(error('registrar_danado', { producto: 'x', cantidad: 1 })).toContain('quebró');
    expect(error('registrar_danado', { producto: 'x', cantidad: 1, motivo: 'quebrado', fecha: '2026-12-02' })).toContain('futuro');
    expect(error('registrar_preconteo', { producto: 'x', cantidad: 1 })).toContain('De a cuántas');
    expect(error('registrar_preconteo', { producto: 'x', cantidad: 1, presentacion: 2.5 })).toContain('De a cuántas');
  });
  it('la descripción deja claro que no se ha guardado', () => {
    expect(describirAccion(danado())).toContain('todavía no se ha guardado');
  });
});

describe('a qué se refería la persona', () => {
  it('un código exacto es solo ese producto; uno que no está, ninguno', () => {
    expect(candidatosProducto('110-16-0010', PRODUCTOS)).toEqual([PARACETAMOL]);
    expect(candidatosProducto('110-99-9999', PRODUCTOS)).toEqual([]);
  });
  it('por nombre, el más parecido primero; las tildes no importan', () => {
    expect(candidatosProducto('paracetamol tabletas', PRODUCTOS)[0]).toEqual(PARACETAMOL);
    expect(candidatosProducto('Amoxicilína', PRODUCTOS)).toEqual([AMOXI]);
    expect(candidatosProducto('paracetamol', PRODUCTOS)).toHaveLength(2);
    expect(candidatosProducto('ibuprofeno', PRODUCTOS)).toEqual([]);
  });
  const tareas = [{ titulo: 'Temperatura AM' }, { titulo: 'Temperatura PM' }, { titulo: 'Preconteo' }];
  it('tarea por título exacto, parecido o, si no hay, todas para elegir', () => {
    expect(candidatosTarea('temperatura pm', tareas)).toEqual([tareas[1]]);
    expect(candidatosTarea('la temperatura', tareas)).toHaveLength(2);
    expect(candidatosTarea('barrer', tareas)).toEqual(tareas);
  });
});
