# Estado del proyecto y pendientes

Última actualización: **2026-12-13** (pedido por cobertura con colchón de 3, 5 o 7 días, PR 54; búsqueda de productos, PR 56; factura del ALDI y memorando, PR 57). Antes: 2026-12-05 (medicamentos a mano, categorías, nuevo pedido, desabastos, empaques, Compras y cuotas sugeridas; publicado con el PR 47). Antes: 2026-12-01 (Chango conoce la agenda; corregido el recorte de su contexto; documentación revisada). Lo mantiene quien cierre cada sesión de trabajo.
Qué construir: `docs/PRD.md`. Cómo trabajar: `CLAUDE.md`. Por qué se decidió cada cosa: `docs/decisiones.md`.

## Dónde estamos

- **Tres pedidos de la 772 con base de líneas (2026-12-22), en la rama `feat/bases-pedido-772`:** Comprimidos (153), Líquidos (86) y Cremas e inyectables (70), tomados de sus solicitudes de SIFA. Cada pedido propone lo de su base que hace falta; se agrega, quita y mueve de base, y se avisa de lo que falta pedir y no está en ninguna. Probado en local con emuladores y datos ficticios (guardar pedido y sacar de la base); **falta probar con los datos reales y en el celular**. Cambia `firestore.rules`.
- **Lector de «Reporte de Productos por Consumo» (`Rpt_Consumo21`, 2026-12-22), publicado (PR 66):** la 772 no podía importarlo porque no había lector (tampoco el 771). Trae la UD; no se guardan receta ni costo; solo PDF. Con «Todos los despachos» avisa que el consumo es de toda el área. Verificado con el PDF real (508 de 508 productos); **falta probar en pantalla** y conseguir una muestra filtrada por el despacho 772.
- **Orden de SIFA en reportes y listas, 771 y 772 (2026-12-05):** publicado desde `feat/orden-sifa`, tras recorrido local completo como 771 y 772 con reportes reales. Sin probar: Excel exportado, vencimientos con lotes y el celular. Incluye el gris de urgentes en el extra pedido y la línea de la fórmula del PDF.
- **Cierre del 2026-12-05:** PR 51 y 52 publicados. En producción (771) ya están existencias y consumos del 03/12, la sincronización celular ↔ computador se comprobó y el pedido de diciembre se recalculó (69 para valorar extra pedido). Pendiente: probar en el celular las tareas y Chango de la 772 (con clave real); en el PDF de extra pedido, el signo «−» de la línea de la fórmula sale mal; ese PDF no marca los que se acaban antes de la entrega; «Sincronizado» no comprueba que los datos sean los del servidor (mejora propuesta, sin decidir).
- **Existencias antiguas bloqueadas y «Sin lote» (2026-12-05):** publicado desde `fix/existencias-antiguas`.
- **Chango IA de la 772 con clave propia (2026-12-05):** publicado desde `feat/tareas-772`. Falta que la persona de la 772 pruebe con una clave real. Al publicar se despliega la Function `claveChango`.
- **Tareas de la 772 y eliminar tareas (2026-12-05):** publicado desde `feat/tareas-772`. En Hoy las tareas se quedan debajo de las alertas (771 y 772). Hoy usa Stocky una sola persona por unidad; a futuro podrían coexistir más usuarios.
- **Pedido semanal de la 772 y corrección de lotes (2026-12-05):** probado en local con un reporte de EBAIS. Incluye corregir lotes y fechas (se conserva al reimportar; la reimportación probada solo con pruebas unitarias). Faltan reportes del despacho 772 y la prueba en el celular. Al publicar se despliega la regla `pedidos772`.
- **Importar en Excel y extra pedido por faltante real (2026-12-05):** existencias y consumos en `.xls`; Pedido enviado con extra según lo que faltará antes del 9 de enero, Recalcular y avisos. Probado en local con los archivos reales; **pendiente que la persona importe en producción** y pruebe en el celular. Pendiente: la factura de despacho del ALDI y las ampollas «A» del PDF.
- **Publicado (PR 48):** Inventario → Pedido enviado (M18). Probado en local con los tres PDF reales; falta en el celular y la factura de despacho. Pendiente de importar en producción los reportes de consumo mensuales.
- **Factura del ALDI y memorando (2026-12-13), publicado (PR 57):** Inventario → Factura del ALDI lee la factura de despacho (varias facturas por PDF) con lo que ingresó, su cantidad y vencimiento, y genera el memorando (pedidos, recibidos, ingresados en 0 y el detalle solo de los de 0). Probado con la factura real del 11/12 (271 productos, 2 en cero). **Falta probar en pantalla y en el celular**; no guarda nada y no toca existencias ni lotes (la factura podría alimentar vencimientos a futuro). Ver M20 en el PRD.
- **Búsqueda de productos (2026-12-13), publicado (PR 56):** los selectores con pocos resultados ordenan por parecido antes de cortar; aceptan guiones largos, el código largo de despacho y el de SAP (`M110160010`). **Falta probar en pantalla y en el celular** (Conteo físico → agregar productos). Vencimientos conserva la búsqueda por número de lote.
- **Agotados que rotan primero (2026-12-20), publicado (PR 62):** «Por confirmar» y «Activos» ponen primero los agotados con consumo (de mayor a menor), con «Rota X al mes» y filtro «Que rotan». **Falta probar en pantalla** (la prueba quedó para después por decisión de la persona usuaria; lógica con pruebas).
- **Conteo físico, buscador limpio (2026-12-20), en el PR:** al guardar una cantidad nueva el buscador se vacía y recupera el foco para el siguiente producto (RF-11.10). Probado en pantalla con emuladores.
- **Consistencia entre reportes (2026-12-20), en el PR:** al importar existencias, la vista previa avisa de los productos que bajaron más de 3 veces lo que explica su consumo. Solo aviso. **Falta probar en pantalla** (lógica con pruebas). Ver M23 en el PRD.
- **Exceso de existencia (2026-12-20), en el PR:** Inventario → Exceso de existencia lista los productos con 3, 6 o 12 meses o más de existencia (por consumo mensual), con lo que pasa del umbral y la señal de lote que no se gastará antes de vencer (A1). **Falta probar en pantalla** (lógica con pruebas). Ver M22 en el PRD.
- **Indicador de abastecimiento en Hoy (2026-12-20), en el PR:** tarjeta con el promedio existencia ÷ cuota (tope 100 % por producto), los cuatro niveles y el cambio contra el reporte anterior. Probado con los reportes reales del 12 y 18/12: 60,4 % (−1,6 puntos), 112 en 0, 63 bajo la mínima, 106 entre la mínima y la cuota, 190 en o sobre la cuota (471 productos con cuota). **Falta probar en el celular.** Ver M21 en el PRD.
- **Pedido semanal de la 772 con colchón (2026-12-13), publicado (PR 59; la regla `pedidos772` se corrigió después para aceptar `colchon`, que antes rechazaba el guardado):** pasa de factor (1,25 / 1,5 / 2 / otro) a consumo diario × (15 días + colchón de 1, 2 o 3 días). Los pedidos ya guardados con factor siguen leyéndose. **Falta probar en pantalla.**
- **Pedido por cobertura (2026-12-13), publicado (PR 54):** Pedido al ALDI y de Compras con colchón de 3, 5 o 7 días, mensual o doble, sin factor ni período; en Compras la persona escribe los días de entrega y de cobertura por proveedor; hoja de recordatorio al guardar («¿ya cargaste el reporte de existencias de hoy?»). Ver `docs/decisiones.md`; `CLAUDE.md` §1 y el PRD (M12, M14, M15) ya lo recogen. Desplegado bien. **Falta probar en pantalla con datos reales y en el celular.** Pedido semanal de la 772 y Pedido enviado conservan su propio cálculo.
- **Publicado (PR 47, 2026-12-05):** Cuotas sugeridas rediseñadas (parte 4; las 4 partes están construidas). Probadas en local; **falta en el celular** y con reportes mensuales reales (la persona usuaria subirá hasta 24). `CLAUDE.md` §1 y el PRD (M12 a M17) ya recogen las reglas nuevas.
- **Publicado (PR 47, 2026-12-05):** Pedido de Compras y Tránsito (parte 3). Probado en local; **falta en el celular**. Al publicar se despliegan dos reglas nuevas (`desabastos`, `pedidosCompras`). Queda la parte 4 (cuotas sugeridas), que necesita más historia de consumos.
- **Publicado (PR 47, 2026-12-05):** empaques por producto, «Cajas aprox.» y negativos en el pedido (parte 2). Probado en local; **falta en el celular**, y el empaque desde el conteo sin probar. Los 46 empaques de «Cajas» están en `empaques-cajas.json`: **falta importarlos en la app** (Inventario → Empaques) cuando se publique. La prueba del PDF en `lib/reports/descarga.test.ts` a veces excede los 5 s en la corrida completa.
- **Publicado (PR 47, 2026-12-05):** Pedido al ALDI con el método del libro «Pedido» y control de desabastos (parte 1 de 4; ver `docs/decisiones.md`). Probado en local con datos ficticios; **falta en el celular**. Al fusionar se despliega una regla nueva (`desabastos`). Falta ubicar el proyecto «Cajas» para la parte 2.
- **Publicado (PR 47):** agregar medicamentos a mano y categorías Compras / Tránsito / Almacenable (solo Almacenable entra al Pedido al ALDI y a Cuotas). Ver `docs/decisiones.md`. Probado en local: alta desde Traslados, cambio de categoría y Pedido al ALDI. **Sin probar:** las demás pantallas, el conteo y el celular. La prueba del PDF en `lib/reports/descarga.test.ts` a veces pasa de los 5 s y falla en la corrida completa (sola pasa; ese código no se tocó).
- **Próximo pedido mensual:** se hace entre el **25 y el 31/12/2026** (de 15 a 9 días antes del ingreso del **9 de enero**). Antes: importar existencias de despacho y consumos de bodega **del día** y revisar el Pedido al ALDI (el pedido usa la existencia total del reporte, así que debe ser de hoy).
- **Prioridad declarada como vital (30/11/2026):** que ningún producto quede en 0 ni se venza (evitar el desabasto).
- **Primera etapa de pruebas de usuario (capa 8): cerrada el 2026-11-21.** Lo encontrado está resuelto: el «Cargando…» de Vencimientos (PR 16), las «filas dudosas» y el aviso de lotes en dos filas (PR 14 y 15) y la página que iOS acercaba al abrir Chango (PR 21 y 22). Si llega feedback nuevo, atenderlo primero.
- **Chango IA responde desde el 2026-11-22:** se guardó la clave nueva (`GEMINI_API_KEY`, versión 4) y se redesplegó `changoPreguntar`; la persona usuaria lo comprobó en el celular. Las respuestas se cortan al tope de 1 024 tokens de salida a propósito (cuidar el saldo). Los registros de `changoPreguntar` dejan una línea `chango: intento con Gemini` por modelo (status, resultado y detalle). **Historial (PR 31):** botón «Historial» en el panel; lista las últimas 100 consultas por día, con «Preguntar de nuevo». Solo lectura: se borran solas a los 90 días **si está activada** la política TTL sobre `expiraEn` (ver `docs/despliegue.md`). Sin probar en el celular. **Desde el 30/11 y el 01/12** conoce además los pedidos al ALDI (solo 771) y la agenda de pedidos y envíos de los módulos habilitados; se corrigió que, con muchos datos, se quedaba sin la sección de vencimientos. Esas respuestas no se han probado con Gemini.
- **Orden de prioridad del código pendiente** (fijado por la persona usuaria el 2026-11-21; lo que no tiene número queda pendiente): 1 conteo físico · 2 reporte «Bajos y riesgo» · 3 alerta A8, alta manual de agotado y módulos de la 772 · 4 elegir el tipo de archivo al importar · 6 editar dañados, traslados y entregas. El **5 (resumen mensual automático) quedó sin número**, pendiente. El **Pedido al ALDI** (PR 26) se pidió después de fijar este orden y no tenía número. Ver «Código pendiente».
- **`main` incluye hasta el PR 57** (PR 46 a 57: ver los puntos de arriba; hasta el 45: el 45, nombre «Existencias 771»; el 44, consumo promedio sin traslapes; el 43, tendencia de consumo; el 42, carga en un paso; el 41, acciones de Chango; el 40, avisos de entregas y de lotes; el 39, conteo por lote; todos desplegados bien el 01/12; antes, el 38, documentación, y el 37, «Chango conoce la agenda»); GitHub Actions despliega al fusionar. El despliegue del PR 37 terminó bien el 01/12 (Hosting, reglas, índices y las 5 Functions). Del 30/11 al 01/12:
  - PR 32: lector de consumos de bodega, nuevas reglas del Pedido al ALDI y código largo en Chango.
  - PR 33: lector de existencias por lote.
  - PR 34: aviso de «no llega al ingreso».
  - PR 31: historial de preguntas a Chango.
  - PR 35: en camino, factor por producto, ventana y recordatorio, redondeo sin pasar la cuota, Chango con los pedidos y `npm run dev`.
  - PR 36: sugerencia de ajustes de cuotas.
  - PR 37: Chango conoce la agenda de pedidos y envíos.
  - PR 39: conteo físico por lote.
  - PR 40: avisos push de entregas sin recibir y de diferencias de lotes.
  - PR 41: acciones de Chango por voz o texto.
  - PR 42: carga de todos los reportes en un paso.
  - PR 43: tendencia de consumo.
- **Códigos marcados (2026-12-01, PRD RF-3.6 a RF-3.8):** Inventario → Códigos marcados (también desde Agotados e Inventario). Lo marcado no cuenta en agotados, bajos, riesgo, pedido al ALDI, cuotas, Chango ni sus reportes; sigue en inventario, Vencimientos, conteo físico y Tendencia. Aviso si reaparece. Probado en local; **falta en el celular**.
- **Consumo promedio (PR 44):** últimos 6 meses sin contar días dos veces; la lógica está en `lib/domain/promedioConsumo.ts` y la usan riesgo, pedido, cuotas, vencimientos, Chango y la Function. Tendencia muestra la línea base con un solo período. `CLAUDE.md` §5 y el PRD (§6 y M13) actualizados. La Function de las 7:00 lee ahora hasta 12 cargas de consumo.
- **Ningún otro PR abierto.**
- **Pruebas en el celular:** la persona usuaria ya probó Hoy, Agenda, Reportes, Ajustes, importación y Vencimientos (capa 8). **Falta probar:** el historial de Chango, las respuestas de Chango sobre pedidos y agenda, el aviso push del pedido al ALDI, Inventario → Cuotas, la importación de los reportes nuevos (consumos y existencias por lote), el Pedido al ALDI con sus avisos y su PDF, la entrega de reportes en el iPhone (Guardar / Compartir, Abrir, Descargar), conteo físico, «Bajos y riesgo», chip A8, «Registrar a mano», Ajustes → Farmacia 772, edición de dañados, traslados y entregas, recepción de traslados con diferencia y el chip «Entregas sin recibir».
- La Function programada ahora lee `tiposPedido`, `puestos`, `seguimientos`, `lotes`, `existencias` y `consumos` a las 7:00 (≈1 600 lecturas diarias por cuenta, dentro de la cuota gratuita). Para el 771 lee además las entregas de preconteo sin recibir y `avisosEstado/diferenciasLotes` (los lotes y existencias se leen una sola vez).

## Construido

| Área | Estado |
| --- | --- |
| Base: splash, login, PWA, offline, indicador de sincronización | Hecho |
| SuperAdmin: cuentas, contraseñas generadas, módulos del 772 (solo desde `/admin`) | Hecho |
| Importación de PDF, catálogo, consolidado, bajos y agotados (con exportar PDF/Excel) | Hecho |
| **Reportes de SIFA que se leen:** existencias de despacho, consumos de bodega (`Rpt_Bod0001`), existencias por lote (`Rpt_SIFA066`), vencimientos por lote (`Rpt_VenceBodega`), productos en despacho (`RptSIFA032`) y productos por consumo (`Rpt_Consumo21`, PR 66) | Hecho (PR 32 y 33 los dos nuevos, sin probar en el celular) |
| Riesgo de agotamiento (A3 y A4), margen editable | Hecho |
| Tareas y agenda (únicas y recurrentes, calendario), notificaciones push 7:00 / 12:00 / por hora | Hecho |
| Ajustes: feriados, regla de UD (`CN = 100`), notificaciones | Hecho |
| Dañados, preconteo, traslados (orden SAP), vencidos (a mano), resumen mensual PDF/Excel | Hecho |
| Chango IA (solo consulta; cascada Flash → Flash-Lite; tope de 40 preguntas por día); conoce existencias, riesgo, lotes, registros, tareas, pedidos al ALDI y agenda de pedidos y envíos | Hecho |
| Historial de preguntas a Chango (solo lectura, últimas 100, se borran a los 90 días con la política TTL) | Hecho (PR 31, sin probar en el celular) |
| **Pedidos y envíos a puestos (M4 y M5)**, con avisos, feriados al día hábil anterior y secciones en el resumen mensual | Hecho (PR 10) |
| **Lotes y vencimientos:** lector del PDF real, revisión de cambios, guardado, pantalla de Vencimientos, alertas A1/A2 con umbrales editables, gestionar lotes, vencidos automáticos, proyección entre cargas, detalle de cambios e historial, tarea del tercer jueves, aviso push, exportar a PDF/Excel y Chango IA con lotes | Hecho (PR 11) |
| App Check fase 1 (el cliente envía tokens, sin exigirlos) | Hecho |
| **Pedido al ALDI** (Inventario → Pedido al ALDI): lo menor entre la **cuota (tope)** y **consumo del período × factor**, menos la existencia, redondeado a la UD entera sin pasar la cuota (un producto en 0 pide al menos 1); productos **sin cuota con consumo**; los que están **en 0, con cuota y sin consumo** marcados para revisar; aviso de lo que **no llega al próximo ingreso**; descuenta los traslados por recibir; factor propio por producto; ventana del pedido (15 a 9 días antes del ingreso) con recordatorio; Chango conoce el último pedido; ajustes a mano, historial y PDF/Excel | Hecho (probado en local con emuladores; sin probar en el celular) |
| **Sugerir ajustes de cuotas** (Inventario → Cuotas): cuota sugerida = un mes de consumo × margen (1,35 por defecto); cortas, sin cuota, excesivas y por revisar; PDF y Excel | Hecho (probado en local; sin probar en el celular) |
| **Conteo físico contra SIFA** (Inventario → Conteo físico): foto congelada de SIFA, captura en sueltas con la UD, diferencia con signo, filas grises, «solo diferencias», productos fuera de SIFA, exportar PDF y Excel (con gris) | Hecho (PR 23, sin probar en navegador) |

### Calendario de envíos y pedidos (confirmado el 2026-11-20)

R lunes y último jueves del mes · C martes · V, Z y pedido semanal 772 miércoles · pedido de sueros jueves. Anticipación en **días hábiles**: envíos 2, pedidos 1 (editable). Feriado → día hábil anterior («por el momento»). **Pedido al ALDI:** de 15 a 9 días naturales antes del segundo sábado (fecha límite en Agenda → Pedidos si se activa el recordatorio).

## Pendientes

### Por confirmar con la persona usuaria
- Estantes, tarimas y filas del 771 (para el mapa de ubicaciones).
- Pedido al ALDI: confirmar en la app que las cantidades de consumo coinciden con el PDF (el reporte no trae la UD; se toma de las existencias).
- En SIFA / bodega: el lote `45M24` (110-09-0785) venció el 30/07/2026 y figuraba con existencia; el lote `051029` (110-46-2660, fusidato) figura con vencimiento 31/12/2099; las etiquetas `450-02-0109` tienen cuota 240 UD y consumo de unas 149 941 al mes (¿otra unidad?).
- **Pedido de enero:** del 9 de enero al 13 de febrero de 2027 hay 5 semanas; las cuotas a 1,35 meses quedan unos 3 días cortas en esos ciclos.
- Lista completa de UD y su factor (solo `CN = 100` precargado; la tabla es editable).
- Días de los otros pedidos del RF-4.1: rayos X, odontología, laboratorio, vacunas, psicotrópicos, bajos (hoy no se precargan; se agregan a mano).
- Si «pedidos tramitados» debe incluir también algo propio del 772 (se entendió como: el 772 ve la sección si el 771 le habilita los módulos).

### Despliegue y seguridad (hacerlo la persona usuaria)
- Activar **una vez** las políticas TTL de Firestore: `avisosEnviados`, `changoIA` (90 días) y `changoUso` (3 días). Comandos en `docs/despliegue.md`.
- Restringir la API key web a los dominios de Hosting y `localhost`.
- **App Check fase 2** (`enforceAppCheck`): solo tras revisar Firebase Console → App Check → Métricas y con visto bueno explícito.

### Orden vigente (fijado por la persona usuaria el 2026-12-01)
1. ~~**Contar por lote** en el conteo físico~~ → hecho (PR 39). Probado en local con emuladores; falta probarlo en el celular con datos reales y revisar a la vista el PDF por lote.
2. ~~**Aviso push** de entregas sin recibir y de diferencias entre lotes y existencias~~ → hecho (PR 40). Probado con el emulador y envío simulado; **falta recibirlo en el celular**.
3. **Fase 5**, un PR por función:
   - ~~Acciones por voz en Chango IA~~ → hechas (PR 41): crear tarea, marcarla hecha, registrar dañado y preconteo, siempre con confirmación. **Sin probar con Gemini real ni el micrófono en un celular.**
   - ~~Carga mensual de todos los reportes en un solo paso~~ → hecha (2026-12-01, PRD RF-1.13). Probada en local con PDF ficticios; **falta probarla en el celular con los reportes reales**.
   - ~~Tendencia de consumo~~ → hecha (2026-12-01, PRD M13): Inventario → Tendencia. Probada en local con datos ficticios. **Para que sirva hay que subir el reporte de consumos de cada mes** (el primero que no se traslape con el de 6 meses es el de diciembre; uno de noviembre también sirve).

**Para más adelante, sin prioridad:** resumen mensual automático (queda manual), ubicaciones con QR, marcar un pedido al ALDI como tramitado o recibido, y que el 772 vea Pedidos, Envíos y Ubicaciones en su navegación.

### Código pendiente (numeración anterior)
1. ~~**Conteo físico contra SIFA** (`CLAUDE.md` §13)~~ → hecho en el PR 23. Falta probarlo en el celular y, más adelante, filtrar **por ubicación** (cuando exista el módulo). El Excel pinta de gris con `xlsx-js-style` (sumado al stack) y además marca «(falta)»/«(sobra)» en texto.
2. ~~**Reporte PDF/Excel «Bajos y riesgo»** (PRD §7)~~ → hecho en el PR 24 (Reportes → Bajos y riesgo, solo 771; sin probar en navegador).
3. ~~**Alerta A8** · **alta manual de un agotado** · **pantalla del 771 para habilitar módulos al 772**~~ → hecho en el PR 24 (chip «Consumos sin actualizar» en Hoy; «Registrar a mano» en Agotados; Ajustes → Farmacia 772 y navegación de la 772 con Registros). Sin probar en navegador; la callable `cuentas772` se estrena al desplegar. Falta que la 772 vea Pedidos/Envíos/Ubicaciones en su navegación cuando se los habiliten (hoy solo Registros).
4. ~~**Elegir qué hacer con el archivo al importar**~~ → hecho: Importar tiene el selector «¿Qué reporte es?» (Detectar solo o uno de los cinco reportes); si el PDF no es del tipo elegido no se guarda nada y se avisa. Sin probar en el celular.
~~5.~~ *(sin número, pendiente)*: ver abajo.
6. ~~**Editar** un dañado, un traslado o una entrega ya guardados · cantidades recibidas distintas de las enviadas · recordatorio de entregas sin recibir~~ → hecho: lápiz en cada registro con Deshacer; al recibir un **traslado de recepción** se anota cuánto llegó de cada producto (por defecto, «Llegó todo») y se ve la diferencia con signo; chip **«Entregas sin recibir»** en Hoy (solo 771, sin aviso push). Sin probar en el celular.

Sin número (quedan pendientes por ahora):
- **Resumen mensual automático** del último día hábil (requiere Function programada).
- **Ubicaciones (M6)**: texto libre con varias ubicaciones vigentes (RF-6.7), reubicación del mes (RF-6.8), mapa con QR, y Chango que propone y la persona confirma (RF-6.9, primera acción de Chango).
- Que Chango conozca las **ubicaciones**, cuando exista el módulo.
- Vencimientos: que la proyección sume ingresos (imposible sin los lotes que entraron: el reporte real los trae).
- Probar en el navegador Ajustes (umbrales), la importación de los PDF y la exportación de Vencimientos.
- Pruebas con PDF reales (`lib/pdf/reales.test.ts`) para los lectores de consumos y de existencias por lote: hoy solo cubren existencias y vencimientos.
- **Pedido al ALDI, consumo antes del ingreso:** la cantidad no suma lo que se gasta entre el pedido y el ingreso (ese margen lo da el factor). Por decidir si se suma.
- **Pedido al ALDI:** marcar un pedido guardado como tramitado o recibido (hoy Chango y Stocky no lo saben).

### Fase 5 (mejoras)
Hechas el 2026-12-01: acciones por voz en Chango IA, carga mensual de todos los reportes en un solo paso y tendencia de consumo. Queda ampliar las funciones del 772.

## Cómo probar sin tocar producción

- **Pantallas en local:** `.env.development.local` con `NEXT_PUBLIC_USE_EMULATORS=true` y valores ficticios, emuladores de Auth y Firestore, y `npm run dev`. La cuenta de prueba necesita los claims `role` y `unidad`.
- Antes de dar algo por terminado: `npm run lint`, `npm run test`, `npm run build` y `npm --prefix functions run build`.
- **Emulador de Firestore** (hay Firebase CLI y Java instalados): `firebase emulators:start --only firestore --project stocky-bbda4`. Para reglas se puede hablar por REST con un token sin firma (`alg: none`, con `role` y `unidad` como claims); para la Function programada, importar `functions/lib/tick.js` con `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`. Limpiar datos: `DELETE http://127.0.0.1:8080/emulator/v1/projects/stocky-bbda4/databases/(default)/documents`. Para detenerlo, terminar solo el proceso que escucha en el puerto 8080 (no todos los `java`).
- Los PDF reales **no están en el repositorio**: para verificar los lectores, `STOCKY_PDF_DIR=/carpeta npm run test` con `rpt_vencebodega.pdf` y `rpt_existenciasdespacho20112026.pdf` dentro.
- Los scripts de prueba contra emulador son desechables y van fuera del repositorio (no hay dependencia de pruebas de reglas; agregarla requiere justificarla).
- `scripts/copiar-dominio.mjs` copia a `functions/src/dominio/` la lógica pura que usa la Function; si un archivo nuevo de `lib/domain` lo necesita, agregarlo a su lista.

## Para la próxima sesión

1. Acompañar el pedido del 03/12: corregir lo que salga al importar y revisar en el celular.
2. Comprobar que la política TTL de `changoIA` esté activada y probar el historial en el celular.
3. Seguir el «Orden vigente» (2026-12-01). La tendencia de consumo requiere consumos mes por mes.
4. Antes de abrir un PR nuevo: partir de `main` actualizado (`git pull`), y si la rama queda apilada sobre otra que se fusiona con squash, rebasar con `git rebase --onto origin/main <último commit de la rama base>`.
