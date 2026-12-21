# Stocky — PRD (NelSystems)

Nov 15, 2026 · @Nelson · **actualizado el 2026-12-05** con lo construido y decidido desde entonces (módulos M11 a M17, lectores de consumos y de lotes, sugerencia de cuotas, requisitos nuevos y el estado de las fases)

> Copia del PRD que vivía en Claude Docs (https://claude.ai/artifact/4bywc9xohxQk26aLNApu3x); **desde el 2026-11-21 esta copia del repositorio es la vigente** y la del documento original puede ir atrás. Es la fuente de verdad de **qué** construir; `CLAUDE.md` define **cómo**. Se omitió el bloque con la configuración web de Firebase: va en `.env.local` (ver `CLAUDE.md` §3).

## 1. Resumen y objetivos

Stocky es una PWA de NelSystems que concentra en un solo lugar los pendientes del Almacén Local de medicamentos (771) del Área de Salud de Coronado: alertas de vencimiento y de agotamiento, agenda de pedidos y envíos, ubicaciones, tareas diarias, preconteo, traslados y dañados, con un resumen mensual de labores listo en PDF. A pedido de la persona usuaria se sumaron el conteo físico contra SIFA y el pedido al ALDI (propuesta de reposición).

**Problema.** La persona encargada del 771 lleva sola decenas de tareas con distinta periodicidad y la información vive repartida entre reportes PDF de SIFA, órdenes SAP y la memoria. Eso provoca medicamentos vencidos por baja rotación, agotados evitables, pedidos o envíos olvidados y horas perdidas buscando productos que cambian de lugar cada mes.

**Objetivos medibles**

1. Cero medicamentos perdidos por vencimiento que la app pudo anticipar (alerta por rotación y a 3 meses).
2. Reducir agotados evitables: todo producto en riesgo se ve antes de que llegue a existencia cero.
3. Ningún pedido, envío a puesto ni traslado pendiente olvidado.
4. Encontrar cualquier producto del 771 en menos de 30 segundos.
5. Generar el resumen mensual de labores con un toque.

**Fuera de alcance.** Actas de vencidos y dañados (trámite en SIFA), datos de pacientes y cualquier escritura en SIFA o SAP. Stocky solo lee reportes y recuerda trámites. **Cantidades de pedido:** salvo las excepciones pedidas por la persona usuaria, no las calcula: el **pedido al ALDI (M12)** y el de **Compras y Tránsito (M14)** son **propuestas** que la persona revisa y ajusta, y el pedido se tramita en SIFA/SAP. Con el mismo criterio **sugiere** cuotas (M17); Stocky no cambia ninguna.

## 2. Usuarios, roles y lugares

Stocky se diseña para la persona encargada del 771; el 772 usa un subconjunto que el 771 puede ampliar.

| Rol | Quién | Qué hace | Módulos |
| --- | --- | --- | --- |
| SuperAdmin NelSystems | admin@nelsystems.com | Crea y desactiva cuentas, restablece contraseñas, ve uso general | Panel de administración |
| Usuario 771 (principal) | Encargado del Almacén Local | Opera todo el almacén y habilita funciones al 772 | Todos |
| Usuario 772 (secundario) | Farmacia | Gestiona sus propios pendientes | Tareas, agotados, vencimientos, reportes; otros si el 771 los habilita |

**Rol SuperAdmin.** La cuenta admin@nelsystems.com recibe el rol SuperAdmin mediante un custom claim de Firebase Auth (`role: "superadmin"`), asignado una sola vez con un script del Admin SDK. Las cuentas 771 y 772 llevan `role: "usuario"` y su `unidad`. Las reglas de Firestore validan el claim: solo el SuperAdmin crea, desactiva o restablece cuentas y lee el panel de administración; ningún usuario puede asignarse roles.

**Aislamiento de datos.** Cada usuario ve solo sus datos (reportes, tareas, registros). El catálogo de códigos es compartido.

**Lugares**

| Código | Qué es | Rol en Stocky |
| --- | --- | --- |
| 771 | Almacén Local de medicamentos | Usuario principal |
| 772 | Farmacia | Usuario secundario; pedido semanal propio |
| R | EBAIS / puesto | Recibe envíos del 771 los lunes |
| C | EBAIS / puesto | Recibe envíos del 771 los martes |
| Z | EBAIS / puesto | Recibe envíos del 771 los miércoles |
| V | EBAIS / puesto | Día de envío por confirmar |

Los días de envío son configurables, porque aún falta confirmarlos.

**Calendario laboral.** Lunes a viernes, más el segundo sábado de cada mes (ingreso de mercadería). Recordatorios y tareas recurrentes no se programan en otros días; los feriados se marcan en ajustes.

## 3. Requisitos técnicos

Stocky corre en Firebase: es la única de las dos opciones que sincroniza datos sin conexión y envía notificaciones programadas. GitHub queda como repositorio del código.

| Pieza | Elección | Por qué |
| --- | --- | --- |
| Front-end | Next.js (App Router) + React + TypeScript, exportado como sitio estático; PWA instalable | Stack estándar NelSystems (como QR Inventarios); funciona en Windows (Edge/Chrome), Android e iPhone |
| Hosting | Firebase Hosting | HTTPS y despliegue con un comando |
| Acceso | Firebase Auth, correo y contraseña | Como en los demás proyectos NelSystems |
| Datos | Cloud Firestore con persistencia offline (IndexedDB) | Trabaja sin internet y sincroniza solo al reconectar |
| Avisos | Firebase Cloud Messaging (web push) | Resúmenes de 7:00 a. m. y 12:00 m. d. y recordatorios |
| Tareas programadas | Cloud Functions con horario (zona America/Costa_Rica) | Disparan resúmenes y alertas aunque la app esté cerrada |
| Lectura de PDF | pdf.js en el navegador | Los datos no salen del dispositivo para leerse |
| IA | Gemini API (plan gratuito) llamada desde una Cloud Function | La clave no queda expuesta en el navegador |
| Reportes | jsPDF y SheetJS en el navegador | PDF y Excel sin servidor |

**Proyecto Firebase**

| Dato | Valor |
| --- | --- |
| Nombre del proyecto | Stocky |
| ID del proyecto | `stocky-bbda4` |
| Número del proyecto | 316940592609 |
| Hosting (URL prevista) | stocky-bbda4.web.app |

La configuración web de la app es pública por diseño: viaja dentro de la app y no da acceso por sí sola. La protección real está en las reglas de Firestore y Storage. Como refuerzo: restringir la API key a los dominios `stocky-bbda4.web.app`, `stocky-bbda4.firebaseapp.com` y `localhost` en Google Cloud Console, y activar App Check. La API key de Gemini **no** va aquí: vive como secreto de Cloud Functions.

**Requisitos no funcionales**

- **Offline primero:** toda pantalla abre y registra sin conexión; un indicador muestra "sin conexión, X cambios por sincronizar".
- **Responsiva:** desde 360 px (celular) hasta escritorio; en PC usa menú lateral, en celular barra inferior.
- **Rendimiento:** pantalla de inicio en menos de 2 s ya instalada; importar un reporte de 40 páginas en menos de 10 s.
- **Seguridad:** reglas de Firestore por usuario; el SuperAdmin es el único que gestiona cuentas.
- **Respaldo:** exportación completa a Excel desde ajustes.

**Advertencias a decidir**

- Las Cloud Functions programadas exigen el plan Blaze de Firebase (pago por uso, con cuota gratuita amplia). Con dos usuarios el costo esperado es cero, pero pide registrar una tarjeta.
- En iPhone las notificaciones solo funcionan con la PWA instalada en la pantalla de inicio (iOS 16.4 o superior).
- Si algún reporte llega escaneado como imagen y no como PDF de texto, hace falta OCR, que es más lento y menos preciso. El reporte de muestra parece de texto (Crystal Reports), pero hay que confirmarlo con el archivo real.

## 4. Experiencia de usuario

Al abrir Stocky, la persona ve en una sola pantalla qué tiene que hacer hoy y qué está en riesgo; todo lo demás queda a un toque.

**Entrada**

1. **Splash NelSystems** (1–1,5 s): logo NelSystems y el nombre Stocky sobre fondo oscuro, con una animación breve mientras carga la base local.
2. **Login** con correo y contraseña, opción "recordarme" y "olvidé mi contraseña" (la restablece el SuperAdmin). La sesión persiste: el login aparece solo la primera vez o tras cerrar sesión.
3. **Inicio (Hoy).**

**Pantalla Hoy, de arriba abajo**

1. Saludo, fecha y estado de sincronización.
2. Franja de alertas con contadores tocables: agotados, bajos, vencimientos, diferencias entre lotes y existencias de SIFA, riesgo de agotamiento, traslados pendientes, pedidos o envíos próximos, **entregas de preconteo sin recibir** y **consumos sin actualizar** (alerta A8).
3. **Tareas de hoy** con check grande (temperatura AM y PM, preconteo, envío del día), ordenadas por hora y prioridad.
4. **Pendientes de días anteriores**, cada uno con acciones rápidas: hecho, posponer, descartar.
5. **Próximos pedidos y envíos** (siguientes 7 días).
6. **Vencimientos críticos** (los 5 más urgentes).
7. Botón flotante **Chango IA** siempre visible, abajo a la derecha.

**Navegación**

| Celular (barra inferior) | PC (menú lateral) |
| --- | --- |
| Hoy | Hoy |
| Inventario (consolidado, vencimientos, riesgo, agotados, conteo físico, pedido al ALDI, pedido de Compras, desabastos, empaques, cuotas, tendencia de consumo, códigos marcados, ubicaciones) | Inventario, con las mismas subsecciones |
| Agenda (tareas, pedidos, envíos, calendario) | Agenda |
| Registros (preconteo, traslados, vencidos, dañados; la farmacia 772 solo ve lo que el 771 le habilite) | Registros |
| Más (reportes, importar, ajustes) | Reportes, Importar, Ajustes |

**Principios de experiencia**

- **Registrar en 3 toques o menos:** preconteo, dañado o traslado se crean desde un botón "+" con el producto buscado por código o nombre.
- **Buscador global** (lupa arriba): código o nombre, devuelve producto, existencia, lotes y ubicación.
- **Deshacer** en vez de pedir confirmación para acciones simples (check, posponer).
- **Gestos en celular:** deslizar a la derecha completa, a la izquierda pospone.
- **Estados vacíos útiles:** si no hay reporte cargado, la pantalla invita a importarlo.
- **Modo oscuro** por defecto, con claro disponible.

## 5. Módulos funcionales

Los módulos, alimentados por un mismo consolidado por código; cada requisito lleva un identificador para seguirlo en el desarrollo.

### M1. Importación de reportes y catálogo

- **RF-1.1** Importar PDF de SIFA arrastrando el archivo (PC) o eligiéndolo (celular).
- **RF-1.2** Detectar el tipo de reporte por su encabezado, despacho 771 o 772, y sus columnas, aunque varíen. Reportes reconocidos: existencias de despacho (`Rpt_ExistenciasDespacho`), consumos de bodega (`Rpt_Bod0001`), existencias por lote (`Rpt_SIFA066`), vencimientos por lote (`Rpt_VenceBodega`) y productos en despacho (`RptSIFA032`).
- **RF-1.3** Reconocer códigos con formato X-XX-XX-XXXX o XXX-XX-XXXX (ejemplo: 110-16-0010).
- **RF-1.4** Convertir unidades según UD: CN = cientos (1.5 = 150 unidades); FC, TR, tubo, ampolla, frasco se guardan como unidad propia. Tabla de UD editable.
- **RF-1.5** Catálogo base: los códigos de aprendiendoCodigos. Un código nuevo en un reporte se agrega solo y se marca "nuevo".
- **RF-1.6** Vista previa antes de guardar: filas leídas, códigos nuevos, filas dudosas para revisar.
- **RF-1.7** Consolidado por código y por usuario: cuota, cuota mínima, existencia, lotes con vencimiento, consumo e historial de importaciones.
- **RF-1.9** Historial de ingresos por lote: cada vez que entra mercadería (normalmente el segundo sábado) se conserva, por producto, el lote, su vencimiento, la cantidad que ingresó y la fecha de ingreso. Los ingresos de meses anteriores no se borran al cargar un reporte nuevo: un producto puede tener varios lotes vivos de ingresos distintos, y el consumo se asigna primero a lo que vence antes. Cada ingreso nuevo se suma al historial, aunque el lote ya exista con otro ingreso.
- **RF-1.10** Elegir qué reporte se sube: *Detectar solo* (por defecto) o uno de los cinco de RF-1.2. Si la persona elige un tipo y el PDF es de otro, no se guarda nada y se le avisa; un PDF no reconocido nunca pasa.
- **RF-1.11** **Consumos de bodega:** trae el período («desde» y «hasta») y lo despachado, sin UD; la UD se toma de las existencias (ya importadas o incluidas en la misma carga, RF-1.13) y lo que no esté en ellas se muestra y no se guarda. Solo guarda consumos; cargar el mismo período lo reemplaza.
- **RF-1.12** **Existencias por lote** (preferido para lotes): número de lote completo. No se guarda si los lotes leídos no suman el total de cada producto o faltan productos. El mismo lote con el número recortado (reporte de vencimientos) o completo se reconoce como uno solo y conserva su historial.
- **RF-1.13** **Carga en un paso** (2026-12-01): se pueden elegir o arrastrar hasta 30 PDF a la vez (para subir la historia mes por mes); con uno solo el flujo no cambia. Hay una sola revisión (resumen y detalle desplegable de cada archivo, con opción de dejarlo fuera) y un solo «Guardar»: **lo que tenga un problema no se guarda y lo demás sí**, y al final se dice qué quedó fuera y por qué. Se guardan en orden existencias (de la más antigua a la más nueva), lotes y consumos; lotes y consumos se revisan contra las existencias de esa misma carga. De cada tipo de existencias se guarda el más reciente; de lotes, un solo reporte (existencias por lote antes que vencimientos); de consumos, uno por período. Guardar lotes exige confirmar que se revisaron los cambios.
- **RF-1.16** **Excel** (2026-12-05): existencias y consumos de bodega se pueden importar en `.xls` / `.xlsx`, con la misma revisión que el PDF.
- **RF-1.14** **Medicamentos agregados a mano** (2026-12-05): código, nombre y UD de lo que ningún reporte trae todavía; se puede elegir en traslados, preconteo, dañados, vencidos y agotados. Cuando un reporte lo trae, mandan los datos del reporte. Son de cada cuenta.
- **RF-1.15** **Categorías** (2026-12-05): Almacenable, Tránsito y Compras. De entrada, `111-…` es Compras y el resto Almacenable; se cambia a mano. Solo lo Almacenable entra al pedido al ALDI y a las cuotas; las alertas valen para las tres.
- **RF-1.8** Ciclo de reportes: el reporte de existencias con lotes y vencimientos se carga **cada tercer jueves del mes** (configurable). **15 días después** (o el siguiente día laborable) Stocky recuerda cargar un reporte de existencias para ajustar lo proyectado (RF-2.6). Los consumos se siguen cargando según su recordatorio propio.

### M2. Vencimientos

- **RF-2.1** Lista de lotes ordenada por urgencia, con código, descripción, lote, vencimiento, existencia del lote y días de cobertura.
- **RF-2.2** Alerta por rotación: el lote no se consumirá antes de vencer (regla A1, sección 6), con sugerencia de traslado.
- **RF-2.3** Alerta fija 3 meses antes del vencimiento (regla A2).
- **RF-2.4** Marcar un lote como gestionado (trasladado, consumido, dado de baja en SIFA) para que deje de alertar.
- **RF-2.6** Proyección por lote: entre un reporte de lotes y el siguiente, Stocky proyecta la cantidad disponible de cada lote restando el consumo diario promedio, consumiendo primero el lote que vence antes. Al cargar el reporte de existencias de los 15 días, la proyección se ajusta a la existencia real (la diferencia se descuenta de los lotes que vencen antes) y se reevalúa el riesgo de vencimiento (A1, A2) de cada producto con lo ya ajustado. El tercer jueves el reporte de lotes reemplaza la proyección por lo real.
- **RF-2.5** Registro de vencidos: lote que llegó a su fecha de vencimiento (o se dio de baja por vencido), con fecha, producto, lote, cantidad y observaciones. Se llena de dos formas: automáticamente desde el reporte de lotes y vencimientos (lote cuya fecha ya pasó y que aún tiene existencia) y a mano. Alimenta el resumen mensual de labores (sección «Vencidos»). El acta sigue haciéndose en SIFA. **Meta del módulo: cero vencidos**; este registro existe para medir cuándo la prevención (A1, A2) falló.

### M3. Riesgo de agotamiento, bajos y agotados

- **RF-3.1** Semáforo de riesgo por producto: crítico, riesgo, bajo (reglas A3 a A5).
- **RF-3.2** Lista de bajos (existencia menor que cuota mínima) como apoyo al pedido de bajos, exportable.
- **RF-3.3** Agotados detectados: cuota mayor que 0 y existencia 0 se proponen como agotados; el usuario confirma con un toque. Desde 2026-12-20 los que **sí rotan** (consumo mensual promedio mayor que 0, el de los últimos 6 meses cargados) van **primero**, de mayor a menor rotación y con «Rota X al mes»; hay un filtro «Que rotan». Vale para «Por confirmar» y «Activos»; sin consumos cargados el orden no cambia.
- **RF-3.4** Registro de agotado: fecha de agotamiento, fecha de ingreso (al reabastecerse se cierra solo con el siguiente reporte), observaciones. Además de confirmar los detectados, se puede **dar de alta a mano** (producto, fecha de agotamiento no futura y observación; no se permite si el producto ya tiene un agotado abierto).
- **RF-3.5** Reporte de agotados por semana, mes o período personalizado.
- **RF-3.6** **Códigos marcados** (2026-12-01): cualquier código se puede marcar como **reemplazado** (anotando, si se quiere, por cuál), **sin rotación** u **otro motivo** (con nota), desde Agotados, Inventario o la lista «Códigos marcados»; se edita y se quita, con Deshacer. Marcar no borra nada.
- **RF-3.7** Un código marcado **no cuenta en ninguna alerta ni sugerencia**: agotados (incluidos los registros ya guardados, que solo se ocultan), bajos, riesgo, pedido al ALDI, cuotas, Chango y sus reportes. Sigue en el inventario con etiqueta, en Vencimientos, en el conteo físico y en Tendencia. El consumo del código reemplazado no se suma al nuevo.
- **RF-3.8** Si un código marcado **reaparece** (existencia mayor que 0, o consumo en un período de hasta 45 días o iniciado después de marcarlo), se avisa en Hoy y en la lista, y sigue marcado hasta que la persona decida. En Agotados el aviso considera la existencia.

### M4. Agenda de pedidos

- **RF-4.1** Tipos de pedido precargados: EBAIS (C, V, R, Z), sueros, rayos X, odontología, laboratorio, vacunas, psicotrópicos y estupefacientes, bajos, semanal 772.
- **RF-4.2** El usuario agrega, edita o pausa tipos y define periodicidad (semanal, quincenal, mensual, día del mes, día de la semana o N días antes del ingreso del segundo sábado) y anticipación del aviso.
- **RF-4.3** Cada pedido genera una tarea "Poner en trámite" con estados: pendiente, en trámite, enviado. No maneja cantidades.

### M5. Envíos a puestos (solo 771)

- **RF-5.1** Calendario de envíos por puesto (configurable): R lunes y último jueves del mes, C martes, V y Z miércoles.
- **RF-5.2** Recordatorio 2 días antes ("Preparar envío a C, sale el martes") y check el día del envío.

### M6. Ubicaciones (solo 771)

- **RF-6.1** Mapa del almacén: espacios físicos fijos (estante de madera espacio N, tarima N fila N, sobre tarima N) dibujados como cuadrícula tocable.
- **RF-6.2** Cada espacio tiene un QR imprimible (hoja de etiquetas desde la app).
- **RF-6.3** Asignar contenido: escanear el QR del espacio, luego buscar o escanear productos y confirmar. Un producto puede estar en varios espacios.
- **RF-6.4** Sesión "Reubicación del mes" tras el ingreso del segundo sábado: lista de productos del ingreso, barra de avance de ubicados y recordatorio hasta completarla.
- **RF-6.5** Estantería con lugar fijo por producto; tarimas con contenido dinámico, cambiable cada mes o semana.
- **RF-6.6** Historial de ubicaciones con fecha; el buscador muestra la ubicación actual.
- **RF-6.7** Ubicación en texto libre (disponible antes del mapa con QR): la persona registra, por producto, el lugar como lo dice («Mueble de madera espacio 8», «Tarima 3 fila 4»). Un producto puede tener **varias ubicaciones vigentes a la vez**. Una ubicación sigue vigente (`hasta` vacío) hasta que el producto se mueva o se retire, así que **lo que no cambia se conserva sin volver a escribirlo**. Hay un formulario manual que funciona sin conexión.
- **RF-6.8** Actualización mensual: tras el ingreso del segundo sábado, «Reubicación del mes» (RF-6.4) muestra qué ubicaciones siguen vigentes y cuáles conviene confirmar o cambiar (por ejemplo, las que no se han confirmado en el mes). Cada ubicación guarda la fecha en que se confirmó por última vez.
- **RF-6.9** Chango IA registra ubicaciones: la persona le escribe o dicta una lista («Mueble de madera espacio 8 Aripiprazol, tarima 9 tercera fila Protón…»); Chango la convierte en una tabla de **propuestas** (producto del catálogo, ubicación) que la persona revisa y **confirma antes de guardar**. Empareja los nombres con el catálogo, corrige errores de escritura y, ante un nombre ambiguo, pregunta cuál es; nunca adivina. Lo que se guarda lo escribe la app con la sesión de la persona (no la Function). Es la primera acción de Chango IA (§8).

### M7. Tareas y agenda diaria

- **RF-7.1** Tareas únicas y recurrentes (diaria, días específicos, semanal, mensual, segundo sábado), con hora, prioridad (alta, media, baja) y notas.
- **RF-7.2** Precargadas: temperatura AM y PM (solo check), carga del reporte de lotes el tercer jueves y de existencias 15 días después, preconteo L-Mi-J-V, revisión diaria de traslados pendientes.
- **RF-7.3** Estados: pendiente, hecha, pospuesta (con nueva fecha), descartada (con motivo opcional).
- **RF-7.4** Lo no hecho pasa automáticamente a "pendientes de días anteriores".
- **RF-7.5** Vista calendario (día, semana, mes) con tareas, pedidos, envíos e ingresos.

### M8. Preconteo con damas voluntarias

- **RF-8.1** Registro por entrega (lunes, miércoles, jueves, viernes): fecha, producto, cantidad de cajas cerradas y unidades, presentación del preconteo (30, 60, 90 u otra indicada).
- **RF-8.2** Recepción: confirmar que volvió la totalidad precontada (o anotar diferencia).
- **RF-8.3** Totales mensuales por producto y presentación para el resumen de labores.
- **RF-8.4** Recordatorio de entregas sin recibir: contador **«Entregas sin recibir»** en Hoy (solo 771), con la antigüedad de la más vieja, y **aviso push** a las 7:00 de cada día laborable mientras haya entregas de días anteriores sin recibir (2026-12-01; antes era solo el contador).
- **RF-8.5** Editar una entrega ya guardada (con Deshacer); lo ya recibido no se toca.

### M9. Traslados

- **RF-9.1** Registro con número de orden SAP (empieza con 50000), tipo (envío o recepción), unidad de origen o destino (hospital, área de salud u otra), productos y cantidades.
- **RF-9.2** Estados: pendiente por llegar, recibido, enviado.
- **RF-9.3** Checklist de trámite (solo 771): registrado en SAP, aplicado en SIFA.
- **RF-9.4** Revisión diaria de pendientes como tarea, con énfasis los martes (recolección de encomiendas).
- **RF-9.5** Recepción con cantidades distintas: al marcar una **recepción** como recibida se elige «Llegó todo» o se anota cuánto llegó de cada producto; la diferencia es *llegó − esperado*, con signo `-` si faltó. Los totales del resumen mensual cuentan lo realmente recibido y las recepciones con diferencia. Los envíos no cambian.
- **RF-9.6** Editar un traslado ya guardado (con Deshacer): no se toca el trámite SAP/SIFA y se conserva lo ya recibido; si cambia el tipo y el estado ya no corresponde, vuelve a pendiente.

### M10. Dañados

- **RF-10.1** Registro: fecha, producto, lote, cantidad, motivo (quebrado, derramado, otro) y foto opcional. El acta se hace en SIFA.
- **RF-10.2** Totales mensuales para el resumen de labores.
- **RF-10.3** Editar un dañado ya guardado (con Deshacer); la foto se conserva o se reemplaza.

### M11. Conteo físico contra SIFA (solo 771; fuera del PRD original, 2026-11-21)

La persona cuenta físicamente los productos y Stocky compara lo contado con la existencia que dice SIFA, señalando las diferencias. Se llega desde Inventario.

- **RF-11.1** Alcance: todos los productos o una lista elegida buscando por código o nombre. Se elige además contar **por producto** o **por lote** (RF-11.8). (El filtro por ubicación llegará con M6.)
- **RF-11.2** **Foto de SIFA:** al iniciar se congela la existencia y la fecha de su reporte; importar otro reporte después no cambia un conteo ya iniciado.
- **RF-11.3** Captura en **unidades sueltas** (`20000`); Stocky la muestra en la UD del producto (`= 200 CN`, con decimales). Internamente todo va en unidades base.
- **RF-11.4** **Diferencia = contado − SIFA**, en la UD del producto: signo `-` si falta, `+` si sobra, `0` si coincide. Un producto sin contar no tiene diferencia (no cuenta como 0).
- **RF-11.5** Un producto contado que **no está en SIFA** se agrega con código, nombre y UD, con SIFA = 0 (todo lo contado sobra) y queda marcado.
- **RF-11.6** Las filas con diferencia van en **gris** (pantalla, PDF y Excel) con la diferencia en negrita; filtros «con diferencias» y «sin contar»; observación por producto.
- **RF-11.7** Funciona sin conexión. Exporta a PDF y Excel con Código, Descripción, UD, SIFA, Contado, Diferencia y Observación, encabezado con usuario, unidad, fecha del conteo y fecha del reporte de SIFA, y resumen al pie (contados, con diferencia, faltantes, sobrantes). Por lote se agregan las columnas Lote y Vence.
- **RF-11.10** Al guardar una cantidad contada nueva con una búsqueda escrita, el **buscador se limpia** y el cursor vuelve a él (si no se pasó a otro campo), listo para el siguiente producto (2026-12-20).
- **RF-11.9** Desde el conteo se puede registrar el empaque del producto (M16).
- **RF-11.8** **Por lote** (2026-12-01): la foto congela cada lote con existencia de la última carga de lotes (también vencidos y gestionados) y la fecha de esa carga; un producto sin lotes se cuenta en un renglón con su existencia total. La diferencia es por renglón; el total del producto se muestra cuando todos sus renglones están contados. Un lote hallado que no está en SIFA se agrega con número y vencimiento, con SIFA = 0, y queda marcado. Si las existencias y los lotes son de fechas distintas, se avisa al iniciar.

### M12. Pedido al ALDI (solo 771; fuera del PRD original, 2026-11-21)

Propuesta para reponer las existencias del 771 con el ALDI, cada mes o cada tantos días. **Es una propuesta:** la persona la revisa y ajusta, y el pedido se tramita en SIFA/SAP (Stocky no escribe en ellos). Se llega desde Inventario.

- **RF-12.1** Parámetros (2026-12-13): **colchón** de **3, 5 o 7 días** (7 por defecto) y pedido **mensual** o **doble**. Ya no hay factor, período ni factor por producto en la pantalla.
- **RF-12.2** **Por cobertura** (2026-12-13, reemplaza al método del libro «Pedido» del 2026-12-05): **a pedir = consumo diario × (días hasta el ingreso + colchón) − existencia − en camino**, hacia arriba a la UD entera y **sin redondear a caja** (el ALDI lo hace). El consumo diario es el promedio mensual de los **últimos 3 meses** cargados ÷ 30. Los días hasta el ingreso son los naturales desde hoy hasta el segundo sábado del mes siguiente al ingreso que recibirá el pedido (**doble:** un mes más adelante). Todos los productos llevan la misma fórmula. Con los datos del 3/12 deja la cobertura al recibir cerca de 1,2 meses (el método anterior, cerca de 2). **La cuota no es tope:** la línea se marca «pasa la cuota» cuando el objetivo la supera. Un producto sin cuota que se consume también entra.
- **RF-12.3** Sin consumo y con existencia: no se pide. **En 0, con cuota y sin consumo:** hasta la cuota, **marcado para revisar**. En desabasto: M15.
- **RF-12.4** Una **lista desplegable** muestra lo que no entró y por qué (desabasto sin cuota, ya cubierto con su cantidad en 0 o negativa, sin consumo, sin cuota ni consumo, sin movimiento, sin existencia en el reporte). En PDF y Excel se puede incluir lo que no hay que pedir.
- **RF-12.5** Cada cantidad se puede **ajustar a mano** (entero; 0 saca la línea) conservando lo sugerido; cambiar el colchón o pasar de mensual a doble descarta los ajustes.
- **RF-12.6** **Historial** de pedidos guardados; no se editan, se exportan o se borran con Deshacer. Exporta a PDF y Excel.
- **RF-12.7** *(Reemplazado por M17.)*
- **RF-12.8** **No llega al próximo ingreso:** se avisa, por urgencia, cada producto cuya existencia no cubre el consumo hasta el ingreso, también si no va en el pedido. El aviso no cambia cantidades.
- **RF-12.9** **En camino:** se restan los traslados de recepción pendientes; la pantalla muestra qué órdenes se descontaron.
- **RF-12.10** *(Retirado el 2026-12-13.)* El factor por producto desaparece: todos los productos llevan la misma fórmula, y el pedido doble se aplica a todos.
- **RF-12.11** **Cuándo se hace:** de 15 a 9 días naturales antes del segundo sábado del ingreso, con recordatorio opcional en la agenda.
- **RF-12.12** Solo entran los productos **Almacenables** y no marcados.

### M13. Tendencia de consumo (solo 771; fase 5, 2026-12-01)

Qué productos se consumen más o menos que antes. Se llega desde Inventario. **Solo informa:** no cambia el riesgo, el pedido al ALDI ni las cuotas (M17 mira la historia por su cuenta).

- **RF-13.1** Está pensada para subir **un reporte de consumos de bodega por mes**; un reporte largo anterior sirve de base.
- **RF-13.2** Compara el período **más reciente** con el **promedio de todos los anteriores** (ponderado por días), llevado a un mes de 30,4 días.
- **RF-13.3** Ningún día se cuenta dos veces (igual que en el consumo promedio, §6): se toman primero los períodos cortos y de un reporte largo que los contiene se usa lo que sobra (su consumo menos el de ellos, sin negativos). No se usan los períodos de menos de 14 días ni los que se cruzan a medias; la pantalla dice cuáles compara y cuáles no.
- **RF-13.4** Grupos: sube, baja, estable, nuevo consumo y sin movimiento, con diferencia de 20 % (o 50 %). Se pueden ocultar los productos de menos de 1 UD al mes (activado por defecto) y ver solo medicamentos. Se marca el producto en 0 (su consumo puede verse menor).
- **RF-13.5** Con un solo período (por ejemplo, el reporte de 6 meses) muestra la **línea base**: el consumo medio mensual de cada producto, con búsqueda y filtros; la tendencia aparece al cargar un período nuevo. Exporta a PDF y Excel, también la línea base.

### M14. Pedido de Compras y Tránsito (solo 771; 2026-12-05)

- **RF-14.1** La misma fórmula por cobertura, desabastos, en camino y empaques que M12, con el colchón de 3, 5 o 7 días. En lugar de mensual/doble y del calendario del ALDI, la persona escribe los **días que tarda en llegar** el producto (1 a 90) y los **días que debe cubrir después** (1 a 180), porque cada proveedor es distinto.
- **RF-14.2** Grupo Compras, Tránsito o ambos; todo el grupo o los productos que la persona marque (la selección no se guarda).
- **RF-14.3** Reporte e historial propios. Sin ventana de fechas ni aviso de ingreso, que son del ALDI.

### M15. Control de desabastos (solo 771; 2026-12-05)

- **RF-15.1** La persona marca el producto que no se está surtiendo (con cuota a mano opcional y nota); queda historial.
- **RF-15.2** Mientras esté marcado, el pedido usa la **cuota** (a mano o la de SIFA) como consumo mensual en la fórmula por cobertura: cuota ÷ 30 × (días + colchón) − existencia − en camino. Sin cuota no se calcula.
- **RF-15.3** La marca no se quita sola: ante una entrada (reporte posterior con existencia o traslado recibido) se **pregunta** si se levanta; hay aviso en Hoy.
- **RF-15.4** Desde ahí se puede marcar el código como fuera de rotación (RF-3.6).

### M16. Empaques (2026-12-05; tomado del proyecto «Cajas»)

- **RF-16.1** Por producto, unidades sueltas por caja pequeña (secundario) y por caja grande (terciario); una o ambas.
- **RF-16.2** Se registra en Inventario → Empaques (pendientes y registrados), en el conteo y en el pedido. Se puede importar un archivo sin pisar lo registrado.
- **RF-16.3** El pedido y las cuotas muestran las **cajas aproximadas**; no redondean.

### M17. Cuotas sugeridas (solo 771; 2026-12-05)

- **RF-17.1** Parámetros: período (mensual, quincenal, semanal u otro), margen (1,35 por defecto), meses de recetas pendientes (1 por defecto) y mes que se quiere cubrir.
- **RF-17.2** Cuota = consumo esperado × días ÷ 30 × margen + (en 0 o en desabasto) consumo esperado × meses pendientes.
- **RF-17.3** Consumo esperado, mes a mes: mínimo 3 meses; picos topados en 1,5 × mediana; sin los meses en desabasto; desde 6, la tendencia si cambia 20 % o más; desde 12 meses reales, la época del año.
- **RF-17.4** **Temporadas** escritas por la persona (nombre, meses, % y productos o todos) reemplazan el ajuste automático.
- **RF-17.5** Muestra la cuota de SIFA como referencia, por qué y con qué confianza. En 0 no sugiere bajar. Solo Almacenables no marcados. Exporta a PDF y Excel.

### M18. Pedido enviado al ALDI (solo 771; 2026-12-05)

- **RF-18.1** Importar los PDF del pedido enviado (ordinario, psicotrópicos, estupefacientes); varios archivos del mismo mes se suman. Un archivo con filas ilegibles no se usa.
- **RF-18.2** Comparar con la propuesta de Stocky congelada al importar; se puede **recalcular** con lo cargado.
- **RF-18.5** Al **extra pedido** solo va lo que faltará antes de que llegue el pedido siguiente: consumo hasta ese ingreso − existencia − en camino − pedido. Por urgencia, con PDF y Excel.
- **RF-18.6** Avisar si las existencias son anteriores al pedido o el consumo sale de un reporte de más de 120 días.
- **RF-18.3** No se guarda la cuota de ese sistema; solo si la cantidad quedó topada.
- **RF-18.4** *(Hecho como M20, 2026-12-13)* Importar la factura de lo que sí se envió y alertar lo que no viene.

### M19. Pedido semanal de la 772 (2026-12-05)

- **RF-19.1** Grupos alternos por semana (comprimidos y cremas; líquidos e inyectables), día miércoles; con feriado la persona mueve la fecha.
- **RF-19.2** A pedir = consumo diario × (15 días + colchón) − existencia − en camino, hacia arriba a la UD entera. El colchón es de **0 (sin colchón), 1, 2 o 3 días** a elegir (desde 2026-12-13; antes, un factor). La cuota no es tope.
- **RF-19.3** 100 % personalizable: agregar, quitar y cambiar cualquier línea; corregir el grupo de un producto.
- **RF-19.4** Avisar si lo que hay podría vencer sin gastarse. Historial y PDF/Excel.
- **RF-19.5** Al importar «Productos en despacho» se pide desde qué día cuenta el consumo.

### M20. Factura del ALDI y memorando (solo 771; 2026-12-13)

- **RF-20.1** Inventario → Factura del ALDI: se importa el PDF de la factura de despacho (varias facturas por archivo, también varios archivos). Se lee en el dispositivo y **no se guarda**.
- **RF-20.2** Por producto: código, UD, **cantidad solicitada y despachada**, condición de despacho (`6-0` cero abastecimiento, `2` empaque del fabricante…) y sus **lotes con cantidad y fecha de vencimiento**. Un producto repetido en dos facturas suma.
- **RF-20.3** Pantalla: **Pedidos** (productos de la factura), **Recibidos** (con cantidad) e **Ingresaron en 0**; lista de lo que ingresó (buscable, con lotes y vencimientos) y lista de lo que ingresó en 0. Avisa de líneas que no pudo leer, de productos con cantidad sin lotes y de lotes que no suman lo despachado.
- **RF-20.4** **Memorando** (PDF y Excel): totales de productos pedidos, recibidos e ingresados en 0, y el detalle **solo de los que ingresaron en 0** (código, descripción, UD, solicitada, despachada y causa). Lo elabora Stocky; se verifica contra el reporte de SIFA (`SP09RE08`).
- **RF-20.5** No cambia existencias, lotes ni vencimientos: es lectura y reporte (Stocky no escribe en SIFA).

### M21. Indicador de abastecimiento en Hoy (2026-12-20)

- **RF-21.1** Tarjeta **Abastecimiento** al inicio de Hoy (771 y 772): promedio de `existencia ÷ cuota` de los productos con cuota, cada uno con **tope de 100 %**, según el último reporte de existencias. Los productos sin cuota y los marcados (que ya no rotan) no cuentan.
- **RF-21.2** Desglose en cuatro niveles: **en 0**, **bajo la cuota mínima**, **entre la mínima y la cuota**, **en la cuota o sobre ella**; con barra y conteos.
- **RF-21.3** Cambio en puntos contra el reporte de existencias anterior. Cada importación de existencias guarda una foto compacta (código → porcentaje y nivel) en su documento de `importaciones`; los reportes cargados antes del indicador no la traen y la comparación aparece desde la segunda carga.
- **RF-21.4** Es una referencia de gestión: no cambia cuotas ni calcula pedidos.

### M23. Consistencia entre reportes (2026-12-20)

- **RF-23.1** Al importar existencias del 771, la vista previa avisa de los productos que **bajaron más de 3 veces** lo que explica su consumo mensual en los días transcurridos desde las existencias guardadas (ej. una baja de 600 CN en 6 días con un consumo de 300 CN al mes). Muestra antes, ahora, lo bajado y lo esperado, en la UD del producto.
- **RF-23.2** Solo se evalúan los productos con consumo y con existencia en ambos reportes; las subidas (ingresos) no cuentan. Es un **aviso**: no bloquea ni cambia lo que se guarda. Puede ser una salida sin registrar, un traslado, un daño o un error de unidad.

### M22. Exceso de existencia (solo 771; 2026-12-20)

- **RF-22.1** Inventario → Exceso de existencia: productos con **3, 6 o 12 meses o más** de existencia (existencia ÷ consumo mensual promedio, el de los últimos 6 meses cargados), de más a menos meses, con cuántos hay en cada umbral y búsqueda por código o nombre.
- **RF-22.2** Cada producto muestra lo que hay, lo que gasta al mes, los meses de existencia y **cuánto pasa** del umbral elegido (por defecto 6 meses).
- **RF-22.3** Si el producto tiene un lote que no se gastará antes de vencer (alerta A1), se señala con enlace a Vencimientos.
- **RF-22.4** No cuentan los códigos marcados ni los productos sin consumo (sin consumo no se puede saber si sobra). Es una referencia para decidir qué dejar de pedir o mover: no cambia cuotas ni pedidos.

- **RF-19.6** La 772 corrige número de lote y vencimiento; la corrección se conserva al reimportar y se avisa la diferencia.

## 6. Reglas de alertas y notificaciones

Todas las alertas salen de dos números por producto: el consumo diario promedio y los días que alcanza la existencia. Los umbrales son editables en ajustes.

**Cálculos base**

- Consumo diario promedio = consumo de los **últimos 6 meses cargados** (183 días) ÷ los días hábiles de ese tiempo. El período de cada carga es el que declara el reporte de consumos de bodega; en «Productos en despacho», el mes en curso hasta la fecha del reporte.
- **Ningún día cuenta dos veces** (2026-12-01): si las cargas se traslapan, se toman primero los períodos cortos y de uno largo se usa lo que sobra (si se cruzan a medias, sus días libres, suponiendo consumo parejo). Todos los días pesan igual. El tramo más antiguo entra solo en la parte que cabe en los 6 meses. Un período sin salida cuenta como 0 desde la primera vez que el producto aparece.
- El consumo mensual (cuotas) es el mismo promedio llevado a un mes de 30,4 días.
- Días de cobertura = existencia en unidades ÷ consumo diario promedio.
- Días al próximo ingreso = días hasta el segundo sábado del mes siguiente (o del actual si aún no pasó).
- Sin consumo registrado: no se calcula riesgo por rotación y la alerta lo indica ("sin datos de consumo").

| Regla | Condición | Nivel | Acción sugerida |
| --- | --- | --- | --- |
| A1 Vencimiento por rotación | Cobertura del lote (consumiendo lotes en orden de vencimiento) mayor que días para vencer | Alta | Trasladar el excedente a otra unidad o priorizar su despacho |
| A2 Vencimiento fijo | Faltan 90 días o menos para vencer | Media; alta a 30 días | Revisar y decidir |
| A3 Agotamiento crítico | Cobertura menor que días al próximo ingreso | Crítica | Gestionar pedido extraordinario o traslado |
| A4 Riesgo de agotamiento | Cobertura menor que días al próximo ingreso + 7 | Alta | Vigilar, considerar en pedido de bajos |
| A5 Bajo cuota mínima | Existencia menor que cuota mínima | Media | Incluir en lista de bajos |
| A6 Agotado detectado | Cuota mayor que 0 y existencia 0 (los códigos marcados no cuentan en ninguna alerta, RF-3.7) | Crítica | Confirmar agotado o marcar el código |
| A7 Traslado pendiente | Traslado sin recibir | Diario | Revisar en la tarea diaria |
| A8 Reporte desactualizado | Más de 8 días (calendario) sin cargar consumos | Media | Cargar reporte (contador en Hoy; sin aviso push) |

**Notificaciones push**

| Cuándo | Contenido |
| --- | --- |
| 7:00 a. m., días laborales | Resumen del día: tareas de hoy, pendientes anteriores, alertas críticas, envíos y pedidos próximos |
| 12:00 m. d., días laborales | Lo que falta de hoy + temperatura PM |
| A la hora de cada tarea con hora | Recordatorio individual |
| 2 días antes de cada envío | Preparar envío al puesto |
| Según anticipación de cada pedido | Poner en trámite el pedido |
| Tercer jueves del mes, 7:00 a. m. | Cargar el reporte de existencias con lotes y vencimientos |
| 15 días después, 7:00 a. m. | Cargar reporte de existencias para ajustar la proyección de lotes |
| Lunes tras el ingreso | Completar la reubicación del mes |
| 7:00 a. m., días laborales (solo 771) | Entregas de preconteo de días anteriores sin recibir |
| 7:00 a. m., días laborales (solo 771) | Diferencias entre lotes y existencias de la misma fecha, solo si un producto empieza a no cuadrar |

No se envían avisos fuera del calendario laboral; cada tipo se puede silenciar en ajustes.

## 7. Reportes

El reporte estrella es el Resumen mensual de labores en PDF; los demás salen en PDF y Excel por el período que se elija. Encabezado de todos: logo Stocky by NelSystems, nombre del usuario, unidad (771 o 772) y período.

| Reporte | Período | Formato | Contenido |
| --- | --- | --- | --- |
| Resumen mensual de labores | Mes | PDF (y Excel con el detalle) | Secciones a elegir por el usuario (ver abajo): tareas hechas, pospuestas y descartadas; preconteo por producto y presentación; traslados enviados, recibidos y pendientes con orden SAP; dañados; vencidos; agotados del mes; envíos a puestos; pedidos tramitados |
| Tareas | Semana o mes | PDF y Excel | Cumplimiento por tarea y por día, incluida temperatura AM y PM |
| Agotados | Semana, mes o personalizado | PDF y Excel | Producto, fecha de agotamiento, fecha de ingreso, días agotado |
| Vencimientos | Al día | PDF y Excel | Lotes en alerta A1 y A2 con acción tomada |
| Bajos y riesgo | Al día | PDF y Excel | Productos en A3, A4 y A5 |
| Ubicaciones | Al día | PDF | Mapa y contenido por espacio, para imprimir y pegar |
| Conteo físico | Al día (por conteo) | PDF y Excel | Código, descripción, UD, SIFA, contado, diferencia y observación (por lote, también lote y vencimiento); filas con diferencia en gris |
| Cuotas sugeridas | Al día | PDF y Excel | Código, descripción, UD, cuota SIFA, consumo esperado al mes, cuota sugerida, cambio, grupo, confianza y por qué |
| Tendencia de consumo | Último período contra los anteriores | PDF y Excel | Código, descripción, UD, consumo al mes antes y reciente, cambio, grupo y nota |
| Pedido al ALDI y de Compras | Al día (por pedido) | PDF y Excel | Código, descripción, UD, cuota, existencia, consumo del período, proyección, objetivo, a pedir, cajas aproximadas y nota (urgente, para revisar, desabasto, sin cuota, pasa la cuota); opcionalmente lo que no hay que pedir (0 o negativo); filas en gris las que hay que revisar |

El resumen mensual se genera solo el último día hábil del mes y queda listo para descargar; Chango IA puede añadirle una nota de análisis opcional.

**Contenido elegible (RF-7.6).** Antes de generar el resumen mensual, el usuario elige qué secciones incluir con casillas: Tareas, Preconteo, Traslados, Dañados, Vencidos, Agotados, Envíos a puestos y Pedidos tramitados. Reglas:

- Todas vienen marcadas por defecto; la última elección se recuerda por usuario.
- Cada sección va en su propia página o bloque, con totales y detalle; una sección sin registros en el mes se muestra como «Sin registros» (no se omite en silencio) o se puede desmarcar.
- La misma selección vale para el PDF y para el Excel (una hoja por sección).
- El resumen automático del último día hábil usa la selección guardada.
- Las secciones de módulos que el usuario no tiene habilitados (p. ej. el 772) no aparecen.

**Entrega del archivo.** Los reportes se generan en el dispositivo. Al terminar quedan en pantalla **Guardar / Compartir** (menú del sistema, donde el navegador lo permita), **Abrir** y **Descargar**; en computadora además se descarga solo. (En Safari de iPhone una descarga que no sale de un toque directo se ignora, por eso los botones.)

## 8. Chango IA

Chango IA consulta, analiza y sugiere usando solo los datos cargados en Stocky. Además puede **proponer** algunas acciones; nunca guarda nada sin que la persona lo confirme.

**Acceso.** Botón flotante en todas las pantallas; abre un panel de chat (hoja inferior en celular, panel lateral en PC) con sugerencias rápidas.

**Ejemplos de uso**

- "¿Dónde está la amoxicilina 500?" → ubicación actual y existencia.
- "¿Qué se me vence en los próximos 3 meses?" → lista con lotes y cobertura.
- "¿Qué productos están en riesgo de agotarse antes del ingreso?" → críticos y en riesgo.
- "¿Cuándo toca el pedido al ALDI y qué pedí la última vez?" → ventana y último pedido guardado (solo 771).
- "¿Qué pedidos y envíos tocan esta semana?" → agenda con lo atrasado, lo de hoy y lo próximo.
- "Resume mi mes" → análisis del resumen de labores.
- "¿Qué podría mejorar?" → patrones (tareas que siempre se posponen, productos que se agotan cada mes, lotes que suelen vencerse).

**Reglas de comportamiento**

- Responde solo con datos de Stocky; si no los tiene, lo dice ("no hay consumo cargado para ese producto").
- Cita la fuente interna: fecha del reporte o del registro.
- Sugiere, no decide: las recomendaciones se presentan como criterio para el usuario.
- Sin datos de pacientes en el contexto enviado.

**Funcionamiento.** La app arma un contexto compacto (alertas, consolidado resumido, tareas, registros del período) y lo envía a una Cloud Function que llama a Gemini. El contexto incluye la agenda de pedidos y envíos de los módulos habilitados y tiene un tope de tamaño: si no cabe, se acortan las listas sin perder secciones.

**Historial (2026-11-22).** El panel muestra las últimas 100 consultas, agrupadas por día, con su respuesta y «Preguntar de nuevo». Es de solo lectura; cada consulta se borra sola a los 90 días (política TTL de Firestore).

**Cuota gratuita.** La función prueba primero Gemini Flash y, si se agota la cuota, pasa a Flash-Lite. Si ambas se agotan, Chango IA avisa que vuelve mañana y el resto de la app sigue igual. Se usa una sola API key; múltiples cuentas para multiplicar la cuota violan los términos de Google.

**Privacidad.** En el plan gratuito Google puede usar los datos enviados para mejorar sus productos; como solo viajan datos de medicamentos y operación, se considera aceptable.

**Primera acción: ubicaciones.** Chango IA propone ubicaciones a partir de una lista escrita y la persona las confirma antes de guardarlas (RF-6.9). Al preguntar «¿dónde está X?» responde con la ubicación vigente y la fecha en que se confirmó; si hay varias, las lista todas; si no hay, dice que no la tiene. El contexto de Chango incluirá las ubicaciones vigentes.

**Acciones por voz o texto (fase 5, 2026-12-01).** Chango prepara: crear una tarea (una vez, diaria, semanal o mensual), marcar como hecha una tarea de hoy o atrasada, registrar un dañado y registrar una entrega de preconteo, solo en los módulos habilitados de la cuenta.

- La función pide al modelo la acción, la valida y devuelve una propuesta; no escribe el registro. La app muestra una tarjeta editable y guarda al confirmar, con las mismas validaciones y reglas de cada pantalla, con Deshacer.
- Si falta un dato obligatorio, Chango lo pregunta. Si varios productos o tareas coinciden, la persona elige; un producto que no está en las existencias no se registra desde Chango.
- Un dañado se entiende en unidades sueltas y un preconteo en la UD del producto, salvo que se diga otra cosa; la tarjeta muestra la conversión.
- Voz: botón de micrófono con el reconocimiento del navegador (español de Costa Rica); el texto queda en el campo para revisarlo. Donde no exista, se usa el micrófono del teclado. El audio lo procesa el proveedor del navegador: no se dictan datos de pacientes.
- Cada pedido cuenta en el tope diario de preguntas.

## 9. Modelo de datos

Firestore con un catálogo compartido y todo lo demás colgando de cada usuario, lo que hace simples las reglas de seguridad y el aislamiento 771/772.

| Colección | Ruta | Campos principales |
| --- | --- | --- |
| Catálogo | `catalogo/{codigo}` | descripcion, ud, factorUnidad, nuevo, creadoEn |
| Usuarios | `usuarios/{uid}` | nombre, unidad (771/772), modulosHabilitados, ajustes (umbrales, horarios, feriados, factoresAldi, codigosMarcados: código → motivo, reemplazo, nota, fecha; categorias; productosPropios: código → descripcion, ud; empaques: código → menor, mayor; temporadas) |
| Importaciones | `usuarios/{uid}/importaciones/{id}` | tipoReporte, fechaReporte, archivo, filas, codigosNuevos |
| Existencias | `usuarios/{uid}/existencias/{codigo}` | cuota, cuotaMinima, existencia, consumoDiario, cobertura, nivelRiesgo, actualizadoEn |
| Lotes | `usuarios/{uid}/lotes/{id}` | codigo, lote, vence, cantidad (existencia actual del lote), cantidadIngresada, fechaIngreso, coberturaLote, estado (activo, gestionado, vencido) |
| Consumos | `usuarios/{uid}/consumos/{id}` | codigo, desde (opcional), periodo (último día), cantidad (unidades base), importacionId |
| Agotados | `usuarios/{uid}/agotados/{id}` | codigo, fechaAgotado, fechaIngreso, origen (detectado o manual), notas |
| Espacios | `usuarios/{uid}/espacios/{id}` | tipo (estante, tarima, sobre tarima), nombre, fila, posicionMapa, qr |
| Ubicaciones | `usuarios/{uid}/ubicaciones/{id}` | codigo, lugar (texto libre) o espacioId (cuando exista el mapa), desde, hasta (vacío = vigente), confirmadaEn |
| Tareas | `usuarios/{uid}/tareas/{id}` | titulo, tipo, recurrencia, hora, prioridad, estado, fechaObjetivo, notas, motivoDescarte |
| Pedidos (tipos) | `usuarios/{uid}/tiposPedido/{id}` | nombre, periodicidad, anticipacion, activo |
| Envíos (puestos) | `usuarios/{uid}/puestos/{id}` | nombre (C, Z, V, R), diaEnvio, anticipacion |
| Preconteo | `usuarios/{uid}/preconteos/{id}` | fecha, codigo, cajas, unidades, presentacion, recibidoCompleto, diferencia |
| Traslados | `usuarios/{uid}/traslados/{id}` | ordenSAP, tipo, unidad, items [codigo, cantidad, recibida (opcional, solo recepciones)], estado, enSAP, enSIFA |
| Dañados | `usuarios/{uid}/danados/{id}` | fecha, codigo, lote, cantidad, motivo, fotoUrl |
| Chango IA | `usuarios/{uid}/changoIA/{id}` | pregunta, respuesta, modelo, fecha, expiraEn (la escribe solo la Function) |
| Conteos físicos | `usuarios/{uid}/conteos/{id}` y `.../lineas/{codigo}` | fecha, fechaReporteSifa, alcance, modo (producto o lote), fechaReporteLotes, **foto** de SIFA congelada (código o id de lote → descripcion, ud, sifa y, por lote, codigo, lote, vence); cada línea: contado (unidades base), observacion, fueraDeSifa y, por lote, lote y vence. Solo 771; la foto no se edita |
| Estado de avisos | `usuarios/{uid}/avisosEstado/diferenciasLotes` | codigos ya avisados, actualizadoEn (solo la Function) |
| Pedidos al ALDI | `usuarios/{uid}/pedidosAldi/{id}` | fecha, fechaReporteSifa, factor, dias, lineas [codigo, descripcion, ud, cuota, existencia, consumo, objetivo, criterio, calculada, cantidad; opcionales: antesDelIngreso, enCamino, factorPropio, colchon, sobreCuota], metodo (3 = por cobertura, el actual; 2 = método del libro, solo pedidos antiguos), cobertura {diasHastaIngreso, colchon, doble?; en Compras: diasEntrega, diasCiclo}. Solo 771; no se edita |
| Pedidos de Compras | `usuarios/{uid}/pedidosCompras/{id}` | igual que los pedidos al ALDI |
| Desabastos | `usuarios/{uid}/desabastos/{id}` | codigo, desde, hasta (vacío = marcado), cuota (a mano), nota, revisado. Solo 771 |

Los campos calculados (cobertura, nivelRiesgo) se recalculan en cada importación, para que la pantalla Hoy cargue sin hacer cálculos.

## 10. Guía visual

Modo oscuro inmersivo por defecto, con el color reservado para lo urgente: si algo brilla, requiere atención.

| Elemento | Propuesta |
| --- | --- |
| Fondo | Azul noche casi negro (#0B1220) con superficies elevadas (#121A2B, #1A2438) |
| Acento de marca | Turquesa farmacéutico (#2DD4BF) para botones principales y Chango IA |
| Crítico | Rojo coral (#F87171) |
| Riesgo | Ámbar (#FBBF24) |
| Bajo / informativo | Amarillo suave (#FDE68A) y azul (#60A5FA) |
| Correcto / hecho | Verde (#34D399) |
| Texto | Blanco hueso (#E5E7EB) y gris (#94A3B8) para secundario |
| Tipografía | Inter para interfaz; JetBrains Mono para códigos de producto (110-16-0010) |
| Forma | Tarjetas con esquinas de 16 px, efecto vidrio sutil en barras superiores |
| Movimiento | Transiciones de 150–250 ms; check con pequeña animación y vibración en celular |
| Modo claro | Disponible en ajustes, con la misma paleta semántica |

**Detalles de experiencia**

- Contadores de alertas como "chips" de color con número grande, tocables.
- Códigos de producto siempre en mono para leerlos sin error.
- Objetivos táctiles de al menos 44 px para uso con una mano en el almacén.
- Chango IA con identidad propia: ícono de mono estilizado original y burbuja turquesa.
- Splash con el logo NelSystems y "Stocky" apareciendo en degradado turquesa.

## 11. Pendientes por confirmar y fases

Estado al 2026-12-01: las fases 1 a 3 están construidas; las definiciones que siguen abiertas se marcan abajo.

**Por confirmar**

- [x] Día de envío a V y confirmación de R, C y Z (decidido el 2026-11-20: R lunes y último jueves, C martes, V y Z miércoles; ver `docs/decisiones.md`).
- [ ] Cantidad y nombres de estantes, tarimas y filas del 771, para dibujar el mapa.
- [x] PDF reales de **existencias** y de **lotes y vencimientos** (recibidos el 2026-11-20; los lectores están hechos y probados con ellos).
- [x] PDF real de **consumos** (recibido el 2026-11-30: «Reporte de consumos de bodega», 6 meses) y de **existencias por lote**; los lectores están hechos y probados con ellos.
- [ ] Lista completa de códigos UD (CN, FC, TR, tubo, ampolla, frasco…) y su factor.
- [x] Plan Blaze de Firebase activo (ver `docs/despliegue.md`).
- [x] **Chango IA:** responde desde el 2026-11-22 con una clave nueva.
- [x] **Pedido al ALDI, productos sin cuota** (decidido el 2026-11-30): entran los que registran consumo; ver RF-12.2 y RF-12.3.
- [x] **Sugerir ajustar cuotas** (RF-12.7), construido el 2026-11-30 y reemplazado por M17 el 2026-12-05.
- [x] **Pedido con el método del libro «Pedido», desabastos, empaques, Compras y cuotas sugeridas** (2026-12-05): M12 y M14 a M17.
- [x] Origen de «Vencidos» (RF-2.5): del reporte de lotes y vencimientos **y** a mano (decidido el 2026-11-16).

**Fases de desarrollo**

1. **Fase 1, base** *(hecha)*: splash, login, SuperAdmin, catálogo, importación de PDF, consolidado, pantalla Hoy, tareas y agenda con notificaciones, modo offline.
2. **Fase 2, alertas** *(hecha, con A8)*: vencimientos (A1, A2), riesgo y bajos (A3–A5), agotados, agenda de pedidos y envíos a puestos.
3. **Fase 3, registros** *(hecha; falta que el resumen mensual se genere solo el último día hábil)*: preconteo, traslados con orden SAP, dañados y reportes PDF/Excel con resumen mensual.
4. **Fase 4, almacén e IA** *(a medias: Chango IA está construido y responde; el mapa de espacios con QR y la reubicación del mes están pendientes, a la espera de los estantes y tarimas del 771)*: mapa de espacios con QR, reubicación del mes y Chango IA.
5. **Fase 5, mejoras** *(en curso: queda ampliar las funciones del 772)*: acciones por voz en Chango IA (hechas, §8), carga mensual de todos los reportes en un paso (hecha, RF-1.13), tendencia de consumo (hecha, M13), más funciones para el 772 (pendiente).

**Fuera de las fases originales, a pedido de la persona usuaria (2026-11-21):** conteo físico contra SIFA (M11) y pedido al ALDI (M12), ya construidos. Desde el 2026-12-05, además, medicamentos agregados a mano y categorías (RF-1.14 y RF-1.15) y M14 a M17.
