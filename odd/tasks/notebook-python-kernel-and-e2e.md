# Feature: notebook-python-kernel-and-e2e

Origen: el dueño pidió tests E2E con Playwright y un entorno de desarrollo mínimo de prueba que permita,
como mínimo, hablar con el agente, ejecutar celdas de notebook en Python y mostrar gráficos.

Estado del árbol al abrir esta feature (evidencia): `packages/workbench-server/src/notebook.ts` inyecta un
`Kernel` y por defecto **no hay kernel**: un run responde `kernel_unavailable` y el archivo dice que nada
ahí lanza un proceso, que no hay entorno gestionado ni Jupyter. `packages/workbench-server/src/server.ts`
ya acepta `kernel?: Kernel` como extensión. La conversación con el agente ya es testeable de forma
determinista: `agent.ts` tiene modo script con `ScriptedDriver` (ADR-0015). `python3 3.14.7` con
`matplotlib 3.11.2` está disponible en esta máquina. Los E2E corren sobre `createWorkbenchServer` +
`serveHttp` con la carpeta del renderer, y `tests/ui/src/notebook.spec.ts` ya cubre el caso sin kernel.

Conclusión: falta **el kernel**. Sin él no hay celdas de Python ni gráficos, y ningún E2E puede probarlos.

## Specs

- **S1 (pedido original, verbatim).** "cuando implementes todo genera tests e2e con playrigth y un entorno
  de desarrollo minimo de prueba que permita como minimo hablar con agente, ejecutar comandos de notebook
  de python y mostrar graficos."
- **S2 (kernel real, con límites declarados).** Un `Kernel` de Python que ejecuta una celda y devuelve
  outputs tipados: `stream`, `error` y `image/png`. Proceso **persistente** (el namespace sobrevive entre
  celdas), `python3 -I -B -u`, `cwd` del proyecto, entorno mínimo y `PYTHONNOUSERSITE=1`. Timeout por celda,
  interrupción por SIGINT que **conserva el namespace**, caps con **bytes descartados medidos** (no
  truncado silencioso), y `error_lineno` relativo a la celda. El run **nunca escribe el `.ipynb`**.
- **S3 (opt-in y postura honesta).** El default del servidor sigue siendo no tener kernel: sin pedirlo, un
  run responde `kernel_unavailable` con el motivo. Cuando se pide, el kernel **no** está sandboxeado
  (ADR-0042 no aplica acá) y eso se dice en el código, en el ADR y en el mensaje al usuario. Sin red
  bloqueada: no se promete aislamiento que no existe.
- **S4 (entorno mínimo de prueba).** Un proyecto fixture con un notebook y datos, el comando para
  levantarlo, y la verificación de que `python3` y `matplotlib` existen **comprobada por test**, no
  asumida: si faltan, el caso se salta con un motivo explícito y legible, nunca en silencio.
- **S5 (E2E determinista).** Playwright con agente por `ScriptedDriver` (sin llamadas a modelo), red
  bloqueada por `guardNetwork`, datos y reloj fijos. Tres casos mínimos: (a) hablar con el agente y ver la
  respuesta en la vista Agent; (b) correr una celda de Python y ver su stdout en la celda; (c) correr una
  celda que dibuja con matplotlib y ver un `<img>` con PNG real en la celda.
- **S6 (contratos intactos).** Sin kernel, `kernel_unavailable` se comporta igual. `notebook.spec.ts`,
  `notebook.contract.spec.ts`, la paridad y el resto de `tests/ui` siguen pasando. El `.ipynb` sigue
  siendo la autoridad del documento y un run no lo reescribe.

## Tasks

| ID | Specs | Route | Qué |
| --- | --- | --- | --- |
| T1 | S2, S3 | worker | `kernel.ts` + `kernel_worker.py` + `kernel.test.ts`: protocolo, caps, timeout, interrupción, figuras |
| T2 | S3, S6 | worker | Cableado en `server.ts`/`notebook.ts` como opt-in, export en `index.ts`, ADR-0044 |
| T3 | S4, S5 | worker | E2E `notebook.python.spec.ts`: agente, stdout, gráfico; fixture de notebook y datos |
| T4 | S4–S6 | parent | Correr todo, revisar capturas y evidencia, commits por work unit |

## Log

- **L1 (pedido original, verbatim).** ver S1.
- **L2 (evidencia, 2026-11-01).** `notebook.ts` documenta "This build has no managed environment and no
  Jupyter server, so by default there is no kernel and a run says so; nothing here spawns a process".
  `server.ts:104-105` ya declara `kernel?: Kernel` como punto de extensión. `agent.ts:135-140` implementa
  modo script con `ScriptedDriver`. `python3 3.14.7`, `matplotlib 3.11.2` presentes.
- **L3 (decisión de diseño).** El kernel es opt-in y **no** está aislado: un proceso Python local no es
  bwrap. Se declara en el ADR-0044 y en el encabezado del módulo en lugar de fingir una postura que ADR-0042
  no puede dar. Las figuras se capturan con `MPLBACKEND=Agg` y se serializan a PNG al terminar la celda.
- **L4 (frontera de archivos compartidos).** `docs/decisions/README.md` queda fuera de las superficies del
  worker: otro work unit está escribiendo su fila de ADR-0043 en el mismo archivo. El orquestador agrega
  las filas 0043 y 0044 juntas antes de commitear.
- **L5 (T1 entregado en línea, 2026-11-01).** El rol `gentle-ai-worker` falló tres veces seguidas con
  "assistant reported an error" (dos intentos sin escribir nada), así que T1 se hizo en línea:
  `kernel_worker.py` (host de celdas: namespace persistente, caps medidas, figuras a PNG, error por línea,
  `usage`), `kernel.ts` (`createPythonKernel`, `pythonKernelAvailability`, gate de una celda a la vez,
  timeout con SIGINT→gracia→SIGKILL, `dispose()`, parada por inactividad) y `kernel.test.ts`.
- **L6 (desvío del contrato del worker, consciente).** El campo `error` del protocolo no es un string: es
  `null | {ename, evalue, traceback, error_lineno, error_call}`, porque un volcado de texto no se puede
  mapear a un output nbformat `error` sin volver a parsearlo. El `usage` se reporta por `onCell` y todavía
  **no** se persiste: la celda de procedencia de la maqueta (ADR-0043) aún no está construida.
- **L7 (verificación).** `node --test dist/kernel.test.js` → **7/7** en 5.7 s, con el proceso terminando
  (los kernels se liberan con `dispose()`; sin eso el runner quedaba colgado). Pendiente: T2 (cableado
  opt-in en `server.ts`) y T3 (E2E), este último bloqueado hasta que el build de la app esté verde.
- **L8 (T2 entregado en línea).** `server.ts` acepta `pythonKernel?: PythonKernelRequest`: si el intérprete
  no existe **no se instala un kernel roto**, se responde `kernel_unavailable` con el motivo real
  (`notebook.ts` gana `kernelUnavailableReason`); `close()` libera el proceso con `dispose()`. Cuatro casos
  nuevos en `kernel-wiring.test.ts`: una celda imprime por eventos (`42`), el namespace sobrevive entre dos
  runs del mismo notebook, sin python el motivo nombra al intérprete, y sin pedir kernel sigue diciendo
  "no managed environment". **4/4**.
- **L9 (robustez del caso de timeout).** El worker de la rebanada del índice reportó un fallo de "ends a
  cell past its wall limit" en la suite completa bajo carga. No se reprodujo: 5 corridas aisladas limpias y
  una corrida completa (402 tests) sin ese fallo. Aun así se ensanchó el margen de 1 s a 2 s, porque el caso
  mide que la celda **termine**, no cuánto tarda en arrancar un intérprete frío; 3 corridas posteriores
  limpias.
