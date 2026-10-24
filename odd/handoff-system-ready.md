# Prompt one-shot: dejar listo todo lo que no requiere intervención humana

Trabaja en modo desatendido en `/home/efirvida/Desktop/dev/gentle-science`, partiendo de `main` (`f72b7d5` o posterior). El objetivo es dejar implementado, probado y mezclado todo el trabajo pendiente que no necesita a un humano ni una decisión mía. No te detengas a preguntar. Cuando algo necesite a un humano o una decisión mía, regístralo en la lista final y sigue con lo demás.

## Autorización

- **Local:** editar, probar y hacer commits.
- **Agentes:** subagentes y rondas de LLM ciegos.
- **GitHub (`efirvida/gentle-science`, con mi sesión de `gh` y git ya configurada):**
  - push de ramas nuevas;
  - abrir PRs contra `main` y mezclarlos con rebase-merge cuando el CI esté en verde;
  - comentar, cerrar y etiquetar issues con un comentario de evidencia.
- **Docker:** solo la imagen local de GROBID que ya existe, con `--pull=never`, ligada a `127.0.0.1` y detenida al terminar.

No autorizo:

- force-push, borrar ramas remotas ni reescribir `main`;
- ningún otro destino remoto, credencial o cómputo remoto;
- instalar paquetes o binarios nuevos, ni dependencias npm o pip nuevas;
- descargas fuera del uso que ya hacen los experimentos;
- ninguna acción sobre el repositorio predecesor (#33).

## Contexto obligatorio antes de empezar

- **Lectura:** `README.md` (Roadmap), `docs/decisions/0003-incremental-validation-roadmap.md`, `odd/tasks/m4-human-reuse.md`, `odd/tasks/m5-extensions-and-remote-compute.md`, `odd/tasks/m6-traceable-writing.md` y `experiments/m6/README.md`.
- **Auditoría del backlog (2026-10-23):**
  - #24 está cerrado.
  - #23 tiene los criterios 1 y 2 cumplidos; falta el evento `conflict`. El tipo `event-without-entity` está declarado y nunca se emite.
  - #27 y #31 están bloqueados por mi decisión sobre N2/N3 frente a ADR-0006.
  - #15, #28 y #29 están diferidos.
  - La evidencia está en los comentarios de los issues.

## Trabajo, en este orden

Cada frente sigue ODD: un documento de tarea `odd/tasks/<frente>.md` (Specs/Tasks/Log), con RED observado antes de GREEN para todo cambio de comportamiento.

1. **Cerrar M5 como "no activado".** Escribe una nota de cierre en `odd/tasks/m5-*.md` y en el README: no hay demanda demostrada de cómputo remoto (L5), y ADR-0003 condiciona las extensiones al gate de M4 (#58), que sigue abierto. Pon `status:deferred` en #35 con un comentario. No implementes Slurm.
2. **Huecos del ledger:**
   - **#23:** emite un evento `conflict` cuando se preserva un conflicto (`engine.ts`, en las rutas que devuelven `conflict-preserved`) y decide qué hacer con `event-without-entity`: emitirlo o eliminarlo del tipo, con su justificación.
   - **#20:** test de `append` con un evento inválido que compruebe los problemas listados. Escritor concurrente: implementa un lock exclusivo de escritor si queda contenido; si no, deja un ADR que declare "single writer" como límite y cierra el criterio con esa decisión explícita.
   - **#21:** test que borre `ledger/index` y compare el índice reconstruido byte a byte con el anterior.
   - **#26:** reindex dos veces debe dar un índice idéntico, e invarianza a permutaciones del orden de eventos sobre entradas generadas con un generador con semilla escrito a mano (sin `fast-check`). La staleness transitiva tras retirar una fuente necesita una operación de retracción: impleméntala si cabe en un PR. Si no, deja una spec y un issue hijo.
   - Cierra cada issue cuyos criterios queden cumplidos, con un comentario de evidencia (`path:line` y el nombre del test).
3. **Hallazgos del ensayo R1** (`experiments/m4/human/protocol.md`, "Product findings"):
   - `research check` muestra el diff de texto entre una entidad con drift y su revisión admitida en `ledger/revisions/`.
   - El handoff hace explícito a qué ítem del archivo del juez corresponde cada check.
   - El handoff dice qué limita un link con `qualifier: limits`.
   - Todo test-first. Si cambia el handoff, no regeneres los records congelados de M4: son inmutables.
4. **Parte de agentes de M6 (#60).** Elige un segundo paper real de `_tmp_/papers/`, distinto de los de M3, M4 y M6.
   - **Antes de cualquier corrida de LLM:** congela en un commit el protocolo, las claims y las expectativas, comprobadas con comandos.
   - **Construcción:** arma el record con `packages/*`.
   - **Revisión semántica ciega:** dos jueces LLM frescos con copias fuera del repo.
   - **Build:** `research build`, más html/docx/pdf solo si `pandoc` ya está instalado.
   - **Registro:** el resultado y sus límites. No relajes expectativas congeladas: un nuevo intento es una nueva ronda. La revisión humana de #60 queda pendiente.
5. **#16.** Crea el ADR de library scoping (siguiente número libre, 0009) a partir de ARCHITECTURE.md §22.3–§22.3.1, con referencias cruzadas. Cierra #16.
6. **Entrada Pi:**
   - **#13:** si `pi` ya está instalado (`command -v pi`), ejecuta `pi -e ./packages/harness` y `pi list`, registra la salida observada en el issue y corrige los defectos de cableado test-first. Si no está instalado, regístralo y no lo instales.
   - **#15:** validador del manifiesto de capacidades que reporte todos los problemas, con tests negativos.
   - **#28** (registro con exposición perezosa) y **#32** (posturas `scout` y `verifier` y la cadena de revisión de literatura): solo si el resto está mezclado y el cambio cabe en PRs de ≤ 400 líneas.

## Fuera de alcance

Regístralos en el informe final:

- **Humanos:** el test humano #58 y la revisión humana de #60. Prepara para #60 un paquete equivalente al de #58, para hacer ambos en una sola sesión.
- **Mis decisiones:** N2/N3 en #27 y #31, y el predecesor en #33.
- **Red o demanda:** #29 y la parte de fetch de #30.
- **Diferidos:** #35, #36, #37 y #38.

## Reglas de entrega

- **Commits:** conventional commits, sin `Co-Authored-By` ni atribución a IA. Tests y docs viajan con su unidad.
- **PRs:** un PR por unidad de trabajo, idealmente de ≤ 400 líneas, con la plantilla `.github/PULL_REQUEST_TEMPLATE.md`: `Closes #N`, la falla observada antes del GREEN y el contexto de cadena si van apilados.
- **Antes de cada PR:** `pnpm test`, `pnpm typecheck` y `pnpm lint`, con el lint al nivel base (4 warnings y 2 infos).
- **Lockfile:** no ejecutes `pnpm install --offline` si reescribe `pnpm-lock.yaml`. Antes ya borró los binarios de TypeScript de otras plataformas. Edita el bloque del importer a mano y verifica con `pnpm install --frozen-lockfile --offline`.
- **PRs apilados:** el force-push está bloqueado. Si el padre se mezcla con rebase, publica el hijo rebasado en una rama `-v2`, abre un PR nuevo y cierra el viejo con un comentario.
- **Hashes:** si un documento congelado cita hashes previos al rebase, añade una tabla de hash a subject (patrón de `experiments/m4/human/README.md`). Nunca edites archivos congelados.
- **Escrituras de archivos:** nunca ejecutes `git add` ni `cp` en paralelo con la escritura del mismo archivo. Ya chocó tres veces.
- **Verificadores:** el runtime solo admite `gentle-ai-verify` si el cambio declara un ítem de alto riesgo. No lo fuerces: usa los tests inline o un `jd-judge-*` fresco cuando haga falta un lector ciego, y declara esa desviación.
- **Contexto:** delega en subagentes las unidades largas cuando el contexto pase el backstop.

## Informe final, breve y en español

1. PRs mezclados (número, título y líneas) e issues cerrados, con su evidencia.
2. Qué falló o quedó parcial, con la salida real.
3. Qué espera a un humano o a una decisión mía, con una pregunta concreta por cada uno.
4. Desviaciones de este prompt y por qué.
