import { describe, expect, it } from 'vitest';
import {
  acortarListas,
  armarContexto,
  clasificarRespuesta,
  construirPeticionGemini,
  consultarGemini,
  detalleError,
  extraerLlamada,
  extraerTexto,
  limitarHistorial,
  limpiarPregunta,
  MAX_CONTEXTO,
  MAX_PREGUNTA,
  MODELOS_CHANGO,
  promptSistema,
  seleccionarProductos,
  type DatosChango,
  type LoteChango,
  type ProductoChango,
  type VencimientosChango,
} from './chango';

const prod = (codigo: string, descripcion: string, extra: Partial<ProductoChango> = {}): ProductoChango => ({
  codigo,
  descripcion,
  ud: 'CN',
  cuota: 30000,
  cuotaMinima: 10000,
  existencia: 20000,
  fechaReporte: '2026-11-12',
  ...extra,
});

const base = (extra: Partial<DatosChango> = {}): DatosChango => ({
  hoy: '2026-11-16',
  unidad: '771',
  productos: [],
  agotados: [],
  tareasHoy: [],
  tareasAtrasadas: [],
  traslados: [],
  preconteos: [],
  danados: [],
  vencidos: [],
  ...extra,
});

describe('seleccionarProductos', () => {
  const productos = [
    prod('110-16-0010', 'AMOXICILINA 500 MG CAPSULAS'),
    prod('110-16-0020', 'PARACETAMOL JARABE 120 MG'),
    prod('110-16-0030', 'AMOXICILINA SUSPENSION 250 MG'),
  ];
  it('encuentra por palabra de la descripción, sin tildes ni mayúsculas', () => {
    expect(seleccionarProductos('¿Dónde está la amoxicilina?', productos).map((p) => p.codigo)).toEqual(['110-16-0010', '110-16-0030']);
  });
  it('encuentra por código, con o sin guiones, y lo pone primero', () => {
    expect(seleccionarProductos('cuánto hay del 110-16-0020 y 1101600', productos).map((p) => p.codigo)).toEqual(['110-16-0020']);
    expect(seleccionarProductos('1101600020', productos)).toEqual([]);
  });
  it('encuentra por el código largo X-XX-XX-XXXX, igual que por el corto', () => {
    expect(seleccionarProductos('¿cuánto hay del 1-10-16-0020?', productos).map((p) => p.codigo)).toEqual(['110-16-0020']);
    expect(seleccionarProductos('1-10-16-0010 y 110-16-0030', productos).map((p) => p.codigo)).toEqual(['110-16-0010', '110-16-0030']);
  });
  it('ignora palabras comunes y respeta el máximo', () => {
    expect(seleccionarProductos('¿Qué productos tengo agotados?', productos)).toEqual([]);
    const muchos = Array.from({ length: 20 }, (_, i) => prod(`110-16-${String(i).padStart(4, '0')}`, 'AMOXICILINA'));
    expect(seleccionarProductos('amoxicilina', muchos, 5)).toHaveLength(5);
  });
});

describe('armarContexto', () => {
  it('sin reporte lo dice y no inventa listas', () => {
    const t = armarContexto(base());
    expect(t).toContain('Todavía no hay reporte de existencias');
    expect(t).toContain('Datos que Stocky todavía NO tiene');
    expect(t).not.toContain('## Bajos');
  });
  it('incluye fecha del reporte, resumen y las listas con cantidades en UD', () => {
    const t = armarContexto(
      base({
        productos: [
          prod('110-16-0010', 'AMOXICILINA 500 MG', { existencia: 4000 }), // bajo: 40 CN < 100 CN
          prod('110-16-0020', 'INSULINA', { ud: 'TR', cuota: 40, cuotaMinima: 10, existencia: 0 }), // agotado
          prod('110-16-0030', 'GASA', { riesgo: { nivel: 'critico', cobertura: 3.7, diasAlIngreso: 9 } }),
        ],
      }),
    );
    expect(t).toContain('Último reporte de existencias de SIFA: 2026-11-12');
    expect(t).toContain('agotados 1 · bajos 1 · críticos 1');
    expect(t).toContain('existencia 40 CN');
    expect(t).toContain('alcanza 3 d. hábiles · ingreso en 9');
    expect(t).toContain('Agotados detectados');
  });
  it('agrega los productos que menciona la pregunta', () => {
    const t = armarContexto(base({ productos: [prod('110-16-0010', 'AMOXICILINA 500 MG')] }), '¿cuánta amoxicilina tengo?');
    expect(t).toContain('Productos que menciona la pregunta');
  });
  it('incluye traslados pendientes, preconteo sin recibir, dañados y vencidos del mes', () => {
    const t = armarContexto(
      base({
        productos: [prod('110-16-0010', 'AMOXICILINA 500 MG')],
        traslados: [
          { id: '1', fecha: '2026-11-10', ordenSAP: '5000012345', tipo: 'envio', unidad: 'Hospital', items: [{ codigo: '110-16-0010', cantidad: 100 }], estado: 'pendiente', fechaCierre: null, enSAP: false, enSIFA: false, notas: '' },
        ],
        preconteos: [{ id: '1', fecha: '2026-11-09', codigo: '110-16-0010', cantidad: 500, presentacion: 30, recibida: null, notas: '' }],
        danados: [{ id: '1', fecha: '2026-11-08', codigo: '110-16-0010', lote: 'L1', cantidad: 50, motivo: 'quebrado', notas: '', fotoRuta: null }],
        vencidos: [{ id: '1', fecha: '2026-11-02', codigo: '110-16-0010', lote: 'L9', fechaVencimiento: '2026-10-31', cantidad: 100, origen: 'manual', notas: '' }],
      }),
    );
    expect(t).toContain('Orden 5000012345');
    expect(t).toContain('Pendiente hace 6 días');
    expect(t).toContain('entregado 2026-11-09 · 5 CN');
    expect(t).toContain('Dañados de 2026-11 (1 registros');
    expect(t).toContain('Vencidos de 2026-11 (1 lotes)');
  });
  it('limita las listas y avisa cuántos faltan', () => {
    const muchos = Array.from({ length: 40 }, (_, i) => prod(`110-16-${String(i).padStart(4, '0')}`, `PRODUCTO ${i}`, { existencia: 1 }));
    const t = armarContexto(base({ productos: muchos }));
    expect(t).toContain('(+15 más no listados)');
  });
  it('nunca pasa del tope de caracteres', () => {
    const muchos = Array.from({ length: 500 }, (_, i) => prod(`110-16-${String(i).padStart(4, '0')}`, 'X'.repeat(200), { existencia: 1 }));
    const t = armarContexto(base({ productos: muchos, tareasHoy: Array.from({ length: 100 }, (_, i) => ({ titulo: 'T'.repeat(300) + i, hora: null, fecha: '2026-11-16' })) }));
    expect(t.length).toBeLessThanOrEqual(MAX_CONTEXTO + 40);
  });
});

describe('armarContexto: Pedido al ALDI', () => {
  const ventana = { ingreso: '2026-12-12', desde: '2026-11-27', limite: '2026-12-03', abierta: true };
  const linea = { codigo: '110-16-0010', descripcion: 'PARACETAMOL 500 MG', ud: 'CN', cuota: 10000, existencia: 400, consumo: 3000, objetivo: 4500, criterio: 'consumo' as const, calculada: 41, cantidad: 41, enCamino: 100, antesDelIngreso: { cobertura: 2, diasAlIngreso: 7 } };
  const productos = [prod('110-16-0010', 'PARACETAMOL 500 MG')];

  it('dice cuándo toca y que no hay pedido guardado', () => {
    const t = armarContexto(base({ pedidoAldi: { ventana, ultimo: null } }));
    expect(t).toContain('del 2026-11-27 al 2026-12-03 (la ventana está abierta)');
    expect(t).toContain('No hay ningún pedido al ALDI guardado');
  });
  it('resume el último pedido, lo urgente y la línea del producto preguntado con su porqué', () => {
    const t = armarContexto(base({ productos, pedidoAldi: { ventana, ultimo: { fecha: '2026-12-03', fechaReporteSifa: '2026-12-03', factor: 1.5, dias: 30, lineas: [linea] } } }), '¿cuánto pedí de paracetamol?');
    expect(t).toContain('Último pedido guardado: 2026-12-03 · 1 productos');
    expect(t).toContain('Stocky no sabe si ya se tramitó');
    expect(t).toContain('## Líneas del pedido de los productos que menciona la pregunta');
    expect(t).toContain('pedido 41 CN · existencia 4 CN · consumo del período 30 CN · en camino 1 CN · según consumo × factor');
    expect(t).toContain('lo que no llegaba al ingreso');
  });
  it('la cuenta que no hace pedidos no tiene la sección', () => {
    expect(armarContexto(base({ unidad: '772' }))).not.toContain('## Pedido al ALDI');
  });
});

describe('armarContexto: agenda de pedidos y envíos', () => {
  // Hoy: lunes 16 de noviembre de 2026.
  const base_ = { activo: true as boolean, desde: '2026-11-01', notas: '', anticipacion: 2 };
  const envio = { ...base_, id: 'c', clase: 'envio' as const, nombre: 'Envío a C', recurrencias: [{ tipo: 'diasSemana' as const, dias: [2 as const] }] };
  const pedido = { ...base_, id: 'l', clase: 'pedido' as const, nombre: 'Pedido de lunes', recurrencias: [{ tipo: 'diasSemana' as const, dias: [1 as const] }] };
  const agenda = (programados: (typeof envio | typeof pedido)[], seguimientos: { programadoId: string; fecha: string; estado: 'en_tramite' | 'enviado' }[] = []) =>
    armarContexto(base({ agenda: { programados, seguimientos, feriados: [] } }));

  it('separa lo atrasado, lo de hoy y lo que viene, con día y estado', () => {
    const t = agenda([envio, pedido], [{ programadoId: 'l', fecha: '2026-11-16', estado: 'en_tramite' }]);
    expect(t).toContain('## Atrasados sin cerrar');
    expect(t).toContain('- Envío · Envío a C · martes 2026-11-10 · Pendiente');
    expect(t).toContain('## Para hoy\n- Pedido · Pedido de lunes · lunes 2026-11-16 · En trámite');
    expect(t).toContain('- Envío · Envío a C · martes 2026-11-17 · Pendiente · ya toca prepararlo');
    expect(t).toContain('- Envío · Envío a C · los martes · próxima vez martes 2026-11-17');
  });
  it('lo enviado no aparece como pendiente y la próxima vez salta a la siguiente', () => {
    const t = agenda([pedido], [{ programadoId: 'l', fecha: '2026-11-16', estado: 'enviado' }]);
    expect(t).toContain('## Cerrados hoy');
    expect(t).toContain('próxima vez lunes 2026-11-23');
  });
  it('un programado pausado se dice', () => {
    expect(agenda([{ ...envio, activo: false }])).toContain('Envío a C · los martes · pausado');
  });
  it('sin programados lo dice; con agenda ya no figura como dato faltante', () => {
    const t = agenda([]);
    expect(t).toContain('No hay pedidos ni envíos programados');
    expect(t).not.toContain('y agenda de pedidos');
    expect(t).toContain('Ubicaciones de productos.');
  });
  it('sin los módulos no hay sección y se dice que la cuenta no la tiene', () => {
    const t = armarContexto(base());
    expect(t).not.toContain('## Pedidos y envíos');
    expect(t).toContain('esta cuenta no los tiene');
  });
});

describe('contexto que no cabe: se acortan las listas, no se pierden secciones', () => {
  it('suma lo quitado a lo que ya no se listaba', () => {
    const t = '## A\n- 1\n- 2\n- 3\n- 4\n(+10 más no listados)\n\n## B\n- 1\n';
    expect(acortarListas(t, 2)).toBe('## A\n- 1\n- 2\n(+12 más no listados)\n\n## B\n- 1\n');
  });
  it('no acorta lo que preguntó la persona ni las próximas fechas', () => {
    const t = '## Productos que menciona la pregunta\n- 1\n- 2\n\n## Próxima fecha de cada pedido y envío\n- 1\n- 2\n';
    expect(acortarListas(t, 1)).toBe(t);
  });
  it('con muchos datos conserva los vencimientos y el aviso final', () => {
    const muchos = Array.from({ length: 300 }, (_, i) =>
      prod(`110-16-${String(i).padStart(4, '0')}`, `PRODUCTO CON UNA DESCRIPCION BASTANTE LARGA ${i} `.repeat(2), { existencia: i % 2 ? 0 : 1, riesgo: { nivel: i % 3 ? 'critico' : 'riesgo', cobertura: 1, diasAlIngreso: 9 } }),
    );
    const lotes = Array.from({ length: 60 }, (_, i) => ({ codigo: '110-16-0000', descripcion: 'LOTE DE PRUEBA CON NOMBRE LARGO '.repeat(2), ud: 'CN', lote: `L${i}`, vence: '2026-12-31', cantidad: 100, proyectado: false, dias: 20, nivel: 'alta' as const }));
    const t = armarContexto(
      base({ productos: muchos, vencimientos: { resumen: { vencidos: 0, alta: 60, media: 0, a1: 0, sinConsumo: 0 }, umbrales: { alta: 30, media: 90 }, ultimaCarga: '2026-11-30', lotes, ingresosSinSumar: [] } }),
    );
    expect(t.length).toBeLessThanOrEqual(MAX_CONTEXTO);
    expect(t).toContain('## Lotes de prioridad alta');
    expect(t).toContain('## Datos que Stocky todavía NO tiene');
    expect(t).not.toContain('contexto recortado');
  });
});

describe('promptSistema', () => {
  it('fija las reglas de CLAUDE.md §9', () => {
    const p = promptSistema();
    expect(p).toContain('no tengo ese dato');
    expect(p).toContain('Cita la fecha');
    expect(p).toContain('Sugiere, no decidas');
    expect(p).toContain('pacientes');
    expect(p).toContain('Costa Rica');
  });
});

describe('historial y petición', () => {
  it('limita turnos y largo, y descarta basura', () => {
    const h = Array.from({ length: 10 }, (_, i) => ({ rol: i % 2 ? ('chango' as const) : ('usuario' as const), texto: `t${i}`.padEnd(2000, 'x') }));
    const r = limitarHistorial([...h, { rol: 'usuario', texto: '   ' }, { rol: 'otro' as never, texto: 'x' }]);
    expect(r).toHaveLength(6);
    expect(r[0]?.texto.length).toBe(800);
    expect(r.at(-1)?.texto.startsWith('t9')).toBe(true);
    expect(limitarHistorial(undefined)).toEqual([]);
  });
  it('limpia y recorta la pregunta', () => {
    expect(limpiarPregunta('  hola   \n  mundo ')).toBe('hola mundo');
    expect(limpiarPregunta('a'.repeat(900))).toHaveLength(MAX_PREGUNTA);
  });
  it('arma la petición con el contexto en la instrucción de sistema y los roles de Gemini', () => {
    const r = construirPeticionGemini('CONTEXTO', [{ rol: 'usuario', texto: 'hola' }, { rol: 'chango', texto: 'buenas' }], '¿y ahora?');
    expect(r.systemInstruction.parts[0]?.text).toContain('CONTEXTO');
    expect(r.contents.map((c) => c.role)).toEqual(['user', 'model', 'user']);
    expect(r.contents.at(-1)?.parts[0]?.text).toBe('¿y ahora?');
  });
});

describe('respuesta de Gemini', () => {
  it('clasifica por estado HTTP y por estado de la API', () => {
    expect(clasificarRespuesta(200, {})).toBe('ok');
    expect(clasificarRespuesta(429, {})).toBe('cuota');
    expect(clasificarRespuesta(400, { error: { status: 'RESOURCE_EXHAUSTED' } })).toBe('cuota');
    expect(clasificarRespuesta(503, {})).toBe('reintentar');
    expect(clasificarRespuesta(404, {})).toBe('reintentar');
    expect(clasificarRespuesta(400, { error: { status: 'INVALID_ARGUMENT' } })).toBe('error');
    expect(clasificarRespuesta(403, null)).toBe('error');
  });
  it('extrae el texto y devuelve null si está vacío o bloqueado', () => {
    expect(extraerTexto({ candidates: [{ content: { parts: [{ text: 'Hola ' }, { text: 'mundo' }] } }] })).toBe('Hola mundo');
    expect(extraerTexto({ candidates: [{ finishReason: 'SAFETY' }] })).toBeNull();
    expect(extraerTexto({})).toBeNull();
    expect(extraerTexto(null)).toBeNull();
  });
});

describe('consultarGemini', () => {
  const peticion = construirPeticionGemini('C', [], 'hola');
  const ok = (texto: string) => ({ status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: texto }] } }] }) });
  const falla = (status: number, cuerpo: unknown = {}) => ({ status, json: async () => cuerpo });

  it('usa el primer modelo si responde y manda la clave en un encabezado, no en la URL', async () => {
    const llamadas: { url: string; clave: string | undefined }[] = [];
    const r = await consultarGemini(async (url, init) => {
      llamadas.push({ url, clave: init.headers['x-goog-api-key'] });
      return ok('Hola');
    }, 'SECRETA', peticion);
    expect(r).toEqual({ estado: 'ok', texto: 'Hola', modelo: MODELOS_CHANGO[0] });
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]?.clave).toBe('SECRETA');
    expect(llamadas[0]?.url).not.toContain('SECRETA');
  });
  it('si el primero se queda sin cuota pasa al segundo', async () => {
    let n = 0;
    const r = await consultarGemini(async () => (n++ === 0 ? falla(429) : ok('desde lite')), 'k', peticion);
    expect(r).toEqual({ estado: 'ok', texto: 'desde lite', modelo: MODELOS_CHANGO[1] });
  });
  it('si ambos se quedan sin cuota: sin-cuota', async () => {
    expect(await consultarGemini(async () => falla(429), 'k', peticion)).toEqual({ estado: 'sin-cuota' });
  });
  it('una falla temporal también pasa al siguiente, y de red igual', async () => {
    let n = 0;
    const r = await consultarGemini(async () => {
      if (n++ === 0) throw new Error('red');
      return ok('ok');
    }, 'k', peticion);
    expect(r.estado).toBe('ok');
    expect(await consultarGemini(async () => falla(503), 'k', peticion)).toEqual({ estado: 'error' });
  });
  it('un error de petición o de clave no se reintenta', async () => {
    let n = 0;
    const r = await consultarGemini(async () => {
      n++;
      return falla(403, { error: { status: 'PERMISSION_DENIED' } });
    }, 'k', peticion);
    expect(r).toEqual({ estado: 'error' });
    expect(n).toBe(1);
  });
  it('registra qué pasó con cada modelo, con el motivo que da Google y sin la clave', async () => {
    const intentos: unknown[] = [];
    let n = 0;
    await consultarGemini(
      async () => (n++ === 0 ? falla(429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded for metric' } }) : ok('bien')),
      'SECRETA',
      peticion,
      MODELOS_CHANGO,
      (i) => intentos.push(i),
    );
    expect(intentos).toEqual([
      { modelo: MODELOS_CHANGO[0], status: 429, resultado: 'cuota', detalle: 'RESOURCE_EXHAUSTED: Quota exceeded for metric' },
      { modelo: MODELOS_CHANGO[1], status: 200, resultado: 'ok' },
    ]);
    expect(JSON.stringify(intentos)).not.toContain('SECRETA');
  });
  it('detalleError: recorta y devuelve undefined si no hay error', () => {
    expect(detalleError({ error: { status: 'NOT_FOUND', message: 'x'.repeat(500) } })?.length).toBe(300);
    expect(detalleError({})).toBeUndefined();
    expect(detalleError(null)).toBeUndefined();
  });
  it('una respuesta vacía o bloqueada pasa al siguiente modelo', async () => {
    let n = 0;
    const r = await consultarGemini(async () => (n++ === 0 ? { status: 200, json: async () => ({ candidates: [{ finishReason: 'SAFETY' }] }) } : ok('bien')), 'k', peticion);
    expect(r.estado).toBe('ok');
  });
});

describe('armarContexto: vencimientos (lotes)', () => {
  const lote = (extra: Partial<LoteChango> = {}): LoteChango => ({
    codigo: '110-16-0010',
    descripcion: 'PARACETAMOL 500 MG',
    ud: 'CN',
    lote: 'A1',
    vence: '2028-01-31',
    cantidad: 100000,
    proyectado: false,
    dias: 437,
    nivel: null,
    ...extra,
  });
  const venc = (lotes: LoteChango[], extra: Partial<VencimientosChango> = {}): VencimientosChango => ({
    resumen: { vencidos: lotes.filter((l) => l.nivel === 'vencido').length, alta: lotes.filter((l) => l.nivel === 'alta').length, media: lotes.filter((l) => l.nivel === 'media').length, a1: lotes.filter((l) => l.excedente !== undefined).length, sinConsumo: 0 },
    umbrales: { alta: 30, media: 90 },
    ultimaCarga: '2026-11-20',
    lotes,
    ingresosSinSumar: [],
    ...extra,
  });
  const contexto = (lotes: LoteChango[], extra: Partial<VencimientosChango> = {}, pregunta = '') =>
    armarContexto(base({ productos: [prod('110-16-0010', 'PARACETAMOL 500 MG')], vencimientos: venc(lotes, extra) }), pregunta);

  it('sin lotes cargados lo dice y no inventa fechas', () => {
    const t = armarContexto(base());
    expect(t).toContain('Todavía no hay reporte de lotes y vencimientos cargado');
    expect(armarContexto(base({ vencimientos: venc([]) }))).toContain('Todavía no hay reporte de lotes');
  });
  it('ya no dice que no tiene lotes ni vencimientos por lote', () => {
    const t = contexto([lote()]);
    expect(t).not.toMatch(/NO tiene[^]*lotes/);
    expect(t).toContain('Ubicaciones de productos y agenda de pedidos y envíos');
  });
  it('resume por nivel con la fecha de la última carga y los umbrales', () => {
    const t = contexto([lote({ nivel: 'vencido', dias: -19, vence: '2026-11-01' }), lote({ lote: 'B', nivel: 'alta', dias: 20, vence: '2026-12-10' }), lote({ lote: 'C', nivel: 'media', dias: 60 }), lote({ lote: 'D' })]);
    expect(t).toContain('Último reporte de lotes y vencimientos: 2026-11-20. Lotes con existencia: 4.');
    expect(t).toContain('Vencidos con existencia: 1 · prioridad alta: 1 · prioridad media: 1');
    expect(t).toContain('faltan 30 días o menos');
    expect(t).toContain('media = 90 días');
  });
  it('lista los vencidos y los de prioridad alta con lote, fecha y cantidad en UD', () => {
    const t = contexto([lote({ nivel: 'vencido', dias: -19, vence: '2026-11-01', cantidad: 30000 }), lote({ lote: 'B', nivel: 'alta', dias: 20, vence: '2026-12-10', cantidad: 20000, proyectado: true, excedente: 15000 })]);
    expect(t).toContain('## Lotes vencidos con existencia');
    expect(t).toContain('lote A1 · vence 2026-11-01 (venció hace 19 d.) · 300 CN · VENCIDO');
    expect(t).toContain('## Lotes de prioridad alta');
    expect(t).toContain('lote B · vence 2026-12-10 (vence en 20 d.) · ≈ 200 CN · prioridad alta · sobran ≈ 150 CN que no se consumirán a tiempo');
  });
  it('los de prioridad media y sin alerta no se listan, solo se cuentan', () => {
    const t = contexto([lote({ nivel: 'media', dias: 60 }), lote({ lote: 'Z' })]);
    expect(t).not.toContain('## Lotes de prioridad alta');
    expect(t).not.toContain('## Lotes vencidos');
    expect(t).toContain('prioridad media: 1');
  });
  it('si la pregunta nombra un producto, trae sus lotes ordenados por vencimiento', () => {
    const t = contexto([lote({ lote: 'TARDE', vence: '2029-01-31' }), lote({ lote: 'PRONTO', vence: '2027-06-30' })], {}, '¿Cuándo vencen los lotes de paracetamol?');
    expect(t).toContain('## Lotes de los productos que menciona la pregunta');
    expect(t.indexOf('lote PRONTO')).toBeLessThan(t.indexOf('lote TARDE'));
  });
  it('avisa de ingresos posteriores al último reporte de lotes', () => {
    expect(contexto([lote()], { ingresosSinSumar: ['2026-11-14'] })).toContain('hubo ingreso de mercadería (2026-11-14) después del último reporte de lotes');
  });
  it('avisa cuántos lotes no tienen consumo', () => {
    const v = venc([lote()]);
    expect(armarContexto(base({ vencimientos: { ...v, resumen: { ...v.resumen, sinConsumo: 7 } } }))).toContain('7 lotes son de productos sin consumo cargado');
  });
  it('limita las listas largas', () => {
    const muchos = Array.from({ length: 40 }, (_, i) => lote({ lote: `L${i}`, nivel: 'alta', dias: 10 }));
    expect(contexto(muchos)).toContain('(+15 más no listados)');
  });
});


describe('acciones (funciones del modelo)', () => {
  const herramientas = [{ functionDeclarations: [] }];
  const conAcciones = construirPeticionGemini('C', [], 'crea una tarea', { hoy: '2026-12-01', herramientas });
  const llamada = { candidates: [{ content: { parts: [{ functionCall: { name: 'crear_tarea', args: { titulo: 'X' } } }] } }] };

  it('sin acciones la petición no lleva herramientas y el modelo solo consulta', () => {
    const p = construirPeticionGemini('C', [], 'hola');
    expect(p.tools).toBeUndefined();
    expect(p.systemInstruction.parts[0]?.text).toContain('No tomas acciones');
  });
  it('con acciones lleva las herramientas, la fecha de hoy y la regla de confirmar', () => {
    expect(conAcciones.tools).toBe(herramientas);
    const prompt = conAcciones.systemInstruction.parts[0]?.text ?? '';
    expect(prompt).toContain('Hoy es martes 2026-12-01');
    expect(prompt).toContain('para que la confirme');
    expect(prompt).not.toContain('No tomas acciones');
  });
  it('lee la función pedida aunque venga sin texto', async () => {
    expect(extraerLlamada(llamada)).toEqual({ nombre: 'crear_tarea', args: { titulo: 'X' } });
    expect(extraerLlamada({ candidates: [{ content: { parts: [{ text: 'hola' }] } }] })).toBeNull();
    const r = await consultarGemini(async () => ({ status: 200, json: async () => llamada }), 'k', conAcciones);
    expect(r).toMatchObject({ estado: 'ok', texto: '', llamada: { nombre: 'crear_tarea' } });
  });
  it('sin herramientas ignora una función pedida y prueba el siguiente modelo', async () => {
    let n = 0;
    const r = await consultarGemini(
      async () => ({ status: 200, json: async () => (n++ === 0 ? llamada : { candidates: [{ content: { parts: [{ text: 'bien' }] } }] }) }),
      'k',
      construirPeticionGemini('C', [], 'hola'),
    );
    expect(r).toMatchObject({ estado: 'ok', texto: 'bien' });
    expect(r).not.toHaveProperty('llamada');
  });
});

describe('armarContexto: códigos marcados', () => {
  const agotado = prod('110-16-0010', 'PARACETAMOL 500 MG', { cuota: 100, existencia: 0 });
  const marcados = new Map([['110-16-0010', { codigo: '110-16-0010', motivo: 'reemplazado' as const, reemplazo: '110-16-0020', nota: '', fecha: '2026-12-01' }]]);

  it('no cuenta como agotado, pero si preguntan por él dice que está marcado', () => {
    const d = base({ productos: [agotado], marcados });
    expect(armarContexto(d)).toContain('agotados 0');
    expect(armarContexto(d)).not.toContain('## Agotados detectados');
    expect(armarContexto(d, '¿qué pasa con el paracetamol 500?')).toContain('MARCADO (Reemplazado por 110-16-0020)');
  });
  it('sin la marca sí cuenta', () => {
    expect(armarContexto(base({ productos: [agotado] }))).toContain('agotados 1');
  });
});
