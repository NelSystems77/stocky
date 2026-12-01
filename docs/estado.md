# Estado del proyecto y pendientes

Última actualización: **2026-11-21** (después del PR 29: lista de omitidos del Pedido al ALDI). Lo mantiene quien cierre cada sesión de trabajo.
Qué construir: `docs/PRD.md`. Cómo trabajar: `CLAUDE.md`. Por qué se decidió cada cosa: `docs/decisiones.md`.

## Dónde estamos

- **Primera etapa de pruebas de usuario (capa 8): cerrada el 2026-11-21.** Lo encontrado está resuelto: el «Cargando…» de Vencimientos (PR 16), las «filas dudosas» y el aviso de lotes en dos filas (PR 14 y 15) y la página que iOS acercaba al abrir Chango (PR 21 y 22). Si llega feedback nuevo, atenderlo primero.
- **Chango IA no responde todavía:** Google devuelve 403 («the Gemini API free tier is not available for this project») con la key del proyecto sin facturación; el proyecto Stocky tiene el prepago sin créditos (402). Hay que decidir entre cargar un crédito pequeño o dejarlo apagado. Los registros de `changoPreguntar` ahora dejan una línea `chango: intento con Gemini` por modelo (status, resultado y detalle). La key actual es **temporal**: cambiarla por la definitiva (`firebase functions:secrets:set GEMINI_API_KEY`) y relanzar el despliegue.
- **Orden de prioridad del código pendiente** (fijado por la persona usuaria el 2026-11-21; lo que no tiene número queda pendiente): 1 conteo físico · 2 reporte «Bajos y riesgo» · 3 alerta A8, alta manual de agotado y módulos de la 772 · 4 elegir el tipo de archivo al importar · 6 editar dañados, traslados y entregas. El **5 (resumen mensual automático) quedó sin número**, pendiente. El **Pedido al ALDI** (PR 26) se pidió después de fijar este orden y no tenía número. Ver «Código pendiente».
- **`main` incluye hasta el PR 29** y está desplegado en producción por GitHub Actions: **Pedido al ALDI**, registros (con edición y recepción de traslados con diferencia), pedidos y envíos, Vencimientos, conteo físico, reporte «Bajos y riesgo», alerta A8, alta manual de agotados, módulos de la 772 y selector de tipo al importar.
- **Ningún PR abierto.**
- **Pruebas en el celular:** la persona usuaria ya probó Hoy, Agenda, Reportes, Ajustes, importación y Vencimientos (capa 8). Falta probar lo nuevo: **la entrega de los reportes en el iPhone (Guardar / Compartir, Abrir, Descargar)**, Pedido al ALDI (con la lista de productos omitidos), conteo físico, «Bajos y riesgo», chip A8, «Registrar a mano», Ajustes → Farmacia 772, el selector de tipo al importar, la edición de dañados, traslados y entregas, la recepción de traslados con diferencia y el chip «Entregas sin recibir».
- La Function programada ahora lee `tiposPedido`, `puestos`, `seguimientos`, `lotes`, `existencias` y `consumos` a las 7:00 (≈1 600 lecturas diarias por cuenta, dentro de la cuota gratuita).

## Construido

| Área | Estado |
| --- | --- |
| Base: splash, login, PWA, offline, indicador de sincronización | Hecho |
| SuperAdmin: cuentas, contraseñas generadas, módulos del 772 (solo desde `/admin`) | Hecho |
| Importación de PDF, catálogo, consolidado, bajos y agotados (con exportar PDF/Excel) | Hecho |
| Riesgo de agotamiento (A3 y A4), margen editable | Hecho |
| Tareas y agenda (únicas y recurrentes, calendario), notificaciones push 7:00 / 12:00 / por hora | Hecho |
| Ajustes: feriados, regla de UD (`CN = 100`), notificaciones | Hecho |
| Dañados, preconteo, traslados (orden SAP), vencidos (a mano), resumen mensual PDF/Excel | Hecho |
| Chango IA (solo consulta; cascada Flash → Flash-Lite; tope de 40 preguntas por día) | Hecho |
| **Pedidos y envíos a puestos (M4 y M5)**, con avisos, feriados al día hábil anterior y secciones en el resumen mensual | Hecho (PR 10) |
| **Lotes y vencimientos:** lector del PDF real, revisión de cambios, guardado, pantalla de Vencimientos, alertas A1/A2 con umbrales editables, gestionar lotes, vencidos automáticos, proyección entre cargas, detalle de cambios e historial, tarea del tercer jueves, aviso push, exportar a PDF/Excel y Chango IA con lotes | Hecho (PR 11) |
| App Check fase 1 (el cliente envía tokens, sin exigirlos) | Hecho |
| **Pedido al ALDI** (Inventario → Pedido al ALDI): propuesta de reposición = lo menor entre la **cuota (tope)** y **consumo del período × factor**, menos la existencia; factor 1.25 / 1.5 / 2 u otro, período mensual / 15 días u otro, líneas «limitadas por la cuota» y «sin consumo», ajustes a mano, historial y exportar PDF/Excel | Hecho (PR 26 y 27, sin probar en el celular) |
| **Conteo físico contra SIFA** (Inventario → Conteo físico): foto congelada de SIFA, captura en sueltas con la UD, diferencia con signo, filas grises, «solo diferencias», productos fuera de SIFA, exportar PDF y Excel (con gris) | Hecho (PR 23, sin probar en navegador) |

### Calendario de envíos y pedidos (confirmado el 2026-11-20)

R lunes y último jueves del mes · C martes · V, Z y pedido semanal 772 miércoles · pedido de sueros jueves. Anticipación en **días hábiles**: envíos 2, pedidos 1 (editable). Feriado → día hábil anterior («por el momento»).

## Pendientes

### Por confirmar con la persona usuaria
- Estantes, tarimas y filas del 771 (para el mapa de ubicaciones).
- ~~PDF real de consumos~~ → llegó el 30/11/2026 (`Rpt_Bod0001`, 6 meses) y ya tiene lector (30/11/2026; **sin probar en el celular**). En el Pedido al ALDI ahora entran los productos sin cuota con consumo y, marcados para revisar, los que están en 0 con cuota y sin consumo.
- **Urgente:** el pedido mensual se hace el **03/12/2026** y se recibe cerca del 12/12: fusionar, importar existencias y consumos y revisar la propuesta antes.
- **Lector de `Rpt_SIFA066`** «Existencias por Lotes de vencimiento»: hecho el 30/11/2026 (**sin probar en el celular**). Es el preferido para lotes: `Rpt_VenceBodega` recorta el número y omite algunos. Por confirmar en SIFA: el lote `051029` del fusidato figura con vencimiento 31/12/2099.
- ¿Se piden los productos agotados con **consumo 0** en 6 meses que sí tienen cuota? Hoy quedan fuera («sin movimiento»).
- Lista completa de UD y su factor (solo `CN = 100` precargado; la tabla es editable).
- Plan **Blaze** de Firebase: confirmar que está aceptado (Functions y Chango ya lo necesitan).
- Contar **por lote** en el conteo físico (la primera versión es solo por producto; hace falta la muestra del reporte de lotes).
- Días de los otros pedidos del RF-4.1: rayos X, odontología, laboratorio, vacunas, psicotrópicos, bajos (hoy no se precargan; se agregan a mano).
- Si «pedidos tramitados» debe incluir también algo propio del 772 (se entendió como: el 772 ve la sección si el 771 le habilita los módulos).

### Despliegue y seguridad (hacerlo la persona usuaria)
- Crear el secreto `GEMINI_API_KEY` (Chango) si aún no existe: sin él el despliegue de Functions falla.
- Activar **una vez** las políticas TTL de Firestore: `avisosEnviados`, `changoIA` (90 días) y `changoUso` (3 días). Comandos en `docs/despliegue.md`.
- Restringir la API key web a los dominios de Hosting y `localhost`.
- **App Check fase 2** (`enforceAppCheck`): solo tras revisar Firebase Console → App Check → Métricas y con visto bueno explícito.

### Código pendiente (en orden de prioridad)
1. ~~**Conteo físico contra SIFA** (`CLAUDE.md` §13)~~ → hecho en el PR 23. Queda por probar en el navegador y, más adelante, contar **por lote** y filtrar **por ubicación** (cuando exista el módulo). El Excel pinta de gris con `xlsx-js-style` (sumado al stack) y además marca «(falta)»/«(sobra)» en texto.
2. ~~**Reporte PDF/Excel «Bajos y riesgo»** (PRD §7)~~ → hecho en el PR 24 (Reportes → Bajos y riesgo, solo 771; sin probar en navegador).
3. ~~**Alerta A8** · **alta manual de un agotado** · **pantalla del 771 para habilitar módulos al 772**~~ → hecho en el PR 24 (chip «Consumos sin actualizar» en Hoy; «Registrar a mano» en Agotados; Ajustes → Farmacia 772 y navegación de la 772 con Registros). Sin probar en navegador; la callable `cuentas772` se estrena al desplegar. Falta que la 772 vea Pedidos/Envíos/Ubicaciones en su navegación cuando se los habiliten (hoy solo Registros).
4. ~~**Elegir qué hacer con el archivo al importar**~~ → hecho: Importar tiene el selector «¿Qué reporte es?» (Detectar solo, Existencias, Productos en despacho, Lotes y vencimientos); si el PDF no es del tipo elegido no se guarda nada y se avisa. Sin probar en el celular.
~~5.~~ *(sin número, pendiente)*: ver abajo.
6. ~~**Editar** un dañado, un traslado o una entrega ya guardados · cantidades recibidas distintas de las enviadas · recordatorio de entregas sin recibir~~ → hecho: lápiz en cada registro con Deshacer; al recibir un **traslado de recepción** se anota cuánto llegó de cada producto (por defecto, «Llegó todo») y se ve la diferencia con signo; chip **«Entregas sin recibir»** en Hoy (solo 771, sin aviso push). Sin probar en el celular.

Sin número (quedan pendientes por ahora):
- **Resumen mensual automático** del último día hábil (requiere Function programada).
- **Ubicaciones (M6)**: texto libre con varias ubicaciones vigentes (RF-6.7), reubicación del mes (RF-6.8), mapa con QR, y Chango que propone y la persona confirma (RF-6.9, primera acción de Chango).
- Que **Chango conozca la agenda de pedidos y envíos y las ubicaciones** (hoy su contexto dice que no están disponibles; sí conoce lotes y vencimientos).
- Vencimientos: que la proyección sume ingresos (imposible sin los lotes que entraron: el reporte real los trae).
- Aviso **push** cuando aparezca una diferencia nueva entre lotes y existencias (se descartó por ahora: solo pantalla y chip).
- Probar en el navegador Ajustes (umbrales), la importación del PDF de lotes y la exportación de Vencimientos.

- **Pedido al ALDI, productos sin cuota:** en la primera prueba real 568 de 1 039 quedaron omitidos «sin cuota». Se agregó la lista de omitidos para verificar si deben quedar fuera; según lo que se vea, decidir si se incluyen los que tienen consumo o los que están en 0 (ver `docs/decisiones.md`).
- **Sugerir ajustar las cuotas** con unos 3 meses de consumos (idea de la persona usuaria): Stocky sugiere, la cuota se cambia en SIFA. Por diseñar; las líneas «limitadas por la cuota» del Pedido al ALDI son la primera señal. Detalle en `docs/decisiones.md`.
- **Pedido al ALDI:** recordatorio periódico (hoy se puede agregar un pedido «ALDI» a mano en Agenda → Pedidos con su periodicidad); factor por producto; descontar lo que viene en camino (traslados/pedidos pendientes); que Chango conozca los pedidos al ALDI.

### Fase 5 (mejoras)
Acciones por voz en Chango IA, carga mensual de consumos, más funciones para el 772.

## Cómo probar sin tocar producción

- Antes de dar algo por terminado: `npm run lint`, `npm run test`, `npm run build` y `npm --prefix functions run build`.
- **Emulador de Firestore** (hay Firebase CLI y Java instalados): `firebase emulators:start --only firestore --project stocky-bbda4`. Para reglas se puede hablar por REST con un token sin firma (`alg: none`, con `role` y `unidad` como claims); para la Function programada, importar `functions/lib/tick.js` con `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`. Limpiar datos: `DELETE http://127.0.0.1:8080/emulator/v1/projects/stocky-bbda4/databases/(default)/documents`. Para detenerlo, terminar solo el proceso que escucha en el puerto 8080 (no todos los `java`).
- Los PDF reales **no están en el repositorio**: para verificar los lectores, `STOCKY_PDF_DIR=/carpeta npm run test` con `rpt_vencebodega.pdf` y `rpt_existenciasdespacho20112026.pdf` dentro.
- Los scripts de prueba contra emulador son desechables y van fuera del repositorio (no hay dependencia de pruebas de reglas; agregarla requiere justificarla).
- `scripts/copiar-dominio.mjs` copia a `functions/src/dominio/` la lógica pura que usa la Function; si un archivo nuevo de `lib/domain` lo necesita, agregarlo a su lista.

## Para la próxima sesión

1. Probar en el celular lo nuevo (lista en «Dónde estamos») y corregir lo que salga.
2. Resolver con la persona usuaria lo de Chango (crédito o dejarlo apagado) y cambiar la key temporal.
3. Diseñar con la persona usuaria la sugerencia de ajuste de cuotas (≈3 meses de consumos). Según lo que llegue: PDF de consumos → riesgo con datos reales; nombres de estantes → Ubicaciones. Si no, los pendientes sin número (resumen mensual automático, Ubicaciones, Chango con la agenda).
4. Antes de abrir un PR nuevo: partir de `main` actualizado (`git pull`), y si la rama queda apilada sobre otra que se fusiona con squash, rebasar con `git rebase --onto origin/main <último commit de la rama base>`.
