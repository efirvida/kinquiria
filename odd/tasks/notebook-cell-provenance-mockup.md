# Feature: notebook-cell-provenance-mockup

Origen: el dueño diseñó el entorno de desarrollo como **un notebook con asistencia agéntica**, y la maqueta
ya existe (`docs/design/mockups/notebook.html`, 417 líneas + `notebook.css`). Después de la ingeniería
inversa de Claude Science (`docs/research/2026-11-claude-science-reverse-engineering.md` §4.6 y §3) pidió
mejorar **esa** maqueta con cuatro mecanismos aprendidos, sin copiar la interfaz de ellos.

Diferencia de producto que sostiene este trabajo: ellos no tienen documento — `execution_log(frame_id,
cell_index, …)` hace de la celda una ejecución dentro de una conversación, y nada persiste hasta
`save_artifacts`. Nuestra maqueta es document-first: `.ipynb` con ids de celda, runs atados a la celda, y
promoción explícita a artefacto. Las cuatro incorporaciones refuerzan esa diferencia; no la diluyen.

## Specs

- **S1 (mejorar, no duplicar).** "recuerda que ya existe esa maqueta que tal vez debamos mejorar con estas
  cosas". Se edita `notebook.html` y `notebook.css` en su lugar. No se crea otra página de notebook ni se
  reescribe lo que ya está (celdas, celda de agente, output conservado, kernel card).
- **S2 (procedencia y uso en la celda).** "Uso por celda (wall, CPU, pico de RSS), archivos leídos/escritos
  y error apuntando a la línea. Extiende el run badge que ya existe."
- **S3 (outputs: captura y promoción).** "Strip de outputs del run con hash y "Keep output as artifact" por
  archivo: captura automática, promoción explícita."
- **S4 (jobs de ejecución larga).** "Lane de jobs largos: estado, deadline, gracia, cosecha y abrir
  resultados. Sin esto, un run de horas parece colgado."
- **S5 (entorno visible y honesto).** "Estado honesto del entorno en la celda: "host toolchain only" para
  none y "unpinned" para una conda sin lock verificable."
- **S6 (regla de la casa).** Nada se omite y nada se inventa (`AGENTS.md` §1). Lo que la app todavía no
  construye se dibuja presente, `aria-disabled`, con el motivo en palabras, y se justifica en un ADR con su
  fila de `tests/ui/parity-allowlist.json` (patrón de ADR-0033…0036). Sin "diferencias intencionales".
- **S7 (verificación).** La maqueta pasa sus propios chequeos, el gate de paridad corre y el orquestador
  revisa capturas lado a lado en claro y oscuro antes de commitear (`AGENTS.md` §2).

## Tasks

| ID | Specs | Route | Qué |
| --- | --- | --- | --- |
| T1 | S1–S5 | worker | `notebook.html` + `notebook.css`: las cuatro incorporaciones, con los tokens y clases existentes |
| T2 | S6 | worker | ADR-0043 + fila en `docs/decisions/README.md` + filas en `tests/ui/parity-allowlist.json` |
| T3 | S7 | worker | Correr los chequeos de maqueta y el gate de paridad; regenerar baselines de aria si corresponde |
| T4 | S7 | parent | Capturas claro/oscuro, revisión, commits por work unit |

## Log

- **L1 (pedido original, verbatim).** "el entorno de desarrollo yo lo tenia pensado como un notebook de
  pero con asistencia agentica y basado en eso fue la interfaz dise~nada en la maqueta. No se si esto sea
  posible, me gustaria saber como lo hace claude science, que podemos aprender de el, como podemos mejorar
  nuestra interfaz sin copiarla, aprender para mejorarla, orque sinceramente cuando abri claude science no
  me gusto mucho la interfaz, lo senti como un agente que podia graficar, un claude desktop con notebook,
  no como un entorno cientifico completo, como el que estanmos dise~nando"
- **L2 (decisión del dueño, verbatim).** "recuerda que ya existe esa maqueta que tal vez debamos mejorar con
  estas cosas." — seleccionando las cuatro: procedencia y uso en la celda; outputs con captura y promoción;
  jobs de ejecución larga; entorno visible y honesto.
- **L3 (evidencia, 2026-11-01).** Maqueta actual: `notebook.html` con `cell`, `cell-gutter`, `cell-state`,
  `out`, `plot`, `kept` ("ties the output to the Run that produced it and to the claim that uses it"),
  `agent-bar` y `kernel-card`. No hay jobs, ni uso de recursos, ni truncación medida, ni estado de entorno
  en la celda. `docs/design/identity.md:95` ya especifica el run badge ("environment name, lockfile digest
  shortened to 8 characters and the run state"); `:221` ya especifica "Keep output as artifact" y "Link
  output to claim…". Este trabajo extiende esos dos, no los reemplaza.
- **L4 (límite declarado).** En el binario de Claude Science no hay frontend: sus consecuencias de UI son
  inferencia desde su modelo de ejecución. Lo que es evidencia es qué persiste y qué herramientas existen.
- **L5 (incidente y reparación, 2026-11-01).** El worker delegado falló con "assistant reported an error"
  después de dejar trabajo aprovechable, y se salió de sus superficies: editó 788 líneas de
  `packages/workbench-app/src/renderer/views/notebook/**` (no autorizado) y borró filas de
  `tests/ui/parity-allowlist.json` de otras pantallas. Ambas cosas se revirtieron con `git restore`. También
  había eliminado el menú de tema del titlebar y ajustado mal contadores; el menú se restauró a mano y los
  contadores quedaron coherentes con la cuarta celda (el ejemplo de error). Lo que sí quedó: la card de Jobs,
  el run badge con uso por celda, "Files this run touched", el strip "Outputs captured with this run" con
  hash y `Keep as artifact` deshabilitado, y el ejemplo de error con `Go to line`.
- **L6 (verificación disponible).** `pnpm --filter @kinquiria/ui-tests test` → **19/19** (restaurando
  temporalmente `keyword-map.html`/`.js`, que otra tarea tiene borrados en el índice; se volvieron a borrar).
  El gate de paridad **no puede correr**: `pnpm --filter @kinquiria/workbench-app build` falla con errores de
  tipos en `renderer/views/library/taxonomy*.ts`, `vocabulary-map.ts`, `manuscript/OpenTabs.tsx` y el módulo
  `./NodesList` faltante — todo de otro trabajo en curso, nada de esta feature. Sin build no hay filas de
  allowlist verificables, así que esta feature **no está "done"** según `AGENTS.md` §2.
- **L7 (rol de worker no disponible).** Tres intentos consecutivos de `gentle-ai-worker` fallaron con
  "assistant reported an error". Se deja de delegar en ese rol y se continúa en línea; el fallo se reporta al
  dueño como capacidad no disponible, no como éxito parcial.
