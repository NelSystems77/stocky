import { describe, expect, it } from 'vitest';
import {
  AJUSTES_NOTIFICACIONES_INICIALES as TODO,
  DIAS_VIGENCIA_AVISO,
  expiraEnAviso,
  franjaDe,
  planificarAvisos,
} from './notificaciones';
import { programadosSugeridos } from './pedidosEnvios';
import type { Tarea } from './tareas';

const t = (id: string, p: Partial<Tarea> = {}): Tarea => ({
  id,
  titulo: id,
  recurrencia: { tipo: 'diaria' },
  hora: null,
  prioridad: 'media',
  notas: '',
  activa: true,
  desde: '2026-11-09',
  ...p,
});

const base = { cumplimientos: [], hoy: '2026-11-12', ajustes: TODO }; // jueves

describe('franjaDe', () => {
  it('redondea hacia abajo a 5 minutos', () => {
    expect(franjaDe('07:03')).toBe('07:00');
    expect(franjaDe('11:59')).toBe('11:55');
    expect(franjaDe('12:00')).toBe('12:00');
  });
});

describe('planificarAvisos', () => {
  it('resumen de las 7:00 con tareas de hoy y pendientes anteriores', () => {
    const [a] = planificarAvisos({ ...base, franja: '07:00', tareas: [t('a'), t('b')] });
    expect(a?.cuerpo).toBe('2 tareas para hoy y 6 pendientes de días anteriores.'); // 9,10,11 × 2 tareas
    expect(a?.clave).toBe('2026-11-12_resumen-manana');
  });
  it('sin nada que decir no avisa', () => {
    expect(planificarAvisos({ ...base, franja: '07:00', tareas: [] })).toEqual([]);
  });
  it('resumen de las 12:00 lista lo que falta y omite lo ya hecho', () => {
    const avisos = planificarAvisos({
      ...base,
      franja: '12:00',
      tareas: [t('Temperatura PM'), t('Preconteo')],
      cumplimientos: [{ tareaId: 'Preconteo', fechaOrigen: '2026-11-12', estado: 'hecha' }],
    });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({ titulo: 'Te falta por hacer hoy: 1', cuerpo: 'Temperatura PM.' });
  });
  it('recordatorio a la hora de la tarea, dentro de su franja de 5 min', () => {
    const tareas = [t('con-hora', { hora: '09:32' }), t('otra', { hora: '09:40' }), t('sin-hora')];
    const avisos = planificarAvisos({ ...base, franja: '09:30', tareas });
    expect(avisos.map((a) => a.cuerpo)).toEqual(['con-hora']);
    expect(avisos[0]?.titulo).toBe('Recordatorio · 09:32');
  });
  it('no recuerda una tarea que ya se hizo', () => {
    const avisos = planificarAvisos({
      ...base,
      franja: '09:30',
      tareas: [t('x', { hora: '09:30' })],
      cumplimientos: [{ tareaId: 'x', fechaOrigen: '2026-11-12', estado: 'hecha' }],
    });
    expect(avisos).toEqual([]);
  });
  it('respeta lo que la persona silenció', () => {
    const tareas = [t('x', { hora: '07:00' })];
    const silenciado = {
      resumenManana: false,
      resumenMediodia: false,
      recordatorios: false,
      pedidosEnvios: false,
      vencimientos: false,
      entregas: false,
      diferenciasLotes: false,
    };
    expect(planificarAvisos({ ...base, franja: '07:00', tareas, ajustes: silenciado })).toEqual([]);
  });
  it('ningún aviso fuera del calendario laboral', () => {
    const tareas = [t('x', { hora: '07:00' })];
    expect(planificarAvisos({ ...base, hoy: '2026-11-15', franja: '07:00', tareas })).toEqual([]); // domingo
    expect(planificarAvisos({ ...base, hoy: '2026-11-21', franja: '07:00', tareas })).toEqual([]); // sáb (no es el 2.º)
    expect(planificarAvisos({ ...base, franja: '07:00', tareas, feriados: ['2026-11-12'] })).toEqual([]);
    expect(planificarAvisos({ ...base, hoy: '2026-11-14', franja: '07:00', tareas })).not.toEqual([]); // 2.º sábado
  });
});

describe('expiraEnAviso', () => {
  const ahora = new Date('2026-11-12T13:00:00Z');

  it('caduca 14 días después por defecto', () => {
    expect(DIAS_VIGENCIA_AVISO).toBe(14);
    expect(expiraEnAviso(ahora).toISOString()).toBe('2026-11-26T13:00:00.000Z');
  });

  it('acepta otra vigencia y siempre queda en el futuro', () => {
    expect(expiraEnAviso(ahora, 1).toISOString()).toBe('2026-11-13T13:00:00.000Z');
    expect(expiraEnAviso(ahora).getTime()).toBeGreaterThan(ahora.getTime());
  });

  it('no modifica la fecha recibida', () => {
    const copia = ahora.getTime();
    expiraEnAviso(ahora);
    expect(ahora.getTime()).toBe(copia);
  });
});

describe('avisos de pedidos y envíos', () => {
  const programados = programadosSugeridos('2026-11-01');
  const hoyJueves = { ...base, hoy: '2026-11-19', franja: '07:00', tareas: [], programados }; // jueves
  it('el jueves avisa del envío a R del lunes (2 días hábiles antes)', () => {
    const avisos = planificarAvisos(hoyJueves);
    expect(avisos.map((a) => a.titulo)).toEqual(['Preparar envío · Rancho Redondo (R)']);
    expect(avisos[0]?.cuerpo).toBe('Sale el lunes 23.');
  });
  it('el miércoles avisa del pedido de sueros del jueves (1 día hábil antes)', () => {
    const avisos = planificarAvisos({ ...hoyJueves, hoy: '2026-11-18' });
    expect(avisos.map((a) => a.titulo)).toEqual(['Poner en trámite · Pedido de sueros']);
    expect(avisos[0]?.cuerpo).toBe('Toca el jueves 19.');
  });
  it('anticipación 0: avisa el mismo día', () => {
    const p = [{ ...programados[5]!, anticipacion: 0 }]; // sueros, jueves
    const avisos = planificarAvisos({ ...hoyJueves, programados: p });
    expect(avisos.map((a) => a.cuerpo)).toEqual(['Toca hoy.']);
  });
  it('claves distintas por pedido y fecha (no se repiten)', () => {
    const claves = planificarAvisos(hoyJueves).map((a) => a.clave);
    expect(new Set(claves).size).toBe(claves.length);
    expect(claves[0]).toMatch(/^2026-11-19_programado_/);
  });
  it('no avisa lo que ya se marcó', () => {
    const seguimientos = [{ programadoId: 'sug-envio-r', fecha: '2026-11-23', estado: 'enviado' as const }];
    expect(planificarAvisos({ ...hoyJueves, seguimientos })).toEqual([]);
  });
  it('solo a las 7:00', () => {
    expect(planificarAvisos({ ...hoyJueves, franja: '12:00' })).toEqual([]);
  });
  it('respeta que la persona lo silencie', () => {
    expect(planificarAvisos({ ...hoyJueves, ajustes: { ...TODO, pedidosEnvios: false } })).toEqual([]);
  });
  it('sin pedidos ni envíos (772) no hay avisos', () => {
    expect(planificarAvisos({ ...hoyJueves, programados: [] })).toEqual([]);
  });
  it('no avisa en feriado', () => {
    expect(planificarAvisos({ ...hoyJueves, feriados: ['2026-11-19'] })).toEqual([]);
  });
  it('si el envío se traslada por un feriado, avisa para la fecha trasladada', () => {
    // El lunes 23 es feriado: R sale el viernes 20 y se avisa 2 días hábiles antes (miércoles 18).
    const avisos = planificarAvisos({ ...hoyJueves, hoy: '2026-11-18', feriados: ['2026-11-23'] });
    expect(avisos.map((a) => a.cuerpo)).toContain('Sale el viernes 20.');
    // El jueves 19 ya no toca avisar de R (el lunes 23 es feriado); sí del envío a C, cuyo martes 24 cuenta un día hábil menos.
    const jueves = planificarAvisos({ ...hoyJueves, feriados: ['2026-11-23'] }).map((x) => x.titulo);
    expect(jueves).toEqual(['Preparar envío · Cascajal (C)']);
  });
});

describe('aviso de vencimientos (lotes por vencer)', () => {
  const base7 = { ...base, franja: '07:00', tareas: [] as Tarea[] };
  const resumen = (p: Partial<{ vencidos: number; alta: number; media: number; a1: number; sinConsumo: number }> = {}) => ({ vencidos: 0, alta: 0, media: 0, a1: 0, sinConsumo: 0, ...p });
  const titulos = (hoy: string, r: ReturnType<typeof resumen>, extra = {}) => planificarAvisos({ ...base7, hoy, vencimientos: r, ...extra }).map((a) => a.titulo);

  it('con lotes vencidos avisa cada día laborable', () => {
    expect(titulos('2026-11-17', resumen({ vencidos: 2, alta: 3 }))).toEqual(['Vencimientos · 2 lotes vencidos']); // martes
    expect(titulos('2026-11-19', resumen({ vencidos: 1 }))).toEqual(['Vencimientos · 1 lote vencido']); // jueves
    expect(planificarAvisos({ ...base7, hoy: '2026-11-17', vencimientos: resumen({ vencidos: 2, alta: 3 }) })[0]?.cuerpo).toBe('3 más de prioridad alta. Revisa y gestiona los lotes en Vencimientos.');
  });
  it('sin vencidos pero con prioridad alta avisa solo el primer día laborable de la semana', () => {
    expect(titulos('2026-11-16', resumen({ alta: 4 }))).toEqual(['Vencimientos · 4 lotes de prioridad alta']); // lunes
    expect(titulos('2026-11-17', resumen({ alta: 4 }))).toEqual([]); // martes
    expect(titulos('2026-11-20', resumen({ alta: 4 }))).toEqual([]); // viernes
  });
  it('si el lunes es feriado, avisa el martes', () => {
    expect(titulos('2026-11-16', resumen({ alta: 1 }), { feriados: ['2026-11-16'] })).toEqual([]);
    expect(titulos('2026-11-17', resumen({ alta: 1 }), { feriados: ['2026-11-16'] })).toEqual(['Vencimientos · 1 lote de prioridad alta']);
  });
  it('solo prioridad media o nada: no avisa', () => {
    expect(titulos('2026-11-16', resumen({ media: 20 }))).toEqual([]);
    expect(titulos('2026-11-16', resumen())).toEqual([]);
  });
  it('solo a las 7:00, si no se silenció y en día laborable', () => {
    const r = resumen({ vencidos: 1 });
    expect(planificarAvisos({ ...base7, franja: '12:00', hoy: '2026-11-17', vencimientos: r })).toEqual([]);
    expect(planificarAvisos({ ...base7, hoy: '2026-11-17', vencimientos: r, ajustes: { ...TODO, vencimientos: false } })).toEqual([]);
    expect(planificarAvisos({ ...base7, hoy: '2026-11-15', vencimientos: r })).toEqual([]); // domingo
  });
  it('sin resumen (cuenta sin lotes) no avisa', () => {
    expect(planificarAvisos({ ...base7, hoy: '2026-11-17' })).toEqual([]);
  });
  it('la clave es del día (no se repite en la misma franja)', () => {
    expect(planificarAvisos({ ...base7, hoy: '2026-11-17', vencimientos: resumen({ vencidos: 1 }) })[0]?.clave).toBe('2026-11-17_vencimientos');
  });
});


const entrega = (id: string, fecha: string, recibida: number | null = null) => ({ id, fecha, codigo: '110-16-0010', cantidad: 100, presentacion: 30, recibida, notas: '' });

describe('aviso de entregas sin recibir', () => {
  const avisar = (preconteos: ReturnType<typeof entrega>[], p: Partial<Parameters<typeof planificarAvisos>[0]> = {}) =>
    planificarAvisos({ ...base, franja: '07:00', tareas: [], preconteos, ...p });

  it('cuenta las de días anteriores y dice cuánto lleva la más antigua', () => {
    const [a] = avisar([entrega('1', '2026-11-09'), entrega('2', '2026-11-11'), entrega('3', '2026-11-12'), entrega('4', '2026-11-05', 100)]);
    expect(a).toEqual({
      clave: '2026-11-12_entregas',
      titulo: 'Preconteo · 2 entregas sin recibir',
      cuerpo: 'La más antigua lleva 3 días. Revisa Preconteo.',
    });
  });
  it('una sola, de ayer', () => {
    expect(avisar([entrega('1', '2026-11-11')])[0]).toMatchObject({ titulo: 'Preconteo · 1 entrega sin recibir', cuerpo: 'Lleva 1 día. Revisa Preconteo.' });
  });
  it('no avisa por las de hoy, por las ya recibidas, fuera de las 7:00 ni si se silenció', () => {
    expect(avisar([entrega('1', '2026-11-12')])).toEqual([]);
    expect(avisar([entrega('1', '2026-11-10', 90)])).toEqual([]);
    expect(avisar([entrega('1', '2026-11-10')], { franja: '12:00' })).toEqual([]);
    expect(avisar([entrega('1', '2026-11-10')], { ajustes: { ...TODO, entregas: false } })).toEqual([]);
  });
  it('no avisa en un día no laborable', () => {
    expect(avisar([entrega('1', '2026-11-10')], { hoy: '2026-11-15' })).toEqual([]);
  });
});

describe('aviso de diferencias entre lotes y existencias', () => {
  const avisar = (codigos: string[], avisados: string[], p: Partial<Parameters<typeof planificarAvisos>[0]> = {}) =>
    planificarAvisos({ ...base, franja: '07:00', tareas: [], diferenciasLotes: { codigos, avisados }, ...p });

  it('la primera vez todas son nuevas', () => {
    expect(avisar(['a', 'b'], [])[0]).toEqual({
      clave: '2026-11-12_diferencias-lotes',
      titulo: 'Lotes vs SIFA · 2 diferencias nuevas',
      cuerpo: 'a, b. En total no cuadran 2 productos: revisa Vencimientos.',
    });
  });
  it('solo nombra las nuevas, hasta tres, y da el total', () => {
    const [a] = avisar(['a', 'b', 'c', 'd', 'e'], ['a']);
    expect(a?.titulo).toBe('Lotes vs SIFA · 4 diferencias nuevas');
    expect(a?.cuerpo).toBe('b, c, d y 1 más. En total no cuadran 5 productos: revisa Vencimientos.');
  });
  it('en singular', () => {
    expect(avisar(['a'], [])[0]?.cuerpo).toBe('a. En total no cuadra 1 producto: revisa Vencimientos.');
  });
  it('sin ninguna nueva no repite, aunque sigan sin cuadrar o hayan bajado', () => {
    expect(avisar(['a', 'b'], ['a', 'b'])).toEqual([]);
    expect(avisar(['a'], ['a', 'b'])).toEqual([]);
    expect(avisar([], ['a'])).toEqual([]);
  });
  it('respeta la hora, el silencio y el calendario laboral', () => {
    expect(avisar(['a'], [], { franja: '12:00' })).toEqual([]);
    expect(avisar(['a'], [], { ajustes: { ...TODO, diferenciasLotes: false } })).toEqual([]);
    expect(avisar(['a'], [], { feriados: ['2026-11-12'] })).toEqual([]);
  });
});
