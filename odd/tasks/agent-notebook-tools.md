# Feature: agent-notebook-tools

Origen: el dueño eligió los cuatro reusos del relevamiento (`docs/research/2026-11-agentic-notebook-landscape.md`):
ACP opcional, vocabulario de tools del notebook, scratchpad del agente y diff en la tarjeta de confirmación.
ACP ya está en curso (`docs/decisions/0045-acp-driver-for-external-agents.md`). Esta feature cubre los otros
tres, con el mapa del árbol como evidencia y las decisiones que el mapa dejó abiertas.

## Lo que el mapa estableció (evidencia)

- **El nombre de una tool es un literal de registro**, no hay tabla de alias:
  `packages/harness/extensions/workspace.js:27-30`, `compute.js:9`, `write.js:20,39,58,77`,
  `proposals.js:38,63,82`. `manifests.ts:33-36` lo espeja 1:1 con el id de capability
  (`exposure.ts:59-66`). Las 19 extensiones que el agente carga están en `package.json:42`.
- **La sesión principal no tiene tools nativas de Pi**: `agent.ts:108-115` no pasa `tools`, y
  `drivers.ts:244-249` aplica `noTools: "builtin"`. `read`/`edit` están libres *en la raíz* pero ocupados en
  las cartas de subagentes (`agents/*.md` frontmatter, `delegation/scout.ts:11-49` con test de drift).
- **El agente no ve notebooks**: ningún harness, manifest ni frontmatter los nombra. `notebook.*` es solo
  protocolo (`methods.ts:1327-1352`), **direccionado por `id` de celda nbformat**
  (`notebook.ts:253-256`), y el `id` es opcional en el validador (`ipynb.ts:35,144-150`): un notebook sin
  ids hoy **no se puede ejecutar**.
- **La confirmación es `(title, message: string)`** (`write-tools.ts:37-40`), puenteada desde Pi
  (`write.js:11-14`) y renderizada por `DialogCard.tsx:37-52`. Un diff real exige cambiar cuatro cosas a la
  vez: `DialogRequest` (`driver/src/types.ts:4`), el esquema (`methods.ts:645`), `cleanRequest`
  (`agent.ts`) y `DialogCard.tsx`. Un antes/después textual entra hoy sin tocar el protocolo.
- **No hay scratchpad**: el agente solo puede evaluar algo con `compute_execute` (sandbox, grant por
  comando, con registro de `Run`) — y el kernel del notebook, que **no puede alcanzar**.
- **El radio de impacto de un renombre** son listas de nombres hardcodeadas:
  `extensions/conformance.test.mjs:130-147` (`REACHABLE_READ_ONLY`, 26 nombres), `library.test.mjs:31`,
  `discover.test.mjs:312`, `capabilities.test.mjs:24`, más frontmatter de agentes y `SCOUT_TOOLS`. No
  afecta sesiones guardadas ni el copy que ve la persona (`CONVERSATION_PROMPT` prohíbe nombrar tools).

## Specs

- **S1 (alinear sin colisionar).** Los verbos que no colisionan se toman del vocabulario de
  jupyter-mcp-server (`use_notebook`, `execute_cell`); los que colisionan con las builtins de Pi se prefijan
  (`notebook_read`, `notebook_edit`). La desviación se registra con su motivo en el ADR, no se esconde.
- **S2 (dirección por id, índice declarado como compatibilidad).** La dirección canónica sigue siendo el `id`
  de celda; `notebook.run` acepta **exactamente uno** de `cellId` o `cellIndex` y el índice se resuelve por
  el orden declarado del documento. Un notebook sin ids se vuelve ejecutable pasando `cellIndex`, y el
  archivo **no se reescribe** para lograrlo: el servidor no inventa ids ni muta el documento de la persona.
  `cellId` sigue funcionando igual (`tests/ui/src/notebook.contract.spec.ts:150-171` intacto).
- **S3 (el agente alcanza el notebook sin inventar transporte).** La tool del agente llega por el puerto que
  el servidor ya expone, inyectado como los puertos de grounding de ADR-0026, no por un canal nuevo. Si el
  puerto falta, la tool dice que no está disponible en lugar de fallar raro.
- **S4 (scratchpad no registrado).** El espacio de exploración del agente **no** produce un `Run` en el
  ledger: `compute` queda para comandos con grant y registro; el scratchpad es para probar y leer variables.
  Lo que sí comparte es la disciplina de confinamiento (`workspacePath`, `pdf.ts:117-127`).
- **S5 (diff honesto).** El diff en la tarjeta se especifica primero en la maqueta que la tarjeta sigue
  (`docs/design/mockups/agent.html`) y recién después se agrega al protocolo; mientras no exista, el
  antes/después textual es lo máximo que se muestra y no se presenta como diff.
- **S6 (nada se rompe).** Conformance, capabilities, drift de `SCOUT_TOOLS`, la paridad y los contract tests
  siguen pasando; toda tool nueva es `defaultActive: false` + `exposure: "deferred"` salvo que se justifique.

## Tasks

| ID | Specs | Route | Qué |
| --- | --- | --- | --- |
| T1 | S1, S2, S3, S6 | worker | `frontmatter`/ADR de vocabulario + `use_notebook`/`notebook_read`/`notebook_edit`/`execute_cell` registradas en harness, con puerto inyectado y tests |
| T2 | S2 | worker | `cellIndex` como dirección alternativa en `notebook.run` (uno de los dos, nunca ambos), resuelto por orden declarado en `notebook.ts`, con tests de contrato intactos |
| T3 | S4 | worker | scratchpad del agente confinado y sin `Run`, con su manifiesto y tests |
| T4 | S5 | parent + dueño | maqueta de `agent.html` con la tarjeta de confirmación y el diff; después el campo estructurado en los cuatro puntos |
| T5 | S1–S6 | parent | verificación, commits por work unit, filas de índice |

## Decisiones que el mapa dejó abiertas

1. **Colisión `read`/`edit`.** `notebook_read`/`notebook_edit` (prefijadas). Motivo: las builtins de Pi están
   apagadas en la raíz pero presentes en las cartas de subagentes; un mismo nombre con dos significados
   según el rol es la clase de ambigüedad que produce un error silencioso.
2. **Índice vs `cellId`.** `cellId` canónico, `cellIndex` aceptado como segunda dirección explícita.
   Alternativa rechazada: que el servidor asigne ids al guardar. Motivo del rechazo: habría dos asignadores
   (la vista ya los crea en `cells.ts`), obligaría a cambiar el resultado de `notebook.save` y reescribiría
   en silencio el archivo de la persona — tres costos por un problema que se resuelve aceptando un índice.
3. **Kernel vs `compute`.** La tool del notebook va por el servidor (ahí vive el kernel, ADR-0044);
   `compute` sigue siendo el camino sandboxeado con grant. Son dos promesas distintas y no se mezclan.
4. **Diff: maqueta primero.** La tarjeta sigue `agent.html`; cambiar el protocolo antes de la spec invierte
   la regla de la casa. Requiere que el dueño apruebe la página nueva o la modificación de `agent.html`.

## Log

- **L1 (decisión del dueño, verbatim de la selección).** "Adoptar ACP como driver opcional", "Alinear el
  vocabulario de tools del notebook", "Scratchpad del agente en la vista Notebook", "Diff en la tarjeta de
  confirmación".
- **L2 (evidencia, 2026-11-01).** Mapa del árbol con `path:line` en §"Lo que el mapa estableció". El hallazgo
  que más cambia el orden: el agente **no** alcanza el notebook hoy, y un notebook sin ids no se puede
  ejecutar, así que la primera rebanada es un read-only y no el renombre completo.
- **L3 (ACP entregado, 2026-11-01).** El worker del adaptador falló sin escribir nada ("assistant returned no
  final report"), así que se hizo en línea, como el kernel. `AcpDriver` v1 en `packages/driver`: peer
  JSON-RPC por stdio, `initialize`/`session/new`/`session/prompt`, `request_permission`→`onDialog`,
  `abort`→`session/cancel` + permisos pendientes en `cancelled`, `steer()` que falla con motivo, `dispose()`
  idempotente. **11/11** tests contra un agente falso de siete escenarios; suite del paquete **30/30**.
  ADR-0045 registra v1, `fs`/`terminal` declarados en falso, el SDK oficial como reemplazo nombrado del codec
  y que todavía no hay cableado de UI.
- **L4 (T2 entregado, 2026-11-01).** El worker de esta rebanada sí terminó y reportó. `notebook.run` acepta
  exactamente una dirección: `cellId` (intacto) o `cellIndex` (cero-based, orden del documento); un validador
  dedicado en `methods.ts` rechaza ambos o ninguno con mensaje explícito, y un notebook **sin ids** corre por
  índice. El evento lleva el `id` de la celda cuando existe y, cuando no, el índice decimal, que se puede
  volver a pasar. **Ningún archivo se escribe**: 24/24 tests de notebook, incluidos los 18 previos sin tocar.
  Nota de higiene: `methods.ts` del árbol mezclaba este cambio con el trabajo ajeno en curso, así que el
  commit se armó reconstruyendo `HEAD` + solo estos hunks (`int()` reemplazado por un chequeo local para no
  depender de un helper que no existe en `HEAD`), y después se devolvió la copia del árbol.
- **L5 (diff en la tarjeta, maqueta, 2026-11-01).** El dueño aprobó `agent.html`. Se agregó **una** tarjeta de
  confirmación nueva con el cambio a la vista, reusando el idioma `.diff` de `mockup.css` (`ctx`, `gutter`,
  `del.tc`/`ins.tc` con `by-agent`), más la nota de disponibilidad con la frase de la casa. La tarjeta de
  importación existente queda intacta: no tiene diff que mostrar. Chequeos de maqueta: **19/19**. La paridad
  sigue sin poder correr por el build ajeno, así que el ADR-0046 queda como "mockup only" con las filas de
  allowlist pendientes.
- **L6 (contrato y tools del notebook, 2026-11-01).** `packages/harness/src/notebook-tools.ts`: `NotebookPort`
  (list/read/run/save), las cuatro tools (`use_notebook`, `notebook_read`, `notebook_edit`, `execute_cell`) y
  sus manifiestos `code.*`. Dirección por `cellId` **o** `cellIndex`, nunca ambas; `notebook_edit` exige
  `baseRevision`, así que no se escribe a ciegas; sin puerto, cada tool responde `unavailable` con el motivo y
  no toca nada. **8/8** tests con un puerto falso. **Deliberadamente no registrado todavía** en
  `extensions/capabilities.js` ni en `package.json:pi.extensions`: sin un puerto real, las tools aparecerían
  en el catálogo del agente como ruido siempre-unavailable. El paso siguiente es el puerto y el registro.
- **L7 (puerto del server, 2026-11-01).** `packages/workbench-server/src/notebook-port.ts`: el único lugar que
  traduce `NotebookPort` a los métodos `notebook.*`. `read` devuelve las celdas con su dirección (id cuando el
  archivo lo tiene, si no el índice declarado) y la verdad del kernel; `run` pasa derecho; `save` es un
  **read-modify-write atado a `baseRevision`**: lee, si el archivo se movió rechaza con `conflict` y la
  revisión actual, reemplaza **una** celda y guarda bajo esa revisión. Ni el tipo de celda ni los outputs ni
  los vecinos cambian (hay un test que lo prueba), y dos celdas en una llamada son un rechazo de parámetros.
  **7/7** tests contra el servicio real, no contra un doble.
- **L8 (tools registradas y cableadas, 2026-11-02).** `notebookExtension(port)` registra las cuatro tools como
  **directas y activas**, no diferidas: viven solo cuando el servidor las inyecta, así que una entrada estática
  en el catálogo nombraría una tool que quizá no existe (lo que la conformance detectó). Sus manifiestos quedan
  exportados del módulo, no en el agregado `_CAPABILITIES`. `configuredAgent` recibe `notebookPort` y lo pasa
  como `extensionFactory`; `server.ts` construye el puerto sobre el servicio de notebook. El cruce con los tipos
  de Pi no necesita cast: la interfaz estructural de harness es asignable al `ExtensionAPI` de Pi. Commit
  `c1753b3`. Harness **700/700**.
  **Pendiente explícito:** no hay prueba en vivo de que un agente real llame las tools; el cableado está
  verificado por tipos y por registro con un host falso, no por una sesión.
