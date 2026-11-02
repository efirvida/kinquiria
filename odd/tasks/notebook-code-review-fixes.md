# Feature: notebook-code-review-fixes

Origen: revisión de calidad del 2026-11-02 sobre el backend (servidor, kernel, tools del agente) y la vista
Notebook. El dueño pidió que toda implementación, corrección y verificación la hagan workers en background.

## Decisiones del dueño que aplican

- **ADR-0051:** se guarda a mano o con cada ejecución. Run guarda primero (con revisión y tarjeta de conflicto)
  y después corre la celda guardada. Si no puede guardar, no corre.
- **ADR-0051 decisión 4 (2026-11-02):** las salidas de una ejecución se guardan al terminar ("se guardan al
  terminar"). Comunicado al worker C en curso.
- **Abierto:** control visible de guardado manual (la maqueta no lo dibuja). La fase de paridad no lo resuelve sola.

## Specs

- **S1 (kernel robusto).** Valor de la última expresión como `execute_result`; recortes con bytes descartados
  visibles; salida conservada al cancelar y en timeout; canal de protocolo privado (fd propio, stdin a /dev/null);
  grupo de procesos; temporizador de inactividad que no mata una celda en curso; carrera del `exit`; stderr del
  worker conservado; RSS correcto en macOS; código muerto fuera.
- **S2 (un kernel por notebook).** El servidor mantiene un kernel por ruta de notebook (ADR-0044 decisión 1);
  `read()` da el motivo real; `list()` no se rompe por un archivo; notebooks confinados al proyecto y a lo que
  `list()` muestra; dirección de celda en un solo lugar.
- **S3 (vista correcta).** ADR-0051; ejecución por índice para celdas sin id; nada del notebook anterior al
  cambiar; ejecuciones atadas a su notebook; borrar una celda en curso la cancela; errores de cancelación
  visibles; chequeo de cambios sin serializar todo; tests de unidad de la lógica pura.
- **S4 (verificación).** Suites de los paquetes tocados, tipos, biome; la paridad sigue fallando solo por lo
  que la fase 2 construirá.
- **Fase 2 (después).** Componentes compartidos (diálogo de salida, punto de cambios, ConflictCard, useRoving,
  base de CodeMirror) y la vista fiel a `notebook.html` y `notebook-first-use.html`.

## Tasks

| ID | Specs | Route | Estado |
| --- | --- | --- | --- |
| T1 | S1 | worker A (background) | en curso |
| T2 | S2 | worker B, después de T1 | pendiente |
| T3 | S3 | worker C (background, paralelo a T1) | en curso |
| T4 | S4 | worker de verificación | pendiente |

## Log

- **L1 (2026-11-02).** Revisión: 12 errores de comportamiento, duplicación con manuscript/map, la estructura
  no admite la maqueta, 4 pasos previos a pixi. Detalle en la conversación y en este archivo.
- **L3 (T3, línea base).** Antes del cambio, `notebook.spec.ts` + `notebook.contract.spec.ts` = 20 fallan / 14
  pasan (ambos temas), porque esperan elementos de la maqueta que la vista no tiene. La comparación después se
  hace contra esta base: ningún test que pasaba puede fallar.
- **L2.** El índice `docs/decisions/README.md` del árbol tiene cambios ajenos sin commitear que borran las filas
  0043–0049; la fila de 0051 se agrega cuando eso se resuelva.
- **L4 (2026-11-02, verificación independiente de T1–T3, sin commit).** tsc --build --force limpio; app build ok;
  biome limpio (17 archivos). Harness 701/701. App unit 249/251 en total (los 2 fallos ajenos a notebook),
  notebook 21/21. Servidor 455 tests: 1 fallo determinista (contract «every method's real response…» porque
  `discover.citations*` no se ejercita: trabajo ajeno sin commitear, no el notebook) y 1 fallo intermitente
  (`keeps the partial output when a cell times out`, pasó 3/3 aislado y 1 de 2 en la suite completa: depende de
  los 2 s de GRACE_MS del kernel bajo carga). Contraste con HEAD imposible: HEAD no compila (index.ts del
  harness importa archivos sin commitear). Playwright (notebook, contract, save-on-run): 22 fallan / 22 pasan
  en serie (20 de paridad con la maqueta + contract fake-kernel y 2 de «Clear outputs»/«kernel idle»); en
  paralelo con timeouts de 120 s aparecen 2 más por carga. Los tests nuevos (save-on-run 10/10, Cancel) pasan
  aislados. Difiere de lo dicho por los workers (servidor 440/447 con 7 fallos; UI 20/24). Veredicto: T1 listo
  salvo el test de timeout intermitente; T2 listo; T3 listo.
