# Scientific Research Harness — Propuesta de Arquitectura

**Estado:** propuesta para revisión. No hay implementación asociada.
**Alcance:** diseño arquitectónico de un *research agent harness* construido sobre Pi, informado por `gentle-shell`/`gentle-pi`/`gentle-ai` y por Feynman, más un conjunto de referencias externas.
**Fecha de evidencia:** relevamiento hecho sobre el árbol local. Versiones observadas: `@earendil-works/pi-coding-agent@1.0.0`, `gentle-pi@4.0.0`, `gentle-ai` (Go, MIT), `@companion-ai/feynman@0.5.24`.

> **Revisión 2 (composición con harness de código).** Se agregó **D8** y **§7.4**: `gentle-ai`/`gentle-pi` se adoptan como **harness de código embebido** (inner loop) gobernando los *code subjects* de una investigación, con el ledger como única autoridad epistémica (outer loop). El puente es el `Run`. Motivo: un research científico casi siempre contiene sujetos de software (análisis de datos, simulación, digitalización, plotting) y ahí la disciplina de gentle es exactamente la correcta. Ver §7.4, §15.6 y §18.3.
>
> **Revisión 3 (adopción de las ideas del predecesor).** Se agregó **§22**. El proyecto predecesor `../sciwriter-ai` ya diseñó e implementó parcialmente —en SQL y con más rigor que este documento— el store content-addressed, el grafo tipado de derivaciones con gate de admisión, la library, el retrieval híbrido RRF y el review adversarial. **Consecuencia: se adoptan sus *ideas fundacionales* y su vocabulario; el proyecto se elimina y su código no se porta.** Ver §22.
>
> **Revisión 4 (arquitectura de extensión y decisión de scoping).** Se agregó **P11** y **§23**: cada componente es un **paquete independiente**, nada se forkea, vendorea ni parchea, y la actualización de una dependencia (Pi, `gentle-ai`, `gentle-pi`, Feynman) no requiere tocar código ajeno. Se **resolvió OQ16** a favor de *named libraries con path de resolución* (§22.3). Ver §23.
>
> **Revisiones 5–6 (históricas).** Se propusieron defaults para OQ1–OQ17 y el gate de locator de §24. La descripción anterior de «diseño cerrado» y «el oráculo gatea» sobreestimaba las garantías: se reemplaza por comprobaciones acotadas y decisiones revisables.
>
> **Revisión 7 (preimplementación).** Contrato de garantías en §12; recuperación de persistencia en §11.3; permisos y ejecución en §15; comparación documental con Claude Science en §5.8; roadmap por riesgo en §21. Ninguna de estas propuestas tiene validación experimental en este proyecto.
>
> **Revisión 9 (locators estructurales).** [ADR-0006](docs/decisions/0006-structural-locators.md) rescata la observación preliminar del spike revertido: el locator es una dirección estructural con selectores W3C y la cita es evidencia asimétrica, nunca gate. Cambia §12.2 y §24.4.
>
> **Revisión 8 (extracción e identidad bibliográfica).** §10.7 define conversión opcional, escalera local-first y contratos de tablas/gráficos/LaTeX; §22.2 define registros estructurados e ingesta canónica común. §21 incorpora cortes acotados sin alterar los 12 casos pendientes de M0. Herramientas y matrices de aceptación siguen siendo prospectivas.
>
> ---
>
> ### Punto de entrada (si volvés en unos meses)
>
> **Diseño propuesto, pendiente de falsación y utilidad.** §20.1 distingue compromisos, defaults reversibles e hipótesis con triggers. Para retomar sin releer 24 secciones, el orden de lectura es:
>
> 1. **§1.3** — las 8 decisiones D1–D8 y por qué. Es el resumen real.
> 2. **§7.4** — los dos loops (ledger ↔ code subjects) y la frontera con `gentle-ai`.
> 3. **§11** y **§22.2/§22.3.1** — el ledger y la Library tier con su scoping decidido.
> 4. **§23** — arquitectura de extensión (**P11**): paquetes independientes, cero forks.
> 5. **§24** — el camino de escritura del ledger (granularidad, autoría, gate mecánico).
> 6. **§21.5** — orden de implementación, **por riesgo y no por dependencia**.
>
> Todo lo demás (§2–§6, §8–§10, §12–§19) es justificación y evidencia: se consulta por sección cuando hace falta, no se lee de corrido.
>
> **Estado de implementación científica: no iniciada.** Esta revisión es documental. M0a está fijado en ADR-0001/ADR-0006 y en los tipos de `packages/core`; M0b es un dogfood sobre un paper real (§21). Los registros deben sobrevivir sin Pi y sin sus sesiones.

> Convención de lectura: el texto va en español; **identificadores, nombres de entidad, claves de configuración, rutas y esquemas van en inglés**, porque son el vocabulario con el que después se escribe el código. Cuando afirmo algo sobre un proyecto, va con evidencia `ruta:línea` o con fuente externa. Las referencias locales describen el relevamiento histórico indicado arriba, no una reinspección en esta revisión. Los contratos y ejemplos son propuestas, no schemas implementados. **[compromiso]** indica una frontera de integridad exigida; **[default reversible]**, una elección inicial con trigger; **[hipótesis]**, algo que requiere evidencia antes de escalar (§20.1). Las decisiones anteriores se leen bajo esa distinción.

---

## 1. Executive Summary

### 1.1 La pregunta

> ¿Cómo debería diseñarse un research harness sobre Pi que conserve las fortalezas de un coding-agent harness como gentle-shell, incorpore las ideas de un research agent como Feynman y permita integrar nuevas capacidades científicas sin convertirse en un workflow rígido?

### 1.2 La respuesta en una frase

**Separar cuatro responsabilidades como propuesta de diseño, sin afirmar exclusividad frente a otras herramientas**

1. **Runtime** → Pi. Conversación, tools, sesiones, contexto, providers.
2. **Epistemic substrate** → un *ledger* de investigación: registros versionados de aserciones y derivaciones append-only, independientes de la sesión.
3. **Capability fleet** → paquetes opcionales con manifest, contrato de provenance, variabilidad y límites declarados.
4. **Methodology packets** → skills, prompts y *chains* declarativas que son **sugerencias de camino, nunca estados del sistema**.

### 1.3 Las ocho decisiones que definen esta arquitectura

| # | Decisión | Por qué |
| --- | --- | --- |
| **D1** | El sustrato epistémico es un **grafo de provenance tipado** basado en W3C PROV-DM, no una carpeta de documentos | El relevamiento histórico de Feynman inspira el sidecar documental. Aquí se propone llegar al claim con locator y versiones, sin atribuir ausencia de esa función al resto del mercado ni confundir trazabilidad con validez científica. |
| **D2** | **Persistencia en dos niveles**: sesión (efímera, Pi JSONL) y *research* (durable, meses). El puente es explícito: *nada es conocimiento hasta que está en el ledger* | gentle-shell persiste **proceso** (`odd/tasks/*.md`); Feynman persiste **narrativa** (`CHANGELOG.md`, artefactos). Faltaba persistir **episteme**: qué creemos, por qué, con cuánta fuerza. |
| **D3** | **Resultados de checks acotados y ligados a versiones, nunca `verified` científico global.** Las dimensiones son locator validity, semantic support, execution reproduction y methodological assessment (§12) | Un registro permite auditar qué se comprobó y qué no; otro agente no garantiza independencia ni corrección. |
| **D4** | La unidad de extensión es la **capability**, no el agente. Y la activación de capabilities es **demand-driven**, no por modo | Resuelve simultáneamente "coding no debe aparecer artificialmente" y "no quiero un workflow obligatorio", sin introducir una máquina de estados. |
| **D5** | **Un orquestador + roles como *posturas de verificación*, no como cargos.** El disparador de delegación es contexto, paralelismo o separación de revisión, nunca "existe el rol" | Evita inflación de agentes. La separación busca reducir autoconfirmación; sus errores pueden seguir correlacionados. |
| **D6** | **Checks mecánicos para propiedades mecánicas; juicio para alcance y método.** Un test, checksum, URL o SymPy comprueba una propiedad declarada bajo supuestos explícitos | Re-ejecutar puede reproducir un método inválido. No sustituye semantic support ni methodological assessment. |
| **D7** | **Persistencia legible + eventos append-only + índice reconstruible**, como default reversible. El protocolo de recuperación relaciona revisiones de archivos y transacciones (§11.3) | Sobre meses, el proyecto debe sobrevivir a la muerte de la herramienta. Regla RO-Crate aplicada a la memoria del agente. |
| **D8** | **Dos loops, un puente.** El código vive en *code subjects* gobernados por el harness de gentle (inner loop, git, review con lenses de software). El conocimiento vive en el ledger (outer loop, epistemología). El puente es la entidad `Run` | Un research científico casi siempre contiene software (análisis, simulación, digitalización). Ahí la disciplina de gentle —tests, verificación, revisión, cambios acotados— **es** la correcta, y reusarla es el mayor apalancamiento del diseño. No hay conflicto de autoridad porque la aprobación de gentle es **advisory** por diseño (§7.4) |

### 1.4 Propiedades de la arquitectura resultante

- Una investigación **puramente bibliográfica** y una **intensiva en HPC** son el mismo sistema con distinto conjunto de capabilities activas (§19).
- **No hay estados obligatorios.** El sistema *gatea integridad*, no *secuencia*.
- El **código es una capability más** (`code.*`, `compute.*`), no una capa fundacional. La disciplina de desarrollo de software de gentle (TDD, work-unit commits, verificación) se hereda **dentro de una Actividad experimental**, no como marco del sistema.
- La **trazabilidad es core**; la **infraestructura científica es opcional**. Si OpenAlex está caído, se registra la limitación y los checks no ejecutados como `not_run`; no se certifica la investigación. Si falta integridad del registro o autorización, se bloquea la promoción o ejecución afectada.

### 1.5 Advertencia de alcance

Esta arquitectura **no** optimiza para CFD, ni para HPC, ni para escribir papers. Optimiza para la abstracción pedida: *Pi como runtime + infraestructura de agente/coding de gentle + metodología de research de Feynman + sistema extensible de capacidades científicas*. Los seis escenarios de §19 son ejercicios de diseño para buscar sesgos, no validaciones observadas ni pruebas de cobertura disciplinar.

---

## 2. Landscape

### 2.1 Lo que se estudió a nivel de código

| Sistema | Naturaleza | Evidencia relevada |
| --- | --- | --- |
| **Pi** (`@earendil-works/pi-coding-agent@1.0.0`, MIT) | Runtime de agente. Sesiones JSONL en árbol con branches, compaction, extensions TS in-process, skills, prompt templates, themes, packages npm/git, RPC/SDK, MCP | `docs/how-pi-works.md`, `docs/skills.md`, `docs/packages.md`, `docs/extensions.md`, `docs/session-format.md`, `docs/compaction.md` |
| **gentle-pi / gentle-shell** (`package.json:"gentle-pi"` v4.0.0, MIT) | Harness de desarrollo sobre Pi: orquestador + subagentes + ODD/RDD + review nativo | `extensions/` (18 módulos), `lib/` (170+ módulos), `assets/orchestrator*.md`, `assets/chains/4r-review.chain.md`, `runtime/gentle-shell-launcher.mjs` |
| **gentle-ai** (Go, MIT) | Autoridad de review, provisioning, contratos, CLI auditado | `contracts/review-provider-contract-mirror/provider-contract.lock.json`, `internal/`, `cmd/` |
| **Feynman** (`@companion-ai/feynman@0.5.24`, MIT en `package.json`, **sin archivo LICENSE en el tarball**) | Research agent sobre Pi: 4 subagentes, 11 prompts, 16 skills, extension de research-tools, provenance sidecars | `.feynman/SYSTEM.md`, `.feynman/agents/*.md`, `AGENTS.md`, `prompts/*.md`, `skills/*/SKILL.md`, `extensions/research-tools/`, `dist/pi/*.js`, `dist/model/catalog.js` |

### 2.2 Referencias externas estudiadas (con la pieza que aportan)

| Referencia | Pieza arquitectónica que aporta | Descartable / limitación |
| --- | --- | --- |
| **W3C PROV-DM / PROV-O** | Modelo Entity–Activity–Agent. Es *el* vocabulario de provenance ya estandarizado y especializable | Es un modelo de datos, no una arquitectura de agente. Hay que decidir qué se modela |
| **RO-Crate / Workflow Run Crate / Provenance Run Crate** | Empaquetado de un research object como JSON-LD + files, con perfiles para *runs* de workflow, tool executions e intermediate outputs. Es el formato de **exportación** del ledger | Los perfiles son detallados y burocráticos; adoptar completo desde el día 1 es sobre-ingeniería |
| **Nanopublications** (assertion / provenance / publication info) | Empaquetar **una aserción científica** como entidad citable e independiente, con su provenance | RDF-first; pesado como almacenamiento interno. Excelente como *formato de publicación* de claims |
| **PaperQA2 / LitQA2** (FutureHouse) | Retrieval agent optimizado para *factualidad*, con benchmarking de contradicción sobre literatura. Que un agente supere a expertos humanos en síntesis es evidencia de que la tarea es mecanizable | Es un RAG de alta precisión: un *componente*, no un harness |
| **Aviary** (FutureHouse) | Gym de tareas científicas con tools; separa *entorno* de *agente* | Orientado a entrenamiento/evaluación, no a trabajo real de investigación |
| **ChemCrow / Coscientist** | Tool orchestration acoplando razonamiento a instrumentos (incluso robótica). Coscientist: arquitectura modular multi-LLM | Dominio-específicos; su valor es la *interfaz herramienta como acción física* |
| **SciAgents** | Multi-agente (ontologist/scientist/critic) apoyado en **ontologías y knowledge graphs** para anclar razonamiento | Costoso; el KG como requisito de entrada es una barrera |
| **The AI Scientist** (Sakana) | Pipeline completo idea → experimento → paper → peer review automatizado, con loop de feedback | Evaluaciones independientes señalan búsqueda bibliográfica simplista e incapacidad de autoevaluar fallas metodológicas. Es exactamente el anti-patrón a evitar: **el pipeline rígido** |
| **meta-pipe, otto-SR, SynthScholar, A4SLR, agentic-research** | Pipelines de systematic review con PRISMA/GRADE, y — clave — **human gates explícitos** en los puntos donde el LLM es débil. `meta-pipe` describe 10 etapas modulares con oversight humano obligatorio | Son *pipelines*. Su valor es la evidencia de dónde van los gates humanos |
| **SciFact** (AI2) | Dataset de claim verification con *rationale sentences*: la trazabilidad claim→evidencia a nivel de oración es el estándar del campo | Es un benchmark, no un sistema |
| **MLflow / DVC / Snakemake / Nextflow / CWL** | Tres capas distintas: *versionado de datos* (DVC), *tracking de experimentos* (MLflow), *orquestación reproducible con entornos fijados* (Snakemake/Nextflow/CWL) | Cada uno es un sistema externo completo. Se integran como capabilities, no se reimplementan |
| **ProvBook / Whole Tale / RO-Crate for runs** | Provenance a nivel de celda de notebook; *Tale* como research object ejecutable con entorno capturado | Pesados; su lección es el **environment digest** como requisito de reproducibilidad |
| **RASER, AGI pipeline, ORNL xLOOP** | Ejecución de agentes sobre HPC/Slurm: descomposición a jobs, monitoreo, diagnóstico y retry multi-capa; provenance cross-facility | Confirman que HPC necesita un *scheduler-aware* execution provider, no un `bash` tool |
| **LLMRouterBench / routing plateau / rutas de coste-calidad** | Existe un "plateau" de routers: la ganancia viene de features por-query, no de tendencias globales. Los routers aprendidos están limitados | **Conclusión para nosotros:** no construir un router aprendido. Routing *declarativo por capability+postura+presupuesto* |
| **MCP** | Protocolo estándar tools/resources/prompts para servers externos | No sirve como interfaz *interna*: no se puede imponer provenance dentro de una tool ajena |
| **Context engineering / memoria de agentes (surveys 2025–2026)** | La memoria se descompone en working/episodic/semantic/procedural; la fragmentación del campo es el problema | Confirma la separación de las tres memorias de §14 |

---

## 3. Lessons from gentle-shell / Pi

### 3.1 Infraestructura general reutilizable (transplantable)

| Capa | Mecanismo concreto | Evidencia | Coste de transplante |
| --- | --- | --- | --- |
| **Bootstrapping sobre Pi** | Launcher que construye la invocación a `pi` inyectando extensiones/packages vía `-e` | `runtime/gentle-shell-launcher.mjs` (`buildPiInvocation`) | Bajo — es exactamente lo que hace Feynman (`dist/pi/launch.js`) |
| **Protocolo de subagentes** | RPC asíncrono host↔hijo con eventos tipados (`TOOL_START`, `AGENT_END`…), `TaskRecord`, `TaskThread` | `lib/agents-protocol.ts:36,113`, `lib/agents-runner.ts`, `lib/agents-session-transport.ts`, `lib/agents-transcript.ts` | Bajo — es infraestructura de agentes pura, sin semántica de software |
| **Definición de agentes** | Markdown + frontmatter (`name`, `tools`, `thinking`, `async`, `defaultProgress`) | `assets/agents/gentle-ai-explorer.md`, Feynman `.feynman/agents/researcher.md:1-9` | Muy bajo — el formato ya es portable entre harness |
| **Contexto como presupuesto** | Regla de evidence-budget (≤3 lecturas, ~10k tokens), retornos de scout ≤~2k tokens, handoffs por archivo | `assets/orchestrator.md`, `assets/orchestrator-delegation.md` | Bajo y **crítico** para investigación |
| **Handoff por archivo** | El subagente escribe a disco y el padre lee; no se vuelca resultado intermedio al contexto | `assets/orchestrator-delegation.md`, Feynman `AGENTS.md` (Delegation rules) | Bajo — ambos harness convergen en esto independientemente |
| **Exposición dinámica de tools** | Tools "quiet" / activación selectiva para no inflar el contexto | `extensions/quiet-tools.ts`, `lib/quiet-tools-config.ts`, `lib/bounded-writer-admission.ts` | Bajo — es la base del modelo de capabilities lazy (§10) |
| **Routing de modelo declarativo** | Autoridad de routing por agente: `{ model, thinking }` con niveles de thinking normalizados | `lib/model-routing-authority.ts` (`THINKING_LEVELS`, `AgentRoutingEntry`) | Bajo — ya existe y es exactamente lo que pide §17 |
| **Skills registry** | Descubrimiento, indexado y resolución de skills con fallbacks declarados | `extensions/skill-registry.ts`, `assets/orchestrator-skills.md` | Bajo |
| **Sesiones** | Persistencia y agregación de sesión, captura de cambios, timeline | `lib/session-store.ts`, `lib/session-change-capture.ts`, `lib/session-timeline.ts`, `lib/session-aggregate.ts` | Bajo |
| **Política de background** | Trabajo en background con política explícita de admisión | `lib/background-subagents-policy.ts` | Bajo — investigación es intrínsecamente largo-horizonte |
| **Contratos versionados** | Contrato de proveedor *espejado con lock* | `contracts/review-provider-contract-mirror/provider-contract.lock.json` | Medio — pero es la idea correcta para versionar capabilities |
| **Chains declarativas** | Un archivo `.chain.md` con frontmatter declarando pasos y outputs por archivo | `assets/chains/4r-review.chain.md` | Muy bajo — **es el germen exacto de las "optional workflows"** |

### 3.2 Metodología específica de software development (no transplantar directo)

| Pieza | Qué es | Por qué no transplanta |
| --- | --- | --- |
| **ODD (authorize/explore/classify/track/implement/close)** | Workflow de desarrollo con tareas durables | Su *forma* (track antes de la primera escritura, evidencia por tarea, cierre por commit) sí sirve. Su *contenido* (feature branches, commits, PR) no. En investigación el "cierre" de una tarea es *evidencia registrada*, no un commit |
| **RDD / review authority / lineage** | Autoridad de revisión ligada a candados Git: lineage, revision, candidate, acknowledgement | Está acoplada a "el candidato es un commit o un PR slice". En investigación el candidato es un **claim o un artefacto**, y la autoridad debe resolver sobre el ledger, no sobre Git |
| **`native-review-cli.ts` (162 KB), `review-*` (30+ módulos)** | Maquinaria de review de código | Enorme y específica. Reutilizable conceptualmente la separación de revisión, no el mecanismo ni una supuesta independencia |
| **TDD obligatorio, work-unit commits, branch-first** | Disciplina de código | Se hereda **dentro** de una Actividad computacional, no como eje del sistema |
| **`odd-phase-inference.ts`** | Inferencia de fase desde tool calls para el label de UI | Es maquinaria de UX de desarrollo. En investigación sería inferir la *actividad* del ledger (lo cual sí tiene valor, pero es otro mapeo) |

### 3.3 Acoplado a la plataforma Pi

- `pi -e` / packages / `pi` manifest en `package.json` (`package.json` de gentle-pi, sección `pi`).
- Peer deps: `@earendil-works/pi-coding-agent`, `-ai`, `-tui`, `typebox`.
- Sesiones / compaction / branches.
- Telemetría y banner de arranque (`extensions/startup-banner.ts`, `lib/statistics.ts`).

**Conclusión de §3:** de gentle tomamos **el harness de agentes** (subagentes, presupuesto de contexto, handoff por archivo, routing declarativo, exposición dinámica de tools, chains declarativas). **No** tomamos su metodología de software ni su maquinaria de review de código.

---

## 4. Lessons from Feynman

### 4.1 Arquitectura conceptual: cómo convierte un agente general en research agent

Feynman hace cinco cosas, y ninguna es "agregar tools científicas":

1. **Reemplaza el system prompt** por un *contrato de investigación* (`--system-prompt` → `.feynman/SYSTEM.md`). Ese contrato no describe un workflow: define una **epistemología operativa** — evidencia antes que fluidez, separar observación de inferencia, declarar incertidumbre, citar con URL directa, marcar `blocked`/`unverified` en vez de frenar.
2. **Impone un espacio de nombres en disco** (slug + `outputs/`, `papers/`, `notes/`, `experiments/`, `outputs/.plans/`). Dos runs concurrentes no colisionan (`AGENTS.md`, *File naming*).
3. **Define cuatro subagentes que son posturas epistémicas, no cargos**: `researcher` (integridad: "URL or it didn't happen"), `writer` (no introduce afirmaciones nuevas), `verifier` (ancla cada claim a una fuente, verifica URLs vivas, elimina claims sin origen), `reviewer` (auditor adversarial con checklist de rigor). Los cuatro tienen *commandments* de integridad explícitos.
4. **Hace de la provenance un entregable**: `.provenance.md` sidecar obligatorio para `/deepresearch` y `/lit`, con contabilidad de fuentes y estado de verificación (`AGENTS.md`, *Provenance and verification*).
5. **Instituye una memoria de proceso longitudinal**: `CHANGELOG.md` como *lab notebook* local no versionado; `outputs/.plans/<slug>.md` como *working memory externalizada y viva*; y en `autoresearch`, un `autoresearch.jsonl` que registra cada iteración con su keep/revert — **memoria de caminos fallidos**.

Más la pieza de *sistema*: el **model router con exclusión de premium** (`dist/model/catalog.js`, `compareByResearchPreference`) que filtra modelos Pro-class para evitar coste desbocado. Es un harness de investigación que se protege económicamente por diseño.

### 4.2 Invariantes documentados de Feynman (relevamiento histórico)

Los estados y la palabra «verificación» de esta lista describen el vocabulario de esa referencia, no garantías adoptadas por este proyecto (§12.3).

1. **Un contrato epistemológico explícito** reemplaza el prompt genérico.
2. **Evidencia > fluidez**; estado honesto (`verified`/`inferred`/`blocked`) es obligatorio.
3. **Delegación invisible al usuario**: "Keep delegation internal; do not make the user manage it".
4. **Handoff por archivo** — los intermedios no vuelven al contexto del padre.
5. **Provenance by default** en los workflows de síntesis.
6. **Verificación como etapa separada del autor** (writer no cita; verifier cita).
7. **Un artefacto canónico por workflow**, con verificación de existencia en disco antes de responder.
8. **Aislamiento por slug** y nomenclatura que evita colisiones.
9. **Memoria longitudinal**: plan vivo + lab notebook + loop de experimentos en JSONL.
10. **Protección de coste** como decisión de arquitectura, no de operación.

### 4.3 Feynman-specific vs generalizable

| Concepto | Implementación Feynman | Abstracción generalizable | Observación |
| --- | --- | --- | --- |
| Contrato epistémico | `.feynman/SYSTEM.md` (42 líneas) | **Integrity policy** como artefacto versionado y por capa | Nosotros lo dividimos: política inmutable (core) + política por investigación |
| Rol `verifier` | Prompt + `fetch_content` para verificar URLs | **Checks con provenance** | Hacer auditable el resultado y su alcance, sin prometer corrección estructural |
| `.provenance.md` | Sidecar con contabilidad de fuentes | **Provenance sidecar como proyección del ledger** | Nuestro sidecar se *genera*, no se escribe a mano |
| `autoresearch.jsonl` | Loop acotado con keep/revert | **Failed-approach memory** + oráculo mecánico por benchmark | Es la semilla más valiosa y la más subexplotada |
| Esquema de paper por secciones | `alpha-sections.ts` (abstract…conclusion) | **Document schema registry por tipo de entregable** | Generalizar a review, informe técnico, protocolo, preprint |
| Model routing anti-premium | `catalog.js:compareByResearchPreference` | **Budget governor** por investigación | Nosotros lo generalizamos a presupuesto con techo duro |
| Slug-based isolation | Prefijo `<slug>-` en todo archivo | **Research-scoped sandboxing** | Lo llevamos a la raíz de la investigación, no del run |
| Subagentes | 4 con `tools` acotadas | **Role-shaped verification postures** | Conservamos los 4 y agregamos `scout` (de gentle) |

### 4.4 Límites observados en el relevamiento histórico de Feynman

| Gap | Consecuencia | Nuestra respuesta |
| --- | --- | --- |
| En el alcance inspeccionado se observó provenance documental, no un contrato claim↔evidencia | Motiva consultas explícitas de soporte, contradicción e impacto | Proponer ledger con `EvidenceLink`, locator y versiones (§8, §12), sin inferir ausencia en otras versiones/productos |
| **Estado de verificación declarado en prosa** | El relevamiento encontró instrucciones por prompt, no una garantía científica | Checks registrados por dimensión/revisión y límites explícitos; ausencia de ejecución ⇒ `not_run` |
| **Nada de computación/experimento como provenance** | `replication` y `autoresearch` existen, pero los `runs` no producen un registro de derivación con entorno | **`Run` como entidad de primera clase con environment digest obligatorio** (§15) |
| **Modelo de sesión = espacio de trabajo** | La unidad es "el directorio donde corriste Feynman"; no hay jerarquía research→questions→artifacts | **`Research` como raíz durable con preguntas, ledger y manifiesto** (§6) |
| **Trazabilidad de figuras/tablas** | No modela "esta figura salió de este CSV que salió de este paper" | **Cadena de artefactos** (§13) |
| No se documentó en aquel relevamiento un ledger con gates de promoción | No basta para concluir que todo lo decida el agente | Aquí se proponen decisiones humanas según riesgo (§12.5) |
| **Sin colaboración** | Un usuario, una máquina | Abierto, pero el diseño filesystem-first lo hace posible (§20, OQ5) |

---

## 5. Additional References — qué piezas tomamos

### 5.1 Provenance y empaquetado

- **PROV-DM/PROV-O** → vocabulario base (`Entity`, `Activity`, `Agent`, `wasDerivedFrom`, `wasGeneratedBy`, `used`, `wasAttributedTo`). No inventamos semántica de provenance.
- **RO-Crate / Workflow Run Crate** → formato de **exportación** e interoperabilidad con repositorios (Zenodo/Dataverse). Se adopta el perfil *Run Crate* para `Run`, no para todo.
- **Nanopublications** → formato de **publicación de un claim** con su provenance, para poder citar una aserción como objeto independiente.

### 5.2 Agentes científicos

- **PaperQA2** → la evidencia de que contradicción y síntesis sobre literatura son mecanizables; su diseño *accuracy-first* (no cost/latency-first) es la política correcta para un RAG de investigación.
- **SciAgents** → la idea de anclar el razonamiento en una **ontología**. Nosotros la aceptamos *parcialmente*: vocabulario controlado de tipos de entidad y relación, sin exigir una OWL completa.
- **Coscientist / ChemCrow** → el patrón `tool == acción sobre el mundo`, con *dry-run* y confirmación. Aplicable a instrumentos, simuladores y HPC.
- **Aviary** → separación estricta entorno/agente: el *entorno* define el oráculo, el agente no lo define.
- **The AI Scientist** → caso de estudio negativo: pipeline rígido + peer review automatizado = autoconfirmación estructural. Justifica **D3** y **D6**.

### 5.3 Systematic review y evidencia clínica

- **meta-pipe / otto-SR / SynthScholar / A4SLR / agentic-research** → aportan algo decisivo: **dónde van los gates humanos**. Todos convergen en que screening, extracción de evidencia y evaluación de riesgo de sesgo requieren decisión humana registrada. Esto motiva proponer **`Decision` como entidad** y que ciertas transiciones de estado exijan firma humana (§12.5).
- Protocolos **PRISMA 2020 / Cochrane / GRADE** → no como workflow obligatorio, sino como **skill de método** + **plantilla de reporte** con checklist auditable. Un `chain` de systematic review es una capability/composición opcional.

### 5.4 Computación reproducible

- **DVC** (Apache-2.0) → versionado de datos sin meter blobs en git.
- **MLflow** (Apache-2.0) → tracking de runs (nuestro `Run` puede exportar a MLflow si el usuario lo quiere; no lo reimplementamos).
- **Snakemake / Nextflow / CWL** → orquestación con entornos fijados. Nuestro `compute.execute` puede **delegar** en ellos en vez de competir.
- **ProvBook / Whole Tale** → *environment digest* obligatorio; provenance a nivel de celda/step.

### 5.5 HPC

- **RASER / ORNL xLOOP / AGI pipeline** → un `compute` provider sobre Slurm necesita: descomposición a jobs, envío, monitoreo, diagnóstico multi-capa, retry, y **captura de provenance cross-facility**. Confirma que HPC es un *provider*, no una feature del agente (§15).

### 5.6 Model routing

- **LLMRouterBench / routing plateau** → los routers aprendidos tienen techo: generalizan tendencias globales, no aciertos por-query. **No construimos router aprendido.** Routing declarativo por `(capability, verification posture, budget)`.

### 5.7 Interoperabilidad

- **MCP** → frontera para capabilities de terceros no confiables. **No** interfaz interna (§10.5).

### 5.8 Claude Science — comparación documental acotada

> **Actualización (2026-11).** Esta sección sigue siendo comparación documental. La ingeniería inversa estática del binario instalado —mecanismos con evidencia `ruta:línea` y propuestas por paquete— vive en [`docs/research/2026-11-claude-science-reverse-engineering.md`](docs/research/2026-11-claude-science-reverse-engineering.md). Donde ambas difieran, manda el relevamiento del artefacto.

**Insumo público, no prueba empírica.** No se ejecutó Claude Science, no se midió superioridad de este diseño y no se infieren funciones ausentes del competidor. Las capacidades siguientes son las documentadas en las fuentes facilitadas para esta revisión:

| Fuente | Capacidad documentada / límite | Lección para este diseño |
| --- | --- | --- |
| [Claude Science](https://claude.com/docs/claude-science) y [anuncio](https://www.anthropic.com/news/claude-science-ai-workbench) | Workbench de investigación con herramientas y artefactos | Reutilizar herramientas y pipelines de laboratorio, no obligar a migrarlos a un workflow nuevo |
| [The Reviewer](https://claude.com/docs/claude-science/the-reviewer) | Revisión de resultados; no re-ejecuta análisis ni valida la elección del método | Registrar el alcance de cada revisión. Leer resultados no equivale a execution reproduction ni a aprobación metodológica |
| [Artifacts](https://claude.com/docs/claude-science/artifacts) | Paquete de artefacto y provenance; el execution log es autoridad sobre un script reconstruido | Conservar inputs, outputs, logs y entorno exactos; separar código propuesto, reconstruido y ejecutado (§13, §15) |
| [Modal](https://modal.com/blog/modal-integration-brings-scalable-compute-to-claude-science) | Integración de cómputo escalable | Grants explícitos de recursos, coste y acceso a datos antes de ejecutar; remoto solo por demanda (M5) |

**Ideas adoptadas como diseño:** comparar ramas alternativas sin borrar intentos; revisión incremental de deltas con dependencias invalidadas; paquetes de provenance exportables; grants de recursos con alcance y caducidad; integración de pipelines existentes. No implican implementación ni un benchmark ganado. Reconsiderar el detalle del adapter cuando exista una tarea real que una herramienta de laboratorio ya resuelva.

---

## 6. Architectural Principles

Los principios se ordenan por poder de decisión: cuando dos alternativas empatan, gana el principio de número más bajo.

| # | Principio | Consecuencia operativa |
| --- | --- | --- |
| **P1** | **Pi es el runtime, nunca la ontología.** Ningún concepto científico puede existir solo dentro de un prompt | Todo concepto relevante tiene representación en archivos. Un prompt *sugiere*, el ledger *define* |
| **P2** | **Historia append-only y revisiones legibles recuperables.** Sin autoridad oculta | SQLite es derivado; reconstruir exige snapshots y eventos consistentes, no solo releer archivos actuales (§11.3) |
| **P3** | **Checks acotados, versionados y auditables.** Sin check ejecutado ⇒ `not_run` | Ningún evento ni identidad de reviewer produce un `verified` científico global (§12) |
| **P4** | **Las capabilities son opcionales; la integridad no.** Ausencia de función no equivale a registro íntegro | Una función ausente deja checks `not_run`; hashes rotos, conflictos o permisos ausentes bloquean la operación afectada |
| **P5** | **Composición sobre configuración.** Un workflow es un camino sugerido, nunca un estado | No hay `research.phase`. Hay entidades y derivaciones; los chains se ofrecen |
| **P6** | **Checks mecánicos bajo límites explícitos.** Usarlos para las propiedades que sí comprueban | Comparador, supuestos, dominio, precisión, semillas y tolerancias quedan registrados; repetir no valida el método |
| **P7** | **Todo registro durable tiene identidad, versión y procedencia** | Los EvidenceLinks requieren además locator; un claim propuesto sin evidencia puede conservarse sin fingir soporte |
| **P8** | **El contexto es un presupuesto, no un contenedor.** Lazy loading, retornos acotados, handoff por archivo | Igual que gentle: nada entra al contexto sin justificar su coste (§10.4) |
| **P9** | **Separar revisión y registrar exposición, sin prometer independencia estadística** | Contextos y familias distintas pueden compartir datos, sesgos y errores. Comparar revisión ciega/expuesta en el estudio comparativo posterior a M1 |
| **P10** | **El humano decide en el nivel epistémico, no en el nivel de proceso** | El humano no aprueba "pasos"; aprueba/desafía **claims, decisiones y promociones** |
| **P11** | **Cada componente es un paquete independiente: nada se forkea, se vendorea ni se parchea** | Es lo que permite actualizar `gentle-ai`, `gentle-pi`, Pi o una capability **sin tocar código ajeno**, cada uno a su ritmo. El precio se paga en **contrato negociado y versionado** (§23): lo que no se paga en contrato se paga en acoplamiento oculto |

---

## 7. System Architecture

### 7.1 Vista de capas

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│  L4 · METHODOLOGY PACKETS            (opcional, declarativo, NO estados)     │
│   skills/ · prompts/ · chains/*.chain.md · templates/ · journal-templates/    │
│   ── enseñan secuencias; nunca las imponen ──                                 │
├──────────────────────────────────────────────────────────────────────────────┤
│  L3 · CAPABILITY FLEET               (opcional, contrato y límites)         │
│   lit.*      doc.*     evidence.*   figure.*   math.*                        │
│   data.*     code.*    compute.*    hpc.*      render.*    provenance.*      │
│   ── cada una: tools + manifest + contrato de provenance ──                   │
├──────────────────────────────────────────────────────────────────────────────┤
│  L2 · LEDGER / EPISTEMIC SUBSTRATE   (CORE — obligatorio)                    │
│   entities:  Question Source Asset Claim EvidenceLink Run Artifact Decision  │
│   edges:     Activity (Entity→Entity) — PROV-DM especializado                │
│   files:     md/json + snapshots + events.jsonl + index.sqlite derivado     │
│   ── autoridad de registros y checks, no certificado de verdad científica ──  │
├──────────────────────────────────────────────────────────────────────────────┤
│  L1 · AGENT HARNESS                  (CORE — heredado de gentle/Pi)           │
│   orchestrator · scout · worker · verifier · writer · critic                 │
│   delegation · context budget · file handoff · model routing → Pi            │
├──────────────────────────────────────────────────────────────────────────────┤
│  L0 · RUNTIME = PI                   (no se modifica)                        │
│   sessions(JSONL tree) · tools · extensions · skills · providers · MCP/SDK    │
└──────────────────────────────────────────────────────────────────────────────┘

        Sesión (L0, efímera)  ──promoción explícita──▶  Ledger (L2, durable)
                     ▲                                        │
                     └────────── hidratación de contexto ──────┘
```

### 7.2 Flujo de información

```mermaid
flowchart TD
  U[Researcher / Human] -->|conversa| S[Pi Session<br/>efímera]
  S -->|orquesta| O[Orchestrator]
  O -->|delega| A[scout / worker / verifier / writer / critic]
  A -->|llama| C[Capabilities L3]
  C -->|tool call| X[Externos: OpenAlex, arXiv, PDF,<br/>Python, Slurm, Pandoc...]
  C -->|emite derivación| L[(Ledger L2)]
  A -->|handoff por archivo| F[/Files/]
  F -->|ingesta| L
  L -->|contexto curado| S
  L -->|proyección| P[Manuscrito / Reporte /<br/>.provenance.md / RO-Crate]
  L -->|integridad y versiones| G{¿registro consistente?}
  G -->|no| NV[Promoción bloqueada: recuperar]
  G -->|sí| V[Checks por dimensión y versión<br/>pass / fail / inconclusive / not_run]
  H[Humano] -->|aprueba claims y decisiones| L
```

### 7.3 Contrato de las capas (quién puede tocar qué)

| Capa | Puede leer | Puede escribir | Puede delegar | Puede llamar red/compute |
| --- | --- | --- | --- | --- |
| L4 Methodology | L3, L2 | nada (solo propone) | no | no |
| L3 Capability | inputs declarados y autorizados | staging; promoción vía transacción del ledger | no | solo con grant efectivo, no basta manifest |
| L2 Ledger | registros/snapshots autorizados | eventos + revisiones/archivos mediante protocolo §11.3 | no | no |
| L1 Harness | L2, L4 | L2 vía L3 o vía ingesta | sí | solo a través de L3 |
| L0 Pi | solo superficies autorizadas | sesión y staging autorizado | sí, bajo grants | solo con grants del host (§15.3.1) |

**La regla dura:** una capability **nunca** muta el ledger directamente. Emite un *evento de derivación* con `uses`/`wasGeneratedBy` y el ledger decide. Es una frontera propuesta de admisión, no un sandbox demostrado. Ediciones manuales y tools directas deben reconciliarse (§11.3); sin controles efectivos del host no puede prometerse que sea imposible eludirla.

---

### 7.4 Composición con el harness de código — dos loops, un puente

**La premisa de composición:** cuando la investigación incluye software, se puede aprovechar disciplina de tests, cambios acotados y review de gentle. **[hipótesis]** Esa reutilización reducirá trabajo propio; el relevamiento de contratos no prueba su utilidad ni la integración en este proyecto. Una investigación sin código no necesita este loop.

```text
┌─────────────────────────────────────────────────────────────────────────┐
│  OUTER LOOP · Research epistemology        (el ledger · por research)   │
│                                                                         │
│   Question ──▶ Claim ──▶ EvidenceLink ──▶ Artifact ──▶ Manuscript      │
│                    ▲                                                    │
│                    │   PUENTE = Run                                     │
│                    │   { repo_id, base_tree, candidate_tree,            │
│                    │     changed_paths_digest, authority_revision,      │
│                    │     review_receipt, env_digest }                   │
│                    ▼                                                    │
│  INNER LOOP · Code subject                 (harness gentle · por repo)   │
│                                                                         │
│   workspace/staged/committed-range ──▶ candidate ──▶ review ──▶ receipt  │
│   tests · 4R lenses · lineage · correction · approved revision           │
└─────────────────────────────────────────────────────────────────────────┘
```

**Por qué NO hay conflicto de autoridad.** Ésta era la objeción real contra componerlos, y la evidencia la disuelve: la aprobación de gentle es **advisory y nunca autoriza delivery**.

> *"Gates are informational and unmanaged; ordinary repository policy decides delivery. ... Commit, push and release stay your call."* — `gentle-ai/internal/cli/review_facade.go:156-157`

Es decir: **gentle no reclama autoridad epistémica, solo produce evidencia de review.** El ledger sigue siendo la única autoridad sobre qué se cree. La relación es de *consumo*, no de competencia:

```text
review_receipt  ──▶  evidencia de revisión de código sobre un candidato concreto
```

**Regla propuesta: cada evidencia responde una pregunta distinta.**

| Evidencia del `Run` | Alcance y límite |
| --- | --- |
| Re-run / checksum / comparación de métricas con entorno capturado | Resultado de execution reproduction para esas versiones y tolerancias; puede reproducir un error |
| Sin comparación ejecutada | execution reproduction = `not_run`, aunque exista `env_digest` |
| Entorno o inputs incompletos | Conservar ejecución y limitación; un intento de reproducción no resoluble queda `inconclusive` |
| `code_review` | Receipt ligado al candidato; puede detectar bugs relevantes para el resultado, pero no prueba corrección ni validez científica |

Un test determinista prueba solo la propiedad codificada, bajo sus supuestos. Una revisión de código puede descubrir un bug científico que los tests no contemplaron; no es solo mantenibilidad. Ninguno sustituye methodological assessment. El software científico también puede publicarse y reutilizarse: el riesgo se declara por investigación, no se descarta por no ser comercial.

**Qué gatea entonces el review.** Default `advisory`; la política puede exigirlo para un deliverable reutilizable o por riesgo explícito del análisis. Un receipt favorable no sustituye tests ni evaluación del método. Una ausencia se muestra y bloquea solo el uso que lo requiera, no altera outcomes de otras dimensiones.

**Cobertura, no confianza global.** Una consulta propuesta `check_coverage(question, dimension, revision)` podría devolver cuántos resultados son `pass`, `fail`, `inconclusive` o `not_run`, con denominador y dependencias. No mide probabilidad de verdad ni compara superioridad frente a otros sistemas. Definir el comparador es tan importante como capturar su ejecución.

#### 7.4.1 Frontera de integración (lo que hay que respetar)

| Aspecto | Contrato verificado | Evidencia |
| --- | --- | --- |
| **Modo headless** | `--contract <schema_id>` + `--agent <agent_id>` → JSON estructurado por stdout, sin TUI | `internal/cli/review_facade.go:22-33, 130-183` |
| **Contrato de integración** | `ReviewIntegrationContractV2`; capabilities negociables vía `ReviewCapabilitiesV2` antes de invocar | `gentle-shell/lib/review-integration-v2.ts:1`, `internal/reviewerprovider/contract.go:253-305` |
| **Identidad del candidato** | `{RepositoryID, BaseTree, CandidateTree, ChangedPathsModesDigest, PolicyHash}` — **árboles Git, no commits** | `internal/reviewtransaction/candidate_identity.go:24-36` |
| **Selectores** | `workspace` \| `staged` \| `committed-range` \| `workspace-overlay` → **no hace falta commitear** para revisar | `internal/reviewtransaction/candidate_identity.go` |
| **Subject por lens** | El sujeto revisable es el par de árboles + manifiesto de paths + lens, con su propio hash | `internal/reviewtransaction/artifact_subject.go` |
| **Bootstrap no-git** | `PrepareReviewRepositoryRoot` detecta workspace sin versional y ejecuta `git init` | `internal/reviewtransaction/repository_bootstrap.go:15-46` |
| **Estado** | `<git-common-dir>/gentle-ai/review-transactions/`, por `lineageID`, dos tiers (log de eventos + snapshot compacto). **Fuera del repo**, relocalizable, N repos independientes | `internal/reviewtransaction/store.go:166-170`, `compact_store.go:65-72` |
| **Máquina de estados** | `review.status` devuelve `next_transition ∈ {execute, collect, stop}`; el host conduce el ciclo | `gentle-shell/lib/review-integration-v2.ts:279-289` |
| **Latencia / coste** | `review.start` ~120 s de timeout; otras ops ~25 s; múltiples llamadas a LLM. **Asíncrono obligatorio** — encaja con §15.5 | `internal/cli/review_facade.go:332-336` |

#### 7.4.2 Lo que deliberadamente NO se hace

**No se extienden los lenses de gentle.** Verificado en código: el conjunto es un `const` congelado de exactamente cuatro lenses de software, y el disparo es heurístico y específico de código:

> `REVIEW_LENS` = {risk, resilience, readability, reliability} · `FULL_4R_LENSES = Object.freeze([...])` · `LARGE_CHANGED_LINE_THRESHOLD = 400` · señales `executableChanged`, `hotPathChanged`, `changedLines` — `gentle-shell/lib/review-triggers.ts:22-45, 95-99`

Esa enumeración y esa política de disparo viven en **código**, no en assets. Extenderlas significa forkear Go + TypeScript, con coste alto y drift contra el release cadence de un tercero, y pone tu integridad de investigación detrás de una dependencia que no controlás. Además, `changedLines`/`hotPath` son señales **correctas** para software y **sin sentido** para un manuscrito.

**El reparto es entonces**

| Nivel | Quién revisa | Qué lenses | Por qué ahí |
| --- | --- | --- | --- |
| **Código** (análisis, simulación, repro) | **gentle** | 4R (risk/resilience/readability/reliability) | Sus heurísticas de disparo son las correctas para código |
| **Claims, evidencia, manuscrito** | **Nuestro `critic` + skills de método** | Lenses de dominio (rigor metodológico, validez estadística, integridad de citas) como assets Markdown + derivaciones del ledger | Es review epistémico, no de código. Es tuyo y debe evolucionar con tu dominio |

**Y no se confunde el modelo de tareas.** Las tareas de ODD de gentle (`odd/tasks/*.md`) rastrean el desarrollo de una *feature*; las tareas del ledger rastrean el avance hacia una *pregunta*. Ciclos de vida distintos, unidos por el `Run`. No se unifican.

---

## 8. Core Abstractions

Evaluación de cada concepto propuesto por el usuario con el criterio: **¿tiene ciclo de vida propio? ¿tiene rol de provenance propio? ¿algo se rompe sin él?**

### 8.1 Adoptados (core)

| Entidad | Definición | Ciclo de vida | Por qué es necesaria |
| --- | --- | --- | --- |
| **Research** | La raíz durable. Identidad, alcance, políticas, capabilities activas, presupuesto | Abre → activo → archivado | Es la unidad persistente (§6). Sin ella no hay continuidad de meses |
| **Question** | Una pregunta de investigación, refinable, sub-divisible, con estado (`open`/`answered`/`abandoned`) | Nace → refina → responde/abandona | Ancla el grafo. Una investigación es pregunta-céntrica, no artefacto-céntrica |
| **Source** | Obra bibliográfica con ID interno estable (`S-…`), independiente de DOI/citekey; identificadores externos, versiones y Assets se resuelven por separado (§22.2.1) | Descubierta → resuelta → usada → (retractada/reemplazada) | Ancla de procedencia externa, no autoridad de verdad; cambios y retiros requieren reevaluación |
| **Asset** | Recurso recuperable concreto y content-addressed (PDF, CSV, imagen, notebook, script, output) | Adquirido/creado → hasheado → referenciado | Todo lo que se puede leer, ejecutar o citar es un Asset. Es el puente entre "esto es un archivo" y el grafo |
| **Claim** | Aserción acotada con incertidumbre explícita; soporte y refutación viven en EvidenceLinks, checks en registros por versión | Propuesta → revisada / desafiada / retirada; sin escalera de verdad | Es la unidad epistémica. Todo el valor de la arquitectura depende de que exista |
| **EvidenceLink** | Relación Claim↔(Source\|Asset) de soporte/refutación o mención del claim, distinta de `CitationEdge` y de una mención bibliográfica, con `relation` (`supports`/`refutes`/`mentions`) y **`locator` obligatorio** (page/section/figure/table/sentence-span) | Creada → contestada → reemplazada | **El átomo de trazabilidad.** El locator es lo que separa "citado" de "verificable" (§12) |
| **Run** | Una derivación ejecutada: extracción, análisis, simulación, experimento, medición, re-ejecución. Con `params`, `env_digest`, `inputs`, `outputs`, `status` | Planificado → ejecutado → registrado → fallido/repetido | Es el `Activity` de PROV con carga científica. Hace la reproducibilidad una propiedad del grafo |
| **Artifact** | Entregable producido (figura, tabla, sección, reporte, dataset procesado). Distinto de `Asset` por tener **derivación entrante** | Generado → versionado → publicado | Permite la cadena `Paper→Figure→Extracted Data→Analysis→New Figure→Manuscript` (§13) |
| **Decision** | Decisión registrada con racional: qué se eligió, qué se descartó y por qué | Tomada → revisada → superseded | Memoria de caminos fallidos + gates humanos de PRISMA/meta-pipe. Barato de agregar, carísimo de perder |
| **Task** | Unidad de trabajo (estado de *proceso*, no de conocimiento) | Abierta → en curso → cerrada/bloqueada | Continuidad operativa. Lleva el peso que en gentle lleva `odd/tasks/*.md`, pero liviano |
| **CitationMention / CitationEdge** | Mención bibliográfica cruda y relación de cita resuelta, respectivamente (§22.2) | Capturada → pendiente/resuelta → revisada | Consultar referencias sin confundir cita con EvidenceLink de soporte/refutación ni con Collection |

### 8.2 Rechazados / fundidos (y por qué)

| Concepto propuesto | Veredicto | Razón |
| --- | --- | --- |
| **Paper** | **Fundir en `Source` (kind=paper) + `Asset` (el PDF parseado)** | Un paper *es* un tipo de fuente. Darle clase propia duplica el ciclo de vida de `Source` y de `Asset` sin agregar semántica. El "paper como documento estructurado" es un `Asset` con `parsed_schema` |
| **Hypothesis** | **Fundir en `Claim` con `falsifiable_by: Run`** | Una hipótesis es un claim que declara cómo se lo refutaría. El campo extra es una línea; una clase extra es una jerarquía que hay que mantener |
| **Observation** | **Fundir en `Claim` cuyo `EvidenceLink` apunta a un `Asset` de medición (o a un `Run`)** | Una observación es un claim con evidencia directa. La diferencia es el *origen* de la evidencia, no la naturaleza de la aserción |
| **Conclusion** | **Fundir en `Claim` con `role: conclusion` + `scope`** | Una conclusión es un claim con evidencia acumulada y alcance declarado. Lo que la distingue es el *grado de soporte*, que se deriva |
| **Evidence** | **Fundir en `EvidenceLink`** (la relación, no la cosa) | "Evidence" como sustantivo sin relación no significa nada: la evidencia es *evidencia de algo*. Modelar la relación evita un saco de cosas sueltas |
| **Analysis** | **Fundir en `Run` (kind=analysis)** | Es una derivación. Un tipo de Run, no una entidad |
| **Experiment** | **Fundir en `Run` (kind=experiment) + `falsifiable_by`** | Mismo argumento. La diferencia experimento/control está en los parámetros, no en la ontología |
| **Dataset** | **Fundir en `Asset` (kind=dataset) + procedencia** | Un dataset es un Asset con linaje. Distinguirlo no cambia ninguna operación |
| **Workflow** | **NO es entidad.** Es un `chain` (documento en L4) + un análisis de caminos del grafo | Un workflow que es estado mata **P5**. Un workflow que es plantilla es útil. La diferencia es si el sistema *bloquea* por no seguirlo |
| **Session** | **Entidad de tier efímero**, referenciada desde derivaciones | Existe, pero es *citable* (auditoría: "esto lo produjo la sesión X"), no *conocimiento* |
| **Memory** | **NO es entidad.** Son tres memorias (§14), una de las cuales *es* el ledger | Confundir memoria con entidad es lo que produjo el "memory module" como cajón de sastre en el landscape |
| **Tool** | **Descriptor de capability en el registro (L3)**, no nodo del grafo de investigación | Las tools son del sistema, no del conocimiento. Sí aparecen como `instrument` de una `Activity` |
| **Provenance** | **NO es entidad.** Es una propiedad del grafo | Modelar la provenance como objeto produce metadatos inconexos en vez de trazabilidad |
| **Agent** | **Descriptor en L1**; aparece como `wasAttributedTo` en las Actividades | El agente *firma*; no es una entidad de investigación |
| **Artifact** *(duplicado con Asset)* | Ver distinción arriba | La distinción `Asset` (entrada) vs `Artifact` (salida derivada) es la que permite cadenas verificables |
| **Table / Figure** | **`Asset` original o `Artifact` derivado con `kind`** | La extracción/digitalización produce un Artifact con celdas o estimaciones y provenance (§10.7); no se confunde con la imagen o los datos originales |

### 8.3 Relaciones (el vocabulario de bordes)

```text
Question  ──addressed_by────────▶ Run | Source | Claim
Source    ──has_asset───────────▶ Asset
SourceVersion ──cites───────────▶ SourceVersion | Source  (CitationEdge + mentions)
Asset     ──parsed_from─────────▶ Asset            (PDF → texto/figuras/tablas)
Claim     ──supported_by────────▶ EvidenceLink ──evidence_from──▶ Source | Asset | Run
Claim     ──derived_from────────▶ Claim            (síntesis)
Claim     ──contradicts─────────▶ Claim            (relación simétrica, explícita)
Claim     ──falsifiable_by──────▶ Run
Run       ──used────────────────▶ Asset | Source | CodeRevision
Run       ──generated───────────▶ Artifact | Claim
Artifact  ──derived_from────────▶ Artifact | Run | Asset
Decision  ──concerns────────────▶ Question | Claim | Source | Run
Task      ──advances────────────▶ Question | Claim | Artifact
```

Cada una de estas relaciones es una `Activity` (con su `agent`, `startedAtTime`, `instrument`), no solo un triplete. Así la provenance es completa y no se pierde el *cómo*.

---

## 9. Agent Architecture

### 9.1 El modelo elegido: 1 orquestador + 5 posturas

```text
                    ┌────────────────────────────┐
                    │      ORCHESTRATOR          │
                    │  (Pi parent session)       │
                    │  planifica · delega ·      │
                    │  sintetiza · entrega       │
                    └───────┬────────────────────┘
        ┌───────────┬───────┼────────┬────────────┐
        ▼           ▼       ▼        ▼            ▼
    ┌────────┐ ┌────────┐ ┌──────┐ ┌────────┐ ┌────────┐
    │ SCOUT  │ │ WORKER │ │VERIF │ │ WRITER │ │ CRITIC │
    │readonly│ │bounded │ │adver-│ │ synth  │ │ domain │
    │bounded │ │ writer │ │sarial│ │ no new │ │ review │
    │ return │ │compute │ │ sepa-│ │ claims │ │        │
    └────────┘ └────────┘ │ rado │ └────────┘ └────────┘
                          └──────┘
```

### 9.2 Por qué no más agentes

#### Test de admisión para delegar (al menos una razón suficiente, no tres requisitos simultáneos)

| # | Condición | Justificación |
| --- | --- | --- |
| **A1** | **Presupuesto de contexto**: la tarea leería más de ~10k tokens que el padre no necesita | Regla de gentle (`assets/orchestrator.md`). Es la razón #1 de delegar |
| **A2** | **Separación de revisión**: se necesita otro contexto y, si aporta, otra familia de modelo | Puede reducir autoconfirmación; registrar exposición a conclusiones del autor y posible error correlacionado (**P9/D3**) |
| **A3** | **Paralelismo real**: dos o más ramas independientes que no comparten escritura | Regla base: escritura single-threaded, lectura paralelizable |

**Anti-test:** *"¿Existe el rol en la literatura?"* → **no es admisible como razón.**

Las cinco posturas actuales satisfacen A1/A2/A3 así:

| Postura | A1 | A2 | A3 | Charter |
| --- | --- | --- | --- | --- |
| `scout` | ✅ | — | ✅ | Exploración read-only, retorno acotado con `path:line` |
| `worker` | — | — | — | Escritura acotada: código, extracción, cómputo. Una superficie de edición declarada |
| `verifier` | ✅ | ✅✅ | ✅ | Adversarial, contexto separado, checks mecánicos cuando correspondan |
| `writer` | ✅ | ✅ | — | Síntesis sin introducir claims nuevos (regla de Feynman `.feynman/agents/writer.md`) |
| `critic` | ✅ | ✅ | — | Review *de dominio* (rigor metodológico), distinto de verificación factual |

**Lo que deliberadamente NO es agente:** `analyst`, `coder`, `researcher`. Son *actividades del orquestador con la capability adecuada*. Promoverlos a agentes infla contexto y crea el problema que el usuario explícitamente quiere evitar ("no quiero multiplicar agentes innecesariamente").

**Regla dura de escritura:** un solo writer a la vez por investigación (single-threaded). Lectura/verificación en paralelo.

### 9.3 Qué info comparte un subagente

#### Siempre (el "brief" mínimo)
1. `research_id` y la(s) `question`(s) relevantes (con su texto, no su resumen).
2. La *superficie de edición permitida* (rutas repo-relativas o tipos de entidad), **nunca `.`**.
3. Los contratos de salida (qué entidades/artefactos debe producir, y con qué lo hace verificable).
4. La política de integridad activa (el contrato epistémico de la investigación).
5. Los `content_hash` de los inputs (no los inputs enteros) + **rutas** a los Assets.

#### Nunca
- La conversación completa del padre.
- El ledger entero (se consulta por query, no por volcado).
- Claims de otro investigador sin su provenance.

### 9.4 Cómo devuelve resultados

**Handoff por archivo, no por contexto** (convergencia independiente de gentle y Feynman):

```text
worker escribe:
  artifacts/<uuid>.md            ← el resultado
  derivations/<uuid>.json        ← el evento de derivación (máquina-legible)
devuelve al padre ≤ ~1.5k tokens:
  { ok, artifact_ids, claim_ids, derivation_ids, checks_run, checks_failed,
    blocked_reason?, next_step? }
```

El padre **nunca** ve el resultado completo en su contexto: ve la declaración de qué pasó. Si necesita contenido, lee el archivo. Esto es lo que permite investigación de meses sin explotar el contexto.

### 9.5 Cómo se preserva la provenance al delegar

**La delegación no rompe la cadena.** Reglas:

1. Toda Actividad lleva autoría atribuida; `session_id` es referencia de auditoría opcional, nunca requisito para recuperar el registro. Conservar inputs, salidas y checks sin consultar la conversación.
2. Cuando un `worker` produce un `Artifact`, la derivación incluye `used: [<input hashes>]` y `instrument: <capability_id>`. El padre **no re-declara** la derivación.
3. `CRITIC` y `VERIFIER` no sobrescriben el claim: emiten checks o contraevidencia sobre una revisión exacta. La vista de dependencias se actualiza (§12.3), conservando desacuerdos.
4. Si un subagente falla, se registra un `Decision`/`Task` con `blocked`, no se omite (**lección directa de `SYSTEM.md` de Feynman**: "record the failure and still write the requested artifact with a clear Blocked or Unverified status").

### 9.6 Cómo se evita la duplicación de contexto

| Mecanismo | Origen | Efecto |
| --- | --- | --- |
| Regla de evidence-budget (≤3 lecturas, ~10k tokens) | gentle `assets/orchestrator.md` | El padre lee solo lo que necesita para decidir |
| Retorno de scout ≤ ~2k tokens con `path:line` | gentle (regla de evidence-budget) | Evita el "scout que devuelve todo" |
| Handoff por archivo | gentle + Feynman | Los intermedios no vuelven al contexto |
| `capability_describe` en vez de tools cargadas | nueva (§10.4) | El inventario de tools no infla el system prompt |
| **El ledger como caché de conocimiento** | nueva | Un hallazgo registrado se consulta junto con sus checks y versiones |

**[hipótesis]** Consultar registros y checks vigentes puede ahorrar contexto frente a reconstruirlos desde notas. El ahorro debe medirse a coste completo en M0b, incluyendo extracción, reconciliación y revisión; no se presume por disponer de un índice.

### 9.7 Comparación de alternativas de orquestación

| Modelo | Cuándo gana | Cuándo pierde | Veredicto |
| --- | --- | --- | --- |
| **Single agent + tools** | Research pequeño, contexto suficiente, alta cohesión | Research largo: presión de contexto y menor separación de revisión | Es el fallback correcto, no el default |
| **Orquestador + posturas (elegido)** | Research real, largo, con necesidad de verificación | Overhead de delegación en tareas triviales | ✅ Elegido. La delegación es **demand-driven** (A1/A2/A3), no estructural |
| **Pipeline rígido (AI Scientist)** | Benchmark reproducible, dominio fijo | Investigación real: el camino no se sabe de antemano | ❌ Anti-patrón (evidencia de evaluación externa del propio sistema) |
| **Enjambre de especialistas permanentes** | Problemas altamente paralelizables y homogéneos | Investigación exploratoria; duplica contexto y coordinación | ❌ Contradice "no multiplicar agentes" |
| **Debate multi-agente** | Desempate sobre juicios ambiguos | Coste 3–5×, convergencia a consenso no a verdad | ⚠️ Solo como `critic` acotado, nunca como mecanismo de prueba |

---

## 10. Tool Architecture

### 10.1 Tres capas de capacidad

| Capa | Nombre | Naturaleza | Test de admisión |
| --- | --- | --- | --- |
| **L0-cap** | **Primitive** | Operación de librería/proceso externo, sin razonamiento LLM interno. Ej.: resolver DOI, parsear PDF, ejecutar cálculo o enviar job | ¿Declara inputs, outputs, variabilidad, permisos y checks? Una API mutable o scheduler no es determinista por no usar LLM |
| **L1-cap** | **Method skill** | Instrucciones de *cómo razonar* sobre primitives para una clase de tarea. Sin código nuevo. Ej.: `systematic-review-method`, `dimensional-analysis`, `statistical-reporting`, `replication-protocol` | ¿Enseña un método sin agregar código? Si agrega código, es primitive |
| **L2-cap** | **Chain** | Composición declarativa y **opcional** de L0+L1, con contratos de artefactos entre pasos. Ej.: `lit-review → evidence-extract → synthesis → adversarial-review` | ¿Es una *sugerencia de camino*? Si es un *estado*, está mal modelado |

### 10.2 El manifest de capability (la pieza clave)

Cada paquete declara su contrato. Este manifest es lo que hace posibles **provenance automática, routing de modelo, presupuesto de contexto y type-checking de chains**:

```yaml
# capabilities/lit-search/capability.yaml
capability: lit.search
namespace: lit
version: 1.0.0
description: "Búsqueda bibliográfica multi-fuente (OpenAlex, Crossref, arXiv, S2)"
kind: primitive            # primitive | method | chain

produces: [SourceRef]      # tipos de entidad que emite
consumes: [Question, SearchStrategy]
emits_derivation: required # required | optional | none

determinism: external_snapshot # red mutable; no determinismo por ser API
network: required          # none | required | optional
auth: [openalex.key]       # opcional
cost: { model: none, tokens: 0, wall_s: 5, money: low }

model_profile:
  default: { model: fast, thinking: low }
  on_retry: { model: balanced, thinking: medium }

fallback_when_unavailable: "Registrar búsqueda no ejecutada; checks afectados not_run, sin invalidar evidencia previa"
limitations: "OpenAlex no cubre literatura no indexada; cobertura sesgada a STEM anglosajón"
```

Campos que hacen trabajo real:

| Campo | Qué habilita |
| --- | --- |
| `produces` / `consumes` | **Type-checking de chains**: una chain solo compone capabilities cuyos tipos encajan. Da flexibilidad sin rigidez |
| `emits_derivation` | El wrapper genera la derivación automáticamente. **La provenance no depende de que el agente se acuerde** |
| `determinism` | Declara variabilidad y límites; no basta para convertir un resultado en prueba científica (**P6**) |
| `fallback_when_unavailable` | Materializa **P4**: qué se degrada, explícitamente |
| `model_profile` | Routing de §17 sin acoplar a proveedor |
| `limitations` | Se expone al agente en `capability_describe` para que no use una tool fuera de su dominio |

### 10.3 Taxonomía de capabilities por namespace

#### Literatura
`lit.search` (multi-fuente) · `lit.resolve` (entrada normalizada → Source canónico o candidato pendiente; §22.2.2) · `lit.expand` (cited-by / references / co-citations) · `lit.similar` (recomendación) · `lit.corpus_search` (búsqueda **restringida a la bibliografía seleccionada** — crucial para escribir sin alucinar) · `lit.verify_citation` (¿el DOI existe, el título y año coinciden?) · `lit.retraction_check` (Retraction Watch / Crossref updates)

#### Documentos
`doc.fetch` (URL/DOI → Asset, con `content_hash`) · `doc.parse_pdf` (texto estructurado + layout) · `doc.sections` · `doc.figures` · `doc.tables` · `doc.equations` · `doc.ocr` (fallback escaneado) · `doc.references_extract` (→ menciones crudas + Asset; pasan por el resolver común antes de admitir Sources/edges)

#### Evidencia
`evidence.extract_claims` (LLM + locator obligatorio) · `evidence.link` (Claim↔Source con locator) · `evidence.verify_locator` (¿existe el pasaje en esa versión?; semantic support es otro check) · `evidence.detect_contradiction` (par de Claims → `contradicts`) · `evidence.grade` (fuerza de evidencia por método: PRISMA/GRADE-style scorecard) · `evidence.lineage` (query: qué sostiene qué, y qué se cae si retracto esta fuente)

#### Figuras / Datos
`figure.digitize` (imagen de gráfico → CSV con incertidumbre) · `figure.calibrate` (ejes, escalas, unidades) · `figure.roundtrip` (CSV → plot → tabla) · `table.normalize` (PDF table → esquema tipado)

#### Matemática
`math.sympy` (simbólico, resolución, simplificación, verificación de identidades) · `math.numeric_eval` · `math.dimension_analysis` (chequeo dimensional — barato y atrapa errores reales) · `math.unit_convert` · `math.linear_algebra` · `math.latex_render` / `math.latex_parse`

#### Datos
`data.python` / `data.r` / `data.julia` (ejecución en entorno fijado) · `data.stats` (tests con supuestos declarados) · `data.viz` (plot con datos referenciados) · `data.validate` (esquema, rangos, nulos)

#### Computación
`code.generate` (el agente escribe) · `code.test` (oráculo) · `code.debug` · `code.profile` · `compute.execute` (spec → Run) · `compute.container` · `compute.remote_ssh` · `hpc.slurm_submit` / `hpc.slurm_monitor` / `hpc.slurm_diagnose`

#### Escritura
`render.pandoc` · `render.latex` · `render.docx` · `bib.generate` (desde `sources/`) · `cite.resolve` (estilo CSL) · `manuscript.check` (¿cada número/claim del texto existe en el ledger?) · `journal.template` (skill + assets)

#### Provenance (integridad y consultas core; formatos avanzados opcionales)
`prov.emit` · `prov.query` · `prov.export_rocrate` (opcional) · `prov.diff` (¿cambió el resultado entre dos Runs?) · `prov.staleness` (¿este claim depende de un Asset que cambió?)

### 10.4 Cómo se registran y consumen (sin inflar el contexto)

**El problema:** con 60+ capabilities, cargar todas las tools destruye el contexto. La solución en dos pasos:

```text
System prompt contiene SOLO:
  namespaces: lit doc evidence figure math data code compute hpc render prov
  + tool: capability_search(query | namespace)
  + tool: capability_describe(capability_id)   ← devuelve manifest + schema de params
  + tools core: acceso acotado a archivos, ledger_* y delegación bajo grants
  (read/write/edit/bash directos no son bypass de permisos o provenance)

Cuando el modelo decide que necesita literatura:
  capability_describe("lit.search")  → manifest + schema   (~200 tokens)
  → la tool queda expuesta para el resto de la sesión
  (activación dinámica; Pi soporta exposición dinámica de tools)
```

Esto es la generalización de `extensions/quiet-tools.ts` + `lib/quiet-tools-config.ts` de gentle (`PI_PRETTY_SUPPRESSED_TOOL_NAMES`, `mergeDisabledTools`). Coste de contexto: **O(namespaces) + O(capabilities usadas)**, no O(capabilities totales).

### 10.5 MCP: frontera, no interfaz interna

| Uso | Veredicto |
| --- | --- |
| Capability interna del sistema | ❌ Pi extension (typed, provenance-aware, con manifest) |
| Capability de tercero / no confiable (instrumento, servicio, dataset ajeno) | ✅ MCP, envuelto por un adapter que hashea inputs/outputs y emite la derivación |
| Interfaz con otras instalaciones de Pi | ✅ SDK/RPC de Pi |

**Razón:** dentro de una tool MCP ajena no se puede imponer provenance ni declarar determinismo/coste. Envolviéndola, el *boundary* es auditable aunque el interior no lo sea. Es el mismo argumento que GROBID usa para invocar `pdfalto` GPL como proceso externo: la frontera de proceso define la frontera de obligaciones.

### 10.6 Código de un chain (declarativo, type-checked)

```yaml
# chains/literature-review.chain.md
name: literature-review
kind: chain
description: "Revisión de literatura con evidencia trazable y verificación adversarial"
inputs:  [Question]
outputs: [Artifact(kind=brief), Claim[], EvidenceLink[]]

steps:
  - id: scope
    capability: lit.search
    requires: [Question]
    produces: [SourceRef]
    checkpoint: none
  - id: acquire
    capability: doc.fetch
    requires: [SourceRef]
    produces: [Asset]
  - id: extract
    capability: evidence.extract_claims
    requires: [Asset]
    produces: [Claim, EvidenceLink]
    checkpoint: human_review          # ← gate humano si el research lo declara
  - id: synthesize
    capability: writer.synthesize       # postura writer
    requires: [Claim]
    produces: [Artifact(kind=brief)]
  - id: verify
    capability: evidence.review
    requires: [Claim, EvidenceLink]
    postcondition: "checks por dimensión, revisión y outcome: pass/fail/inconclusive/not_run"
    reviewer_separation: requested     # registra provisión y exposición, no independencia
```

#### Propiedades clave
- `checkpoint` es **declarativo por research**, no obligatorio por chain.
- `reviewer_separation` registra autor, reviewer, contexto expuesto y modelo; no demuestra independencia de errores.
- Un chain es **abandonable en cualquier paso**: el ledger queda consistente con lo que sí pasó. Eso es lo que lo hace "plantilla reutilizable" y no "estado obligatorio".

---

### 10.7 Extracción científica local-first (contrato propuesto)

**[compromiso]** Convertir documentos no equivale a reconstruir evidencia científica. El original y su versión/hash son el ancla; cada conversión conserva herramienta/versión, opciones, entorno, inputs/outputs y sus hashes, avisos y pérdidas conocidas. Un Markdown útil para lectura no se considera autoridad de layout, página o bbox. Decisión prevista: [ADR 0004](docs/decisions/0004-local-first-scientific-extraction.md).

#### 10.7.1 Conversión heterogénea y frontera del adapter

[MarkItDown](https://github.com/microsoft/markitdown) es un **candidato opcional Python**, invocado como proceso local o API estrecha sobre archivo/stream autorizado. Puede facilitar conversión heterogénea; no reemplaza a Docling por superioridad demostrada ni garantiza locators científicos. El adapter devuelve contenido, metadatos de conversión y limitaciones; no acceso libre al filesystem ni ejecución arbitraria.

Aplicar los grants de §15 a archivos, subprocessos, red, CPU/GPU, memoria, tiempo y tamaño de entrada/salida. Dependencias mínimas para el formato necesario; plugins, descargas de modelos, servicios cloud y modos OCR requieren autorización explícita, no se activan implícitamente por un archivo. Denegar red por defecto en la conversión local, incluyendo fetch de recursos embebidos. No instalar nada en esta revisión.

#### 10.7.2 Escalera de extracción y criterio de parada

| Orden | Vía preferida | Condición de escalamiento observable |
| --- | --- | --- |
| 1 | Datos originales estructurados: suplementos CSV/XLSX, datos del autor o fuente versionada | Ausencia, versión incompatible, estructura incompleta o acceso denegado documentados |
| 2 | Geometría/heurísticas locales sobre PDF o imagen | Celdas/series perdidas, layout ambiguo o error por encima del criterio predeclarado |
| 3 | OCR local o ML especialista | Baja fidelidad, símbolos/series sin resolver, falta de backend o presupuesto agotado |
| 4 | Ayuda humana acotada: calibrar, corregir región o transcripción | Límite de tiempo/correcciones alcanzado; conservar incertidumbre pendiente |
| 5 | Visión generalista **solo autorizada**, sobre recortes mínimos | Si falta grant o no resuelve, detener y devolver resultado parcial/pending, no inventar datos |

Registrar cada intento y razón del salto, errores observables, criterio de aceptación, latencia, tiempo humano, CPU/GPU/memoria, tokens y coste monetario conocido o desconocido. ML local puede evitar tokens de un proveedor, pero no es cómputo gratis ni necesariamente determinista: fijar modelo/pesos, opciones, semillas cuando apliquen y variabilidad observada. No eludir un presupuesto agotado cambiando de backend. Reconstrucción fiel y validez científica siguen siendo preguntas diferentes (§12.3).

#### 10.7.3 Tablas y gráficos: productos distintos

| Producto | Información que debe preservarse |
| --- | --- |
| Tabla extraída | Celdas y valores crudos, filas/columnas, encabezados jerárquicos, unidades, celdas fusionadas/spans, notas, vacíos y página/bbox; valores tipados/normalizados separados, nunca sobrescribir el original |
| Gráfico digitalizado | Imagen y recorte originales con hashes, página/bbox, puntos de calibración, ejes/unidades, escalas lineales/logarítmicas y transformaciones, series/leyendas, barras de error, valores estimados e incertidumbre por extracción |
| Corrección | Antes/después, región/celda/serie afectada, autor y motivo; conservar versiones y propagar incertidumbre al análisis |

No convertir una tabla nativa en imagen por defecto. No llamar «dato original» a puntos reconstruidos de un gráfico; tampoco inferir precisión de más decimales. Un roundtrip gráfico puede detectar una transcripción discordante, no validar el método del paper.

| Candidato documental | Uso a evaluar, no adopción |
| --- | --- |
| [pdfplumber](https://github.com/jsvine/pdfplumber), [Camelot](https://camelot-py.readthedocs.io/) | Geometría/tablas de PDF nativo, según estructura y líneas |
| [img2table](https://github.com/xavctn/img2table) + Tesseract | Tablas de imagen/escaneado con OCR local |
| [gmft](https://github.com/conjuncts/gmft) / Table Transformer o Docling | Detección/estructura mediante modelos especialistas locales |
| OpenCV | Preprocesado, detección geométrica, ejes y segmentación; no reconstrucción semántica garantizada |
| [WebPlotDigitizer](https://github.com/automeris-io/WebPlotDigitizer) | Candidato/referencia para calibración y digitalización; integración aún por evaluar |

Antes de elegir: evaluar licencia del código, dependencias, pesos y datos, modo de integración, formatos, recursos y permisos. No todos son MIT; no hay benchmark, instalación ni evidencia de calidad comparativa en este proyecto.

#### 10.7.4 Ecuaciones a LaTeX

**Prioridad:** TeX/MathML/JATS de la **misma versión** → extracción de región del PDF → OCR local de fórmula, por ejemplo [pix2tex / LaTeX-OCR](https://github.com/lukas-blecher/LaTeX-OCR), con la escalera anterior si no basta. La historia de [LaTeX en Docling](https://docling.ai/blog/20260315_00_the_latex_story/) informa otro candidato, no una comparación ejecutada. `pdftotext` no es backend de ecuaciones: el usuario reportó transcripción errónea, pero no se reprodujo su caso al no disponer aquí del documento.

Conservar `raw_latex` y `normalized_latex` separados, reglas de normalización, fuente/versión, página/bbox, etiqueta de ecuación, recorte/hash, herramienta/modelo/pesos/opciones y contexto de símbolos (definiciones, unidades y supuestos). Una fuente TeX de otra versión no se sustituye silenciosamente por la del PDF citado.

Separar **sintaxis/render**, **fidelidad de transcripción** frente al original y **validez matemática** bajo supuestos. Renderizar no demuestra ninguna de las otras dos. Compilar en sandbox con límites de recursos, sin shell arbitrario ni egress, archivos/macro-paquetes acotados y sin descargas implícitas. Convertir a SymPy es opcional para un check pertinente, nunca requisito para admitir LaTeX ni prueba general de validez.

#### 10.7.5 Ejemplos de aceptación prospectivos

Todos pendientes, sin ejecución ni umbrales de precisión medidos. Predeclarar comparadores y tolerancias antes del caso:

| Caso futuro | Observables exigidos | Evidencia |
| --- | --- | --- |
| M2: tabla PDF nativa con encabezados y spans | Original/hash, celdas crudas y normalizadas, unidades/locators; fallos y correcciones visibles, sin visión por defecto | Pendiente |
| M2: una fórmula acotada → LaTeX | Versión compatible o limitación, recorte/hash, raw/normalized y contexto; checks de render y fidelidad separados de validez | Pendiente |
| M3: un gráfico calibrado → tabla → análisis local | Series, escalas, calibración, barras de error/incertidumbre; Run de extracción y análisis con coste y grants | Pendiente |
| Escalamiento denegado o presupuesto agotado | Diagnóstico y salida parcial/pending; ningún envío no autorizado ni dato inventado; sin promoción de evidencia fallida | Pendiente |

---

## 11. Research State

### 11.1 La unidad persistente: respuesta

> **El `Research` es la unidad persistente. La `Session` es la unidad de interacción. El `Ledger` es la unidad de conocimiento.**

No se elige entre sesión y proyecto: son tres cosas distintas que las referencias confunden.

| | Session | Research | Ledger |
| --- | --- | --- | --- |
| Naturaleza | Conversación | Contenedor | Conocimiento |
| Duración | Horas | Meses | Meses, append-only |
| Registro | Pi JSONL | Manifest | Registros legibles + revisiones + events.jsonl |
| Descartable | Sí (compaction, pruning) | No | No |
| Consultable | No (por diseño) | Sí | **Es el índice de conocimiento** |

Feynman y gentle convergen en un error de escala: **su unidad durable es el directorio de trabajo de un run**. Feynman usa un `slug` por run (`AGENTS.md`); gentle usa `odd/tasks/<feature>.md` por feature. Ninguno modela *la investigación como un objeto que dura y acumula*. La primera vez que el usuario abandona un tema por tres semanas y vuelve, esa diferencia es la que decide si el sistema es útil.

### 11.2 Layout en disco

```text
<research-root>/                       # 1 investigación = 1 directorio
├── research.toml                      # identidad, alcance, politicas, presupuesto
├── capabilities.yaml                  # capabilities declaradas + activas
├── questions/
│   ├── Q-001.md                       # + frontmatter: status, parent, relates
│   └── Q-002.md
├── sources/
│   ├── S-<id>.json                    # registro portable o referencia a library; ID no derivado de DOI
│   └── views/                        # fichas Markdown generadas, no autoridad editable
├── corpus/
│   ├── objects/<sha256>               # content-addressed blobs (PDFs, data, imgs)
│   └── attachments/<slug>/            # assets parseados por paper
├── claims/
│   └── C-<short>.md                   # asercion + alcance + incertidumbre
├── evidence/
│   └── E-<short>.md                   # claim <-> source/asset + LOCATOR obligatorio
├── runs/
│   └── R-2026-03-04T12-00-00-<short>/ # params.json env.lock logs/ outputs/
├── artifacts/
│   └── A-<short>/                     # manifest + artefacto + referencias a ejecución exacta
├── decisions/
│   └── D-004-rechazo-modelo-turbulencia.md
├── tasks/                             # estado de proceso (liviano, tipo ODD)
│   └── T-007.md
├── notes/
│   └── sessions/                      # logs de sesion, lab notebook
├── manuscripts/
│   └── paper-01/  (paper.qmd, refs.bib, style.csl, figures/ ← symlinks o generados)
├── ledger/
│   ├── events.jsonl                   # APPEND-ONLY. Historia de transacciones/derivaciones
│   ├── revisions/                     # snapshots content-addressed recuperables
│   ├── staging/                       # transacciones pendientes; no evidencia admitida
│   └── index.sqlite                   # DERIVADO. Reconstruible. Descartable.
└── sessions/                          # referencias opcionales, nunca dependencia para recuperar
```

### 11.3 Persistencia recuperable (default reversible, no implementado)

**[compromiso]** Los registros científicos deben ser legibles y recuperables sin sesiones de Pi. **[default reversible]** Markdown para contenido argumentativo, JSON/JSONL para bibliografía estructurada (§22.2.1), snapshots inmutables + JSONL append-only + SQLite derivado. Las fichas bibliográficas Markdown y los exports BibTeX son proyecciones, no autoridades editables paralelas; YAML configura políticas/resolución. El doble write no se vuelve atómico por llamarlo «dos verdades»; el protocolo debe resolverlo antes de M1. Ni este protocolo ni su durabilidad están probados.

| Artefacto | Autoridad propuesta | Regla |
| --- | --- | --- |
| Archivos Markdown argumentativos y registros bibliográficos JSON/JSONL | Contenido actual según tipo, que puede contener una edición pendiente | Comparar con última revisión admitida antes de usar como evidencia; una edición bibliográfica vuelve al resolver común |
| `ledger/revisions/` | Bytes exactos de revisiones admitidas, por hash | Inmutables; necesarios para reconstruir historia, no solo índice actual |
| `ledger/events.jsonl` | Historia de transacciones y derivaciones | IDs estables, revisiones previas/nuevas, hashes, autor y versión de contrato; correcciones por eventos nuevos |
| `ledger/index.sqlite` | Ninguna autoridad científica | Proyección de commits consistentes, con watermark y hashes; nunca inventa eventos faltantes |

#### Protocolo propuesto de una escritura

1. Un escritor por research obtiene exclusión local. Genera `transaction_id` y `event_id` estables, declara revisiones base y prepara en staging bytes completos, manifiesto de hashes y derivación. El hash de revisión se calcula sobre contenido canónico excluyendo su propio campo de hash; guardar también hash de bytes para detectar cambios de formato. La regla canónica debe versionarse.
2. Valida referencias, grants y bases. Persiste snapshots y registro `prepare` append-only, con flush de archivos y directorio según la plataforma. Solo tras eso aplica reemplazos atómicos por archivo. No se presume atomicidad de varios archivos.
3. Tras comprobar todos los hashes, agrega `commit` de la transacción y lo persiste. Solo un commit completo hace sus revisiones admisibles. SQLite se actualiza después, con el watermark del commit. Reintentar usa los mismos IDs.
4. Al abrir, reindexar o promover evidencia, se reconcilia journal, snapshots y archivos. Los comandos propuestos `research check` y `research reindex` no existen aún. No se sirve una proyección parcialmente actualizada como íntegra.

#### Recuperación y conflictos que M1 debe probar

| Escenario | Recuperación especificada |
| --- | --- |
| Crash antes de `prepare` durable | Staging no admitido; conservar para diagnóstico o reintento explícito, sin inferir que ocurrió un Run |
| Crash entre `prepare` y reemplazos, o a mitad de varios archivos | Comparar hashes con bases/nuevos snapshots; completar idempotentemente solo si no hay edición externa. Si divergen, aislar conflicto conservando ambas versiones |
| Crash tras reemplazos y antes de `commit` | Archivos nuevos no son automáticamente admitidos. Usar prepare y snapshots para completar tras validar o registrar abort; no reescribir historia |
| Crash tras `commit` y antes de SQLite | Replay de commits completos desde watermark; índice descartable. Verificar archivos/snapshots contra manifiesto |
| Línea JSONL truncada o evento faltante | No saltarlo silenciosamente. Aislar cola incompleta; preservar bytes dañados y emitir recuperación trazable en segmento nuevo. Recuperar desde prepare/snapshot/backup si alcanza; si falta información, bloquear dependientes y pedir recuperación humana |
| Evento duplicado | Mismo ID y mismos bytes: replay idempotente. Mismo ID con payload distinto: corrupción/conflicto, nunca elegir por timestamp |
| Edición manual sin evento | Detectar hash distinto; conservar última revisión admitida y edición. Importar explícitamente como nueva revisión atribuida con diff y checks anteriores desactualizados; no fabricar ejecución retrospectiva |
| Archivo faltante o evento sin snapshot | Restaurar bytes exactos si existen en snapshot/backup. Si no, declarar revisión no recuperable; un índice o sesión no reemplaza evidencia perdida |
| Conflicto Git entre ramas | Preservar ambas historias y padres; detectar IDs reutilizados, commits faltantes y modificaciones del journal. Reconciliar por evento nuevo que elige o combina revisiones con decisión humana para contenido incompatible; nunca last-writer-wins ni borrar eventos para «limpiar» merge |

La reconstrucción exige validar IDs, orden/dependencias de transacciones, hashes y bases antes de regenerar SQLite. Una historia incompleta produce diagnóstico y bloqueo acotado, no una historia ficticia. Una copia portable incluye snapshots, archivos, eventos y referencias a blobs externos, no sesiones. La retención y backups deben respetar privacidad/licencias (§15.3.1).

**Alternativas y trigger:** event-sourcing puro simplifica una autoridad pero dificulta edición; archivos como única autoridad pierden historia de ejecución. Mantener este default solo si M1 demuestra recuperación de los escenarios y M0b no muestra coste de reconciliación desproporcionado. Si no, revisar autoridad/escritura antes de ampliar capabilities, preservando formato exportable y migración reversible.

### 11.4 Esquema conceptual de eventos

Ejemplo de payload de derivación, no del sobre transaccional completo (§11.3). `outcome` aquí describe la operación; los outcomes de checks son exclusivamente `pass/fail/inconclusive/not_run` y se registran por dimensión/revisión (§12.3).

```yaml
# ledger/events.jsonl  (una línea por evento)
{
  "id": "ev-0183",
  "ts": "2026-03-04T12:04:11Z",
  "type": "derivation",              # derivation | verification | decision | retraction | promotion
  "activity": {
    "kind": "extraction",            # search|fetch|parse|extraction|computation|experiment|measurement|simulation|synthesis|verification|replication
    "instrument": "evidence.extract_claims@1.2.0",
    "capability_version": "1.2.0"
  },
  "used":      ["asset:sha256:9f2c...", "source:S-004@v1"],
  "generated": ["claim:C-004", "evidence:E-004"],
  "agent":     { "id": "worker-3", "model": "provider/model-id", "session": "ses-77" },
  "env":       { "digest": "sha256:..." },        # solo para kind computacional
  "outcome":   "success",                          # success | failed | blocked | partial
  "note":      "Locators: p.4 §3.2, Figure 2b"
}
```

### 11.5 Escala

| Escala | Estrategia |
| --- | --- |
| < 1k entidades | Registros legibles + índice SQLite bibliográfico derivado para consultas estructuradas; grep solo como inspección auxiliar |
| 1k–100k | SQLite con FTS5 + el JSONL. Vector index **opcional** |
| > 100k | Sharding por Question / Topic; aún sin graph DB obligatorio |

**Regla:** el vector index y el graph DB son **aceleradores opcionales**. La verdad nunca vive ahí (**extensión de P2**). Los rangos de esta tabla son estimaciones no medidas; no justifican construir embeddings, sharding o graph DB antes de una necesidad observada en M5.

---

## 12. Evidence / Provenance

### 12.1 Las dos cadenas que el sistema debe poder responder

```text
Cadena A (bibliográfica)          Cadena B (computacional)
Claim                             Claim
  ↓ supported_by                    ↓ supported_by
EvidenceLink                      EvidenceLink
  ↓ evidence_from                   ↓ evidence_from
Source (DOI/arXiv)                Run  ──used──▶ Dataset(Asset) + CodeRevision
  ↓ has_asset                        ↓ generated
Asset (PDF)                       Artifact (CSV) ──used──▶ Run(analysis)
  ↓ locator                          ↓ generated
p.4 §3.2 Fig.2b                   Artifact (Figura) ──▶ Manuscript §4.2
```

**Ambas cadenas son el mismo tipo de estructura.** Eso es lo que hace que la arquitectura no esté sesgada hacia lo bibliográfico ni hacia lo computacional: la diferencia está en el `kind` de la Activity, no en el modelo de datos.

### 12.2 Qué es CORE (no negociable, sin red, sin servicio externo)

| Pieza core | Mecanismo |
| --- | --- |
| **Identidad** | `content_hash` (sha256) para Assets; ID interno estable para Sources, separado de identificadores externos, versiones y citekeys (§22.2.1) |
| **Admisión trazable** | El wrapper propone derivaciones; solo transacciones consistentes admiten revisiones. Archivos externos/manuales se importan con procedencia explícita |
| **Locator obligatorio** | Un `EvidenceLink` sin `locator` es inválido por construcción. `locator` = `{asset, selectors[]}` con selectores W3C Web Annotation: `FragmentSelector` RFC 3778 (página/región, la dirección estructural), `TextQuoteSelector` (payload tolerante) y `TextPositionSelector` solo ligado a una representación de texto versionada ([ADR-0006](docs/decisions/0006-structural-locators.md)) |
| **Checks versionados** | Cada check refiere sujeto/revisión, dimensión, método y resultado. Identidad distinta del autor no determina validez |
| **Inmutabilidad y corrección** | `retract` / `supersede` como eventos nuevos. Invalidación de dependencias exige reevaluación, no declara falsos todos los descendientes |
| **Comparación mecánica acotada** | Re-ejecutar y comparar con criterio predeclarado para execution reproduction; dominio y método siguen requiriendo evaluación (**P6**) |
| **Consultas de linaje** | `lineage(claim)` → cadena registrada; `impact(source)` → dependientes a reevaluar; `staleness(claim)` → inputs/revisiones cambiados y checks afectados |
| **Salida legible** | Export mínimo de archivos, eventos y revisiones sin Pi. RO-Crate es capability posterior, no requisito core |

### 12.3 Contrato de comprobación: dimensiones, resultados y vigencia

**[compromiso]** No existe un `verified` científico global. Registrar cuatro dimensiones separadas, sin promedio ni escalera automática:

| Dimensión | Pregunta | Qué no demuestra un `pass` |
| --- | --- | --- |
| **locator validity** | ¿El pasaje/objeto citado existe y coincide en la versión exacta indicada? | Que implique el claim o que la fuente sea correcta |
| **semantic support** | ¿Ese contenido apoya, refuta o solo menciona esta aserción, bajo este alcance? | Validez causal, calidad del estudio o ausencia de contraevidencia |
| **execution reproduction** | ¿Una ejecución registrada reproduce el resultado bajo entorno, entradas y comparador declarados? | Que datos, código o método sean adecuados; pueden repetir el mismo error |
| **methodological assessment** | ¿Se evaluaron supuestos, diseño, incertidumbre, sesgos y alcance inferencial? | Una prueba definitiva de verdad, ni una aprobación generalizable fuera del alcance revisado |

Cada check tiene outcome **`pass` / `fail` / `inconclusive` / `not_run`**, razón y evidencia. `not_run` significa no ejecutado (incluido no aplicable, con razón); `inconclusive` significa intentado sin resolución suficiente. El outcome dice si el criterio del check se cumplió, no si el claim es verdadero. Un check de semantic support puede dar `pass` sobre un link `refutes`: el pasaje sí refuta la aserción. No se colapsan ambas cosas en un status.

Registro conceptual mínimo: `check_id`, dimensión, sujeto y revisión/hash, revisiones de inputs/dependencias, criterio y versión del procedimiento, autor/reviewer y exposición a resultados previos, herramienta/modelo y versión, fecha, evidencia, outcome y limitaciones. Una aprobación humana es una decisión atribuida y acotada, no un quinto certificado de verdad.

```text
Claim@v1 + EvidenceLinks@v1 + Inputs@hash
  ├─ locator validity: pass            (pasaje existente)
  ├─ semantic support: fail            (cita no implica causalidad)
  ├─ execution reproduction: pass      (repite el cálculo)
  └─ methodological assessment: fail   (confusión no controlada)
Cambio de input/claim/método → nueva revisión → checks afectados pendientes
                                             (not_run para la nueva versión)
```

El historial conserva los resultados antiguos sobre sus versiones. Una revisión incremental reutiliza solo checks cuyas dependencias y criterio no cambiaron, mostrando qué se reusó y por qué. Cambios de versión, código, parser, modelo, entorno o fuente invalidan su aplicabilidad según dependencias; no se arrastra un `pass` silenciosamente.

**Contraevidencia y resultados nulos.** Coexisten links `supports` y `refutes`; se conservan búsqueda, exclusiones, contradicciones e incertidumbre, no solo el camino elegido. Un resultado nulo es un resultado del Run, no un fallo de ejecución ni prueba de ausencia de efecto: registrar potencia, intervalos, tamaño de efecto y límites antes de interpretarlo. Un método inválido puede reproducirse perfectamente. Un desacuerdo de reviewers se conserva con sus razones, sin votación que lo convierta en verdad.

**Retiro de fuente no equivale a falsedad.** Registrar motivo y versión de retractación/corrección/indisponibilidad, preservar evidencia permitida y marcar dependientes para reevaluación. Puede retirarse un soporte sin refutar el claim, que quizá tenga otras fuentes. Una refutación exige evidencia propia; abandonar un code subject tampoco invalida por sí solo resultados capturados.

### 12.4 Qué es CAPABILITY (opcional, puede faltar)

`lit.verify_citation` · `lit.retraction_check` · `evidence.detect_contradiction` · `evidence.grade` (scorecard de fuerza) · `evidence.verify_locator` (locator validity; no semantic support) · `figure.digitize` con provenance de calibración · `prov.export_rocrate` · `prov.diff` entre Runs · integración con DVC/git-lfs para blobs grandes · captura de provenance de notebook · captura de provenance HPC/Slurm cross-facility.

**La prueba de la separación:** con todas las capabilities apagadas y sin red, el sistema debe poder (a) registrar claims y evidence links a mano, (b) mostrar checks por dimensión/revisión, incluidos `not_run`, (c) responder consultas de linaje, y (d) exportar Markdown. Todo lo demás es enriquecimiento.

### 12.5 Gates humanos (dónde y por qué)

La evidencia del landscape de systematic review (meta-pipe, otto-SR, SynthScholar, A4SLR) converge: **los gates humanos van en la extracción de evidencia y en la evaluación de riesgo de sesgo**, no en el paso "buscar".

En nuestro modelo un gate es una **postcondición declarada por el research**, no una etapa del sistema:

```toml
# research.toml
[gates]
claim_promotion = "human_confirmed"   # 'auto' | 'human_confirmed'
high_impact_claims = "human_confirmed" # claims de los que depende un Artifact publicado
screening_decisions = "human_confirmed"  # inclusion/exclusion de fuentes
code_review = "advisory"             # 'advisory' (default) | 'required' | 'ignore'
                                     # 'required' para deliverable o riesgo declarado
```

Un gate significa: el claim puede registrarse como propuesta, pero la publicación exige la decisión humana cuando la política lo declara, más los checks requeridos para ese uso. El humano ve contraevidencia, limitaciones y checks no ejecutados; puede autorizar una discusión explícitamente incierta, no convertirla en verdad. La integridad y los permisos no se pueden dispensar con una promoción.

---

## 13. Artifact Model

### 13.1 Asset vs Artifact

| | **Asset** | **Artifact** |
| --- | --- | --- |
| Origen | Adquirido o creado como insumo | **Producido** por una Activity |
| Ejemplos | PDF bajado, CSV crudo, imagen de figura, script | Figura generada, tabla, sección, reporte, dataset procesado |
| Derivación entrante | opcional (`fetch`, `parse`) | **obligatoria** |
| Re-derivable | Depende de acceso, versión y licencia | Solo si se conservaron inputs, ejecución y entorno; declararlo no prueba que se haya reproducido |
| Rol en provenance | Insumo identificado, con límites de acceso y procedencia | Nodo intermedio o entregable |

Esta distinción es lo que permite la cadena del enunciado:

```text
Paper(Source) → Asset(pdf) → Asset(figura recortada)
  → Run(digitize) → Artifact(CSV)  → Run(analysis) → Artifact(resultado)
  → Run(plot) → Artifact(figura nueva) → Manuscript §4.2
```

Cada flecha debe corresponder a una Activity registrada o a una laguna explícita; es un requisito de diseño, no cobertura observada.

### 13.2 Requisito de re-derivabilidad

Todo `Artifact` debe declarar su procedencia y **si/cómo puede regenerarse**, sin equiparar receta con reproducción observada:

```yaml
# artifacts/A-0042/manifest.json
{
  "kind": "figure",
  "output": "figure-2b.png",
  "regenerate": { "capability": "figure.roundtrip", "params": { "...": "..." } },
  "used": ["artifact:A-0039", "asset:sha256:9f2c..."],
  "run": "R-2026-03-04T12-00-00-ab12",
  "env_digest": "sha256:...",           # si aplica
  "code_revision": "sha256:...",         # bytes efectivamente ejecutados
  "execution_log": "runs/R-.../logs/exec.json" # autoridad; receta reconstruida separada
}
```

Un Artifact sin capacidad de re-derivación se marca `not_regenerable` — lo cual es honesto y **visible**. Esto es la diferencia entre "hay una figura" y "hay una figura que puedo volver a producir".

### 13.3 Figuras y tablas

- **Figure** y **Table** derivados son `Artifact` con `kind` y un `renderer` asociado; la imagen/tabla original se conserva como Asset de entrada.
- Una figura generada por código enlaza bytes ejecutados, revisión, inputs/outputs con hashes, entorno, comando y logs; código propuesto o reconstruido va etiquetado aparte. Si difiere del execution log, no reemplaza la ejecución registrada.
- Una figura **digitalizada** conserva original/recorte con hash y locator, calibración, escalas/unidades, series, barras de error y tabla de valores estimados (§10.7.3). `extraction_error_estimate` registra método, magnitud y límites, no un flag vacío; propagar incertidumbre hacia análisis y claims.
- Una tabla extraída conserva celdas/valores crudos, encabezados, unidades y spans; normalización y correcciones son derivaciones separadas (§10.7.3), no una sustitución del original.
- Un `Manuscript` referencia el Artifact versionado. El chequeo propuesto debe detectar números empíricos sin origen; no presume entender toda oración. Las excepciones y fallos se revisan, no se publican como auditoría completa.

### 13.4 Ramas, revisión incremental y promoción durable

**[compromiso]** Un paquete de provenance incluye revisión del artefacto, inputs, outputs, Run/log exacto, entorno y permisos efectivos, checks y limitaciones. Un script reconstruido para facilitar lectura se etiqueta como reconstruido; no se atribuye ejecución no registrada. La inspiración documental de Claude Science (§5.8) no es una prueba de que este paquete ya exista.

**[default reversible]** Las alternativas se registran como ramas de intentos con padre/base común y Decision de comparación: hipótesis, criterio, coste y motivo de elegir, descartar o mantener abiertas. No se borra una rama perdedora ni se exige recorrer un workflow. La revisión incremental examina delta y dependencias afectadas; si el alcance cambió, se amplía y no se hereda aprobación global.

Los outputs de herramientas nacen en staging temporal, bajo retención declarada. Promover exige selección explícita por agente autorizado o humano según política, hashes estables, procedencia, controles de privacidad/licencia y commit del protocolo §11.3. Registrar un evento de tool call no promueve todos sus archivos. Los outputs fallidos, nulos y contraevidencia relevantes también se conservan; un temporal no promovido no puede ser la única evidencia de un claim durable. Exportar o publicar es otra autorización, no consecuencia automática de promover.

---

## 14. Memory

### 14.1 Tres memorias que no deben confundirse

| Memoria | Naturaleza | Dónde vive | Duración | Qué la escribe |
| --- | --- | --- | --- | --- |
| **Working** | Conversación, tool calls, razonamiento | Pi session JSONL (+ compaction, branches) | Horas | Pi |
| **Epistemic** | Claims, evidencia, derivaciones, decisiones | El ledger (§11) | Meses | Capabilities vía wrapper |
| **Procedural** | Qué métodos funcionaron, qué caminos fallaron | `decisions/` + `notes/` + skills mejoradas | Meses | Agente + humano |

Y una cuarta, **opcional y derivada**:

| **Semantic accelerator** | Embeddings sobre corpus y ledger | Índice de vectores en disco | Reconstruible | Reindexado |

**La regla de autoridad:** *el ledger conserva registros y checks; los embeddings son caché, no evidencia científica.* Nunca al revés. El fracaso típico de sistemas RAG-como-KB es que la respuesta "no sé" se convierte en "alucino" cuando el índice está incompleto.

### 14.2 El puente sesión → ledger (promoción)

**Explícito y separado del registro de ejecución.** El wrapper registra lo ocurrido; la política determina qué outputs se promueven de staging a durable (§13.4).

| Qué | Cuándo se promueve | Cómo |
| --- | --- | --- |
| Asset creado por una tool | Solo tras selección/promoción autorizada | Wrapper registra ejecución; transacción admite bytes y procedencia |
| Claim extraído | Se puede conservar como propuesta, sin soporte certificado | Links/checks se registran por separado; locator no demuestra semantic support |
| Claim de alto impacto | **Requiere promoción humana** | Gate de §12.5 |
| Decisión de diseño/metodológica | Cuando el agente o humano la declaró | `decision` event |
| Nota libre | Nunca (queda en `notes/`) | Decisión humana |
| Razonamiento del agente | **Nunca** | Queda en la sesión, se descarta con ella |

**Por qué las notas libres no se promueven solas:** porque el ledger debe distinguir propuestas, observaciones, checks y decisiones de la investigación, sin certificar verdad por admisión. Si todo entra, nada vale. Ésta es la lección que ni gentle ni Feynman aplican: ambos aceptan que el `CHANGELOG.md` y el plan se conviertan en la memoria de facto, y esos son **proceso**, no **conocimiento**.

### 14.3 Memoria procedural: caminos fallidos

La pieza más subexplotada de Feynman es `autoresearch.jsonl` (registro por iteración con keep/revert). Generalizada:

```jsonl
{"ts":"...","hypothesis":"C-012","attempt":"R-0201","params":{...},"oracle":"bench-x","result":0.71,"baseline":0.69,"decision":"keep","evidence":"runs/R-0201/outputs/metrics.json"}
{"ts":"...","hypothesis":"C-013","attempt":"R-0202","params":{...},"oracle":"bench-x","result":0.52,"baseline":0.71,"decision":"revert","why":"divergencia numérica; ver logs"}
```

Esta memoria es **la que evita re-explorar caminos muertos** — el coste oculto más grande de una investigación de meses. Y es *queryable*: `failed_attempts(question=Q-003)`.

---

## 15. Optional Computational Layer

### 15.1 El principio

> **Coding y compute son capabilities opcionales. Sus checks mecánicos no sustituyen semantic support ni methodological assessment.**

La arquitectura conceptual **no** es `Coding Agent + Scientific Tools`. Es `Research Agent` con un namespace `compute.*` que aparece cuando se necesita.

### 15.2 Activación demand-driven (sin "modo")

Cómo se evita que la cadena de tooling de código aparezca en una investigación bibliográfica **sin** introducir un modo:

1. **Lazy exposure** (§10.4): el modelo ve el namespace `compute`, no 25 tools. `capability_describe` las materializa al usarlas.
2. **Declared set** en `capabilities.yaml`: la investigación declara qué está *disponible*, no qué está *activo*. La distinción importa: disponible ≠ cargado.
3. **Sin gate de modo**, pero con autorización: el orquestador puede solicitar `compute.execute` cuando lo necesite. Disponibilidad de una tool no concede permisos ni presupuesto.

Resultado esperado: bibliografía no carga HPC sin necesidad, y CFD solicita sus recursos/grants explícitos sin un modo de investigación obligatorio.

### 15.3 El contrato de ejecución

```yaml
# compute.execute spec
script: "solve.py"                 # o inline
inputs:  ["asset:sha256:...", "artifact:A-0039"]
env:
  provider: container              # local | container | remote_ssh | slurm | cloud
  image: "python:3.12@sha256:..."  # DIGEST obligatorio, no tag
  lockfile: "requirements.lock"
resources: { cpus: 16, mem_gb: 64, gpu: 0, wall_h: 6 }
outputs: ["result.csv", "field.vtk"]
oracle:                            # clave para P6
  kind: "metric_compare"           # metric_compare | checksum | schema | none
  expected: { "drag": 0.4231, "tol": 1e-4 }
```

El resultado es un `Run` con estado de ejecución, bytes/revisión del código realmente ejecutado (no solo script propuesto), comando/argv, cwd, parámetros, inputs/outputs con hashes, entorno/dependencias, semillas, logs, exit code, host y duración. Registrar también ejecución parcial, cancelación y fallos. `env_digest` identifica un entorno capturado; no basta para reproducirlo ni valida método. Sin intento, execution reproduction = `not_run`; si se intentó y faltan datos para comparar, `inconclusive` con razón.

El comparador declara dominio, unidades, baseline y versión, exactitud bit a bit o tolerancias absolutas/relativas, precisión y comportamiento ante NaN/missing. Para variabilidad estocástica declara semillas, repeticiones y criterio estadístico antes de observar resultados. Una tolerancia elegida después debe quedar como cambio de método, no como `pass` retroactivo. Un checksum o test de esquema no juzga si el modelo científico es adecuado.

#### 15.3.1 Grants antes de ejecutar (compromiso de diseño)

| Ámbito | Concesión explícita y límite |
| --- | --- |
| Archivos/procesos | Rutas de lectura/escritura, staging, ejecutables, cwd, mounts y subprocessos permitidos; sin acceso implícito al home ni a otros proyectos |
| Red | Destinos, protocolos, egress, uploads y datos que pueden salir; red apagada salvo grant. Llamadas al proveedor del modelo también transfieren datos |
| Secretos | Referencias a credenciales concretas por operación, inyección acotada, nunca bytes en prompts, eventos, logs o artefactos; revocación/caducidad |
| Compute/coste | CPU, RAM, GPU, duración, disco, concurrencia, dinero, colas/remoto, retry y cancelación. Reintentos consumen el mismo presupuesto |
| Privacidad/licencia | Clasificación de inputs/outputs, destinatarios, retención, redistribución y redacción. Hashes, nombres y locators pueden revelar información; `share: never` no es por sí solo un control de acceso |

Un manifest declara necesidades; el humano/política concede un grant versionado que el host debe hacer efectivo. Cambio de destino, recurso, input sensible o alcance requiere nueva autorización. Denegación bloquea la ejecución, no se evita con `bash` o una tool directa de Pi. Registrar grant y acciones efectivas sin secretos. Un contenedor no es por sí solo sandbox suficiente (mounts, red y credenciales también cuentan). Integridad core exige aplicar esta frontera, aunque el backend de cómputo sea opcional; no se afirma enforcement implementado.

### 15.4 Proveedores de ejecución

| Provider | Cuándo | Notas de diseño |
| --- | --- | --- |
| `local` | Primer backend de M3, tareas acotadas | No implica aislamiento; requiere grants efectivos y entorno capturado |
| `container` | Alternativa por demanda, no segundo backend obligatorio de M3 | Imagen por digest; mounts, red y secretos deben acotarse igualmente |
| `remote_ssh` | Máquina propia con más recursos | Captura de `host`, `uname`, `env_digest` remoto |
| `slurm` | HPC | Ver §15.5 |
| `cloud` | Elástico / GPU puntual | Coste declarado en el manifest → entra al budget governor |

**No reimplementar orquestadores:** si el usuario ya usa Snakemake/Nextflow, `compute.execute` puede *delegar* en ellos y capturar el *Workflow Run Crate* como provenance. Competir con ellos es trabajo perdido.

### 15.5 HPC como provider de primera clase (pero opcional)

La evidencia del landscape (RASER, ORNL xLOOP, AGI pipeline, onfield-assistant) dice que HPC necesita: **descomposición a jobs, envío, monitoreo, diagnóstico multi-capa, retry y provenance**. Eso es una interfaz, no una feature difusa:

```text
hpc.plan(spec)        → job graph (DAG de jobs Slurm con dependencias)
hpc.submit(jobgraph)  → run_ids[]
hpc.monitor(run_ids)  → estado, cola, uso de recursos
hpc.diagnose(run_id)  → clasificación de fallo (OOM | timeout | node fail | código | entorno)
hpc.collect(run_ids)  → outputs + logs + provenance cross-job
```

**Regla:** el agente no hace polling bloqueante. `hpc.monitor` es *query*, y el Run vive en el ledger con estado `queued/running/done/failed`. El objetivo es continuar mientras un job largo corre, recuperando su handle y outputs tras un reinicio. Se debe probar en M5; no es una capacidad implementada ni una comparación empírica.

### 15.6 Coding como capability heredada

Cuando una investigación necesita software, se aplica la disciplina de gentle **dentro del `Run`**:

- El código vive en el code subject (§15.7); `runs/R-XXXX/` conserva la ejecución y sus referencias exactas. No se crea un repo distinto por intento.
- Test-first donde hay un oráculo determinista (**P6**): RED → GREEN → refactor, con `code.test` como oráculo.
- El commit/branch es opcional y del usuario; lo que **no** es opcional es que el `Artifact` declare su `code_revision` (hash del script generador).
- Para usos de alto impacto la política exige los checks pertinentes y revisión humana del método; si no pueden ejecutarse se bloquea el uso o se documenta una excepción autorizada de alcance, sin simular un `pass`.

Esto hereda lo mejor de gentle (evidencia de verificación, tamaño de cambio acotado) sin arrastrar la maquinaria de review de código ni la obligación de commits por tarea.

### 15.7 El code subject y su ciclo de vida

Un **code subject** es un repositorio Git (o un directorio que se bootstrapea a uno, `repository_bootstrap.go:15-46`) que contiene el software de una línea de trabajo: un pipeline de análisis, un código de simulación, un conjunto de scripts de digitalización. Se materializa como unidad revisable, y como todo lo demás en este sistema **es opcional**: una investigación bibliográfica tiene cero code subjects.

```text
code/<subject>/                     ← repo Git independiente
├── .git/                           ← lineage de review propio (por RepositoryID)
├── src/  tests/  Makefile
├── environment.lock                ← lockfile → env_digest
└── (el harness de gentle opera AQUÍ DENTRO)
```

#### Su ciclo de vida, en tres actos

1. **Desarrollo bajo disciplina gentle.** Tests con oráculo determinista, cambios acotados, evidencia de verificación. El agente puede ser código generado por el modelo, pero el oráculo es mecánico (**P6**).
2. **Review advisory.** Se invoca `gentle_review`/`gentle-ai` en modo headless sobre el candidato (`workspace` o `staged` — sin necesidad de commitear primero). El resultado es un **receipt**, no una autorización.
3. **Registro en el ledger.** El `Run` que ejecuta ese código captura `repo_id`, `base_tree`, `candidate_tree`, `changed_paths_digest`, `authority_revision` y `review_receipt`, más su propio `env_digest`. **Ese es el puente (§7.4).**

#### Reglas de diseño

- **Operaciones largas durables.** La revisión guarda handle/estado propio; `pending_review` no sustituye el estado de ejecución del Run. El receipt se vincula al candidato exacto cuando llega. El diseño debe tolerar reinicio y cancelación, no depender del subagente o sesión viva.
- **Nada de review de código sobre no-código.** El engine de gentle no es domain-agnostic (su vocabulario de enforcement es `commit`/`branch`/`diff`/`pr`). Un manuscrito o un claim no pasan por ahí: pasan por `critic` + lenses de dominio.
- **Un repo por subject, no un mono-repo.** Como el estado de review se indexa por `RepositoryID` y vive en el git common dir, N subjects = N lineages independientes. Eso da aislamiento y permite abandonar un subject sin tocar los demás.
- **El code subject no es la investigación.** Es un *insumo revisable* de un `Run`. Si el code subject se abandona, la investigación sigue: no desaparecen sus registros ni se invalidan automáticamente resultados capturados. Se marca la pérdida de capacidad de reproducción cuando corresponda.

---

## 16. Writing Layer

### 16.1 El principio

> **El manuscrito es una proyección del ledger, no un documento paralelo.**

**[default reversible para M6]** Minimizar copia manual mediante referencias a revisiones fijadas y generación de cifras/tablas. Los valores manuales que sean necesarios deben declarar origen y revisión; no se promete detectar semánticamente toda copia. Un cambio del ledger propone un diff del manuscrito, no modifica silenciosamente una versión publicada.

### 16.2 Pipeline

```text
Ledger                        Manuscript
─────────────────────────────────────────────────────────────
sources/        ──generate──▶ refs.bib           (nunca a mano)
claims/         ──generate──▶ claims-map.json    + inline refs
artifacts/      ──copy/link─▶ figures/, tables/  (siempre por script)
runs/           ──export────▶ results.json       (números citables)
manuscripts/x/  ──render────▶ PDF | DOCX | LaTeX | HTML
```

### 16.3 Mecanismo de no-duplicación

| Problema | Solución |
| --- | --- |
| Números copiados a mano | Placeholders resueltos en render: `{{value:claim:C-004#mean}}` → se sustituye desde el ledger. Si cambia la revisión, se propone una actualización explícita con diff y nuevos checks pertinentes |
| Bibliografía desincronizada | `refs.bib` **se genera** desde `sources/`. Editarlo a mano es un error detectable (`bib.check`) |
| Figuras pegadas | El manuscrito referencia el Artifact por id; el build copia desde `artifacts/` |
| Tablas copiadas | Se generan desde el Artifact/Run por script versionado |
| Afirmación sin respaldo | Chequeo propuesto de claims empíricos y citas versionadas, mostrando soporte/refutación, incertidumbre y checks requeridos por el uso. No exigir «verdad verificada» ni prometer cobertura semántica total |
| Estilo de cita de revista | CSL por plantilla de journal; el estilo es un dato, no una decisión manual |
| Formato de salida | Pandoc con template de journal; `docx` para co-autores, `pdf` para envío |

### 16.4 Selección de herramientas y la trampa de licencias

| Necesidad | Elección | Por qué |
| --- | --- | --- |
| Conversión MD/LaTeX → PDF/DOCX/HTML | **Pandoc** (GPL-2.0+), invocado **como proceso externo** | GPL aplica al binario distribuido; invocarlo por CLI es agregación, no derivación. **No** enlazarlo ni bundlear `pandoc-wasm` en código propio sin revisar |
| Procesamiento de citas | **citeproc nativo de Pandoc** (≥2.11) | Evita `citeproc-js` (CPAL/AGPL), cuyo estado de licencia es objeto de discusión abierta (ver §18) |
| Estilos de cita | repositorio CSL (CC BY-SA 3.0) | Los `.csl` son datos; se distribuyen con atribución |
| Manuscritos reproducibles con código | **Quarto** (opcional) | Soporta `qmd` con cómputo embebido, multi-formato y manuscritos con notebook accesible. Es la opción si el usuario quiere "paper + código ejecutable" |
| Referencias bibliográficas personales | Integración con **Zotero** por su API/archivo, **no** embebiendo su código (AGPL-3.0) | Se evita el contagio AGPL manteniendo la frontera de proceso |
| LaTeX nativo | Plantillas `.tex` por journal | Cuando la revista exige clase LaTeX propia |

### 16.5 Esquemas de documento

Los esquemas de sección son **datos**, no código (generalización de `alpha-sections.ts` de Feynman):

```yaml
# schemas/preprint.yaml
kind: preprint
sections: [abstract, introduction, methods, results, discussion, limitations, conclusion]
required_evidence:
  results: "cada cifra debe trazar a un Artifact o Run"
  discussion: "claims empíricos trazan a versiones, contraevidencia, límites y checks; hipótesis se etiquetan"
style: { citation: csl, equations: latex, tables: booktabs }
```

Un `paper`, un `technical report`, un `systematic review protocol`, un `audit report` y un `replication package` son el mismo mecanismo con distinto schema. Así la escritura es **una capability, no el propósito del sistema** (requisito explícito del enunciado).

---

## 17. Model Routing

### 17.1 Diseño: declarativo, no aprendido

**Evidencia:** el landscape de routing (LLMRouterBench, *routing plateau*, surveys 2025–2026) muestra que los routers aprendidos generalizan tendencias globales y tienen techo. **Conclusión: no construimos un router aprendido.** El routing es **declarativo por `(capability, verification posture, budget)`**, con la autoridad resuelta por capas de configuración.

Esto además ya tiene precedente en gentle: `lib/model-routing-authority.ts` define `AgentRoutingEntry { model, thinking }` con niveles de thinking normalizados (`off…max`) y validación de IDs de modelo. Es exactamente el punto de extensión.

### 17.2 Tabla de routing (defaults)

| Clase de tarea | Perfil | Rationale |
| --- | --- | --- |
| Extracción estructurada (claims, tablas, metadatos) | Primero fuente estructurada y herramientas locales; modelo según ambigüedad y grant | Checks de estructura no prueban fidelidad ni validez; escalamiento acotado (§10.7) |
| Limpieza de OCR / normalización | `cheap` | Igual |
| Parseo de PDF | sin modelo | Determinista (**P6**) |
| Búsqueda bibliográfica | sin modelo (o `cheap` para reformular queries) | API + heurística |
| **Síntesis de literatura** | `strong` + thinking high | Ambigüedad alta, consecuencias altas |
| **Razonamiento matemático / teórico** | `reasoning` + thinking high/max | Donde el error es silencioso |
| **Coding / debugging** | `coding` | Modelo con aptitud de código |
| **Revisión adversarial** | `strong`, diversidad de familia si es útil/disponible | Registrar exposición y límites de separación (**P9 + D3**) |
| Critical review de dominio | `strong` + thinking high | Requiere juicio |
| Redacción y estilo | `balanced` | Coste/calidad |
| Render / formatos | sin modelo | Determinista |

### 17.3 Cómo se resuelve (precedencia)

```text
research.toml  >  capabilities.yaml  >  user settings (Pi)  >  defaults del sistema
```

Overridable por investigación, por capability y por postura. **El orquestador nunca hardcodea un modelo.** Y nunca se nombra un proveedor: se nombran *perfiles* (`fast`, `balanced`, `strong`, `reasoning`, `coding`) que un mapa de perfiles resuelve a modelos concretos.

### 17.4 Separación del reviewer (no independencia demostrada)

```text
verifier = resolve_profile(
    posture    = "verification",
    claim_risk = "high",
    exclude    = { model_family: author_model_family,
                   session:      author_session }   # contexto distinto
)
```

Dos decisiones de provisión auditables, no garantías estadísticas:
1. **Contexto separado**: registrar qué vio el reviewer; otra sesión puede contener la misma conclusión y anclar el juicio.
2. **Diversidad de modelo**: otra familia puede compartir entrenamiento, datos o fallos. No demuestra independencia.

Si no hay alternativa, registrar `same_model_family` como limitación, no inventar revisión independiente. Los outcomes siguen siendo por dimensión y versión (§12.3). El estudio comparativo posterior a M1 contrastará revisión ciega/expuesta y error compartido; ni esa muestra permitirá afirmar independencia general.

### 17.5 Budget governor

De Feynman (`dist/model/catalog.js` filtra modelos Pro-class) sale la lección; nosotros la generalizamos:

```toml
# research.toml
[budget]
tokens_total   = 50_000_000
money_total    = 200.00
per_run_max    = 20.00
on_exceed      = "stop_and_report"   # stop_and_report | degrade_to_cheap | block_new_work
```

Un bucle autónomo sin techo duro es un bug de diseño, no un riesgo operativo. El governor está en el mismo nivel de importancia que la verificación.

---

## 18. License / Reuse Strategy

Las atribuciones de licencias del relevamiento histórico no autorizan una nueva adopción. Para los candidatos científicos de §10.7 se exige evaluación de versión, dependencias, pesos y modo de integración; aquí no se ha realizado una auditoría legal ni un benchmark.

Tres modos de reutilización, distinguidos explícitamente:

- **R** = reutilizar **código** (copiar/vendorizar/depender).
- **A** = reutilizar **arquitectura/ideas** (diseño).
- **D** = usar como **dependencia externa** (binario/servicio/proceso).

| Proyecto | Licencia | Reutilización posible | Condiciones | Observaciones |
| --- | --- | --- | --- | --- |
| **Pi** (`@earendil-works/pi-coding-agent`, `-ai`, `-tui`, `peer-agent-core`) | **MIT** (v1.0.0, verificado en `node_modules`) | **R/A/D** | Ninguna relevante | Es el runtime. La base sólida |
| **gentle-pi / gentle-shell** (v4.0.0) | **MIT** (verificado `LICENSE` + `package.json`) | **R/A** | Atribución. Ojo: `TRADEMARKS.md` — la marca "Gentle" / "el Gentleman" no viene con la licencia | Subagentes, protocolo RPC, presupuesto de contexto, chains declarativas, routing declarativo |
| **gentle-ai** (Go) | **MIT** (verificado) | A (arquitectura de contratos versionados) · ⚠️ R limitado | La maquinaria de review está acoplada a Git/código | Reutilizar la idea de *contrato espejado con lock*; no el mecanismo |
| **Feynman** (`@companion-ai/feynman@0.5.24`) | `package.json` dice **MIT**; **no hay archivo `LICENSE` en el tarball** | **A** fuerte · ⚠️ **R requiere verificación legal** | El `license: MIT` es la única concesión en el artefacto publicado. Antes de copiar código, obtener confirmación (repo `github.com/Companion-Inc/feynman`) | Los prompts, skills y `.feynman/agents/*.md` son fuente (no compilados) → **reutilizables conceptualmente con altísimo valor** |
| **alpha-hub client** (`@companion-ai/alpha-hub`) | **MIT** (verificado) | **D** | La librería es MIT, pero el **servicio alphaXiv es propietario** y requiere cuenta | Acoplamiento a un servicio comercial: **no** hacerlo dependencia del core |
| **pi-subagents / pi-web-access / pi-docparser / pi-btw** | **MIT** (verificados) | **R/D** | Ninguna | Feynman ya demuestra que son componibles |
| **posthog-node** | **MIT** (verificado) | **D** | Telemetría: **no** enviar prompts, textos de papers, rutas (regla que Feynman ya documenta en `AGENTS.md`) | Si se usa telemetría, que sea opt-in y sin contenido |
| **Pandoc** | **GPL-2.0-or-later** | **D** (proceso externo) · ❌ R (linking/bundling) | Invocar por CLI = agregación. **No** enlazar la librería ni bundlear `pandoc-wasm` dentro de código propio sin decisión de licencia | Es la elección segura *precisamente* por ser proceso externo |
| **citeproc-js** | **CPAL-1.0 / AGPL-3.0** | ❌ Evitar | El estatus de la frontera API está en discusión abierta en su propio repo | **Alternativa:** citeproc nativo de Pandoc (≥2.11). Decisión de arquitectura, no de gusto |
| **Zotero** | **AGPL-3.0** | **D** (API/archivo) · ❌ R | No embeber código AGPL en producto MIT sin abrir el producto | Se integra por API/`.bib`/`zotero.sqlite` en modo lectura |
| **Quarto** | **MIT** (CLI) — *verificar antes de bundlear* | **D** | Si se bundlea el binario, confirmar licencia y avisos de terceros | Opcional. Da "paper + código ejecutable" |
| **CSL styles** (`citation-style-language/styles`) | **CC BY-SA 3.0** | **D** | Atribución; los `.csl` compartidos heredan share-alike | Son datos, no código: no contaminan el licenciamiento del software |
| **LaTeX** | **LPPL-1.3c** | **D** | Ninguna para uso; ojo si se distribuye una clase modificada | |
| **GROBID** | **Apache-2.0** | **D** | Invoca `pdfalto` (GPL) como proceso externo; GROBID documenta que considera correcto ese límite | Buena referencia de cómo justificar una frontera GPL |
| **Docling** | Licencias de código, dependencias y pesos por evaluar para la versión elegida | **A/D candidato** | No descargar ni adoptar sin evaluación y permisos | Candidato local de layout/tablas/fórmulas, no ganador medido (§10.7) |
| **Marker** | Código Apache-2.0 (desde v2.0.0); **pesos Surya bajo OpenRAIL-M modificada** con umbrales de ingresos/uso | ⚠️ **D** con cuidado | La restricción está en los **pesos**, no en el código: un producto comercial puede violarla | Riesgo real: el mismo stack puede cambiar de licencia por el modelo, no por el código |
| **PyMuPDF** | **AGPL-3.0** o comercial | ❌ Evitar | AGPL contamina si se distribuye | Candidatos alternativos: **pdfplumber**, **Camelot**, **gmft**; evaluar versiones, dependencias y pesos, sin atribuirles licencia uniforme |
| **Tesseract** | **Apache-2.0** | **R/D** | Ninguna | Fallback OCR |
| **SymPy / NumPy / pandas / scikit-learn / matplotlib** | BSD-3 / BSD-3 / BSD-3 / BSD-3 / PSF-like | **R/D** | Atribución mínima | Base matemática y de datos |
| **R** | **GPL-2.0 / GPL-3.0** | **D** (proceso externo) | Igual que Pandoc: invocar, no enlazar | |
| **Julia** | **MIT** | **D** | Ninguna | |
| **SQLite** | Dominio público | **R/D** | Ninguna | **Índice derivado**, nunca la verdad |
| **DuckDB** | **MIT** | **R/D** | Ninguna | Para analytics sobre el ledger si crece |
| **MLflow** | **Apache-2.0** (Linux Foundation) | **D** | Ninguna | Export opcional de `Run` |
| **DVC** | **Apache-2.0** | **D** | Ninguna | Versionado de blobs grandes como alternativa a content-addressing propio. Nota: mantenido por lakeFS desde nov-2025 |
| **Snakemake / Nextflow / CWL** | MIT / Apache-2.0 / Apache-2.0 | **D** | Ninguna | Delegación, no reimplementación |
| **OpenAlex** | **CC0** (excepción: snapshot MAG-format bajo ODC-BY) | **D** | Atribución *apreciada*, no requerida | Fuente de literatura por defecto: sin fricción legal |
| **Crossref REST** | Metadatos abiertos (política de acceso abierto) | **D** | Respetar rate limits / mailto polite pool | |
| **Semantic Scholar API** | API pública con key | **D** | Términos de uso; rate limits | |
| **arXiv API / Europe PMC / NCBI E-utilities** | Acceso abierto con condiciones de uso | **D** | Rate limits; NCBI exige identificación (`tool` + `email`); Feynman ya implementa `ncbi-rate-limit.ts` como precedente | |
| **OpenTelemetry** | **Apache-2.0** | **R/D** | Ninguna | Estándar para observabilidad, si se agrega |
| **PROV-O / PROV-DM** (W3C) | Documento W3C, uso libre con atribución | **A/D** | Atribución | Vocabulario base |
| **RO-Crate spec** | **Apache-2.0** | **A/D** | Ninguna | Formato de export |
| **Nanopublication guidelines** | Documentación comunitaria | **A** | Citar | Formato de publicación de claims |
| **SciFact / PaperQA2 / Aviary / AI Scientist / ChemCrow** | Apache-2.0 / Apache-2.0 / Apache-2.0 / Apache-2.0 / MIT | **A** (todas) · D (PaperQA2 como componente) | Atribución donde corresponda | Son referencias de arquitectura; SciFact es benchmark, útil como test de `evidence.verify` |

### 18.1 Las tres advertencias legales que cambian decisiones de diseño

1. **Pandoc es GPL, y eso es bueno usarlo como proceso externo, malo enlazarlo.** → §16 opta por CLI.
2. **citeproc-js tiene licencia discutida (CPAL/AGPL) y su propia comunidad debate la frontera API.** → §16 usa citeproc nativo de Pandoc. Una decisión de licencia se convierte en una decisión de arquitectura.
3. **La licencia de código no cubre automáticamente pesos, dependencias ni distribución.** → Docling, MarkItDown, pdfplumber/Camelot y los backends de §10.7 son candidatos documentales, no un stack instalado o comparado. Evaluar cada versión, modelo y modo de integración antes de adoptarlos; la frontera de proceso tampoco sustituye esa evaluación.

### 18.2 Qué recomiendo reutilizar y cómo

| Qué | Modo | Prioridad |
| --- | --- | --- |
| Pi como runtime (packages, extensions, skills, sessions, providers) | **D** | P0 |
| Patrón de subagentes + frontmatter + handoff por archivo + RPC (gentle) | **A** | P0 |
| Contrato epistémico de Feynman (`.feynman/SYSTEM.md`, `AGENTS.md`) | **A** (reescrito) | P0 |
| Prompts de `researcher`/`verifier`/`writer`/`reviewer` de Feynman | **A** (adaptado, con evidencia diferida si el license no se confirma) | P0 |
| Chains declarativas con `assets/chains/*.chain.md` (gentle) | **A** | P1 |
| Routing declarativo `{model, thinking}` (gentle) | **A** | P1 |
| Exposición dinámica de tools / quiet-tools (gentle) | **A** | P0 |
| ProvBook / RO-Crate Run Crate para captura de provenance | **A/D** | P2 |
| PaperQA2 como capability de corpus QA | **D** | P2 |
| Snakemake/Nextflow/MLflow/DVC como proveedores | **D** | P3 |
| **gentle-ai + gentle-pi como harness de código embebido** | **A + D** (no R de la maquinaria de review) | **P1** |

### 18.3 gentle-ai como harness de código embebido — veredicto

**Verdict: sí, con restricciones.** Es utilizable como harness de código embebido invocado por un host que no es Pi. Restricciones verificadas (detalle en §7.4.1):

1. El host debe hablar el protocolo negociado (`--contract` + `--agent`) para evitar la TUI y recibir JSON.
2. El sujeto debe modelarse como **delta** (base vs candidato). No revisa un directorio arbitrario sin baseline.
3. El host debe proveer el `<git-common-dir>` donde vive el store de review.
4. El host debe conducir la máquina de estados (`next_transition`) con un loop reactivo.
5. El host debe tolerar latencia larga y no bloquear (hasta 120 s por `start`).
6. **No extender los lenses** (están en código y son de software) — ver §7.4.2.

#### Reutilización recomendada

| Qué | Modo | Comentario |
| --- | --- | --- |
| El binario `gentle-ai` como harness de review de code subjects | **D** | Advisory por diseño; no hay conflicto de autoridad |
| El modo headless negociado (`--contract`) | **D** | Es la frontera de integración estable |
| El contrato `ReviewIntegrationContractV2` + capabilities | **A/D** | Versionado y lockeable |
| Los assets de los 4R review agents | **A** | Markdown, adaptables como referencia |
| La enumeración de `REVIEW_LENS` y la política de disparo | ❌ | En código, específicos de software |
| La maquinaria de ODD/RDD task tracking | ❌ | Ciclos de vida distintos al del ledger (§7.4.2) |

---

## 19. Example Research Scenarios

Seis escenarios conceptuales para buscar sesgos; no ejecutados. Si un caso exige cambios, revisar diseño y coste en lugar de afirmar universalidad del modelo.

### Caso 1 — Bibliográfica pura (`question → literature → evidence → synthesis`)

**Capabilities activas:** `lit.*`, `doc.*`, `evidence.*`, `render.*`.
**Compute:** ninguna. El namespace `compute` existe pero nunca se materializa.
**Flujo:** `Question` → `lit.search` (OpenAlex/S2/arXiv) → `doc.fetch` + `doc.parse_pdf` → `evidence.extract_claims` (LLM, con locator) → `evidence.link` → `writer.synthesize` → `verifier` adversarial (URLs vivas, locator correcto) → `Artifact(brief)` + `.provenance.md` generado.
**Verificación:** mecánica donde se puede (`doc.fetch` para URL viva, `lit.verify_citation` para DOI/título/año), modelo solo para "¿este pasaje respalda esta afirmación?".
**Novedad respecto de Feynman:** el resultado no es solo un `.md` con sidecar; es un conjunto de `Claim`s con `EvidenceLink`s consultables. Se puede preguntar *"¿qué afirma esto y con qué fuerza?"* y *"si esta fuente se retracta, qué se cae?"*.
**Gates humanos:** si `screening_decisions = human_confirmed`, la inclusión/exclusión de fuentes queda firmada.

### Caso 2 — Basada en figuras de papers (`papers → figures → digitization → tables → comparison`)

**Capabilities:** `doc.figures`, `figure.digitize`, `figure.calibrate`, `table.normalize`, `data.*`, `render.*`.
**Cadena:** `Paper(Source)` → `Asset(pdf)` → `doc.figures` → `Asset(figura)` → `Run(digitize)` → `Artifact(CSV)` + **`extraction_error_estimate`** → `Run(compare)` → `Artifact(tabla comparativa)` → `Manuscript`.
**Punto crítico:** los claims registran incertidumbre de digitalización y sus supuestos; no basta sumar un flag. Una segunda extracción compara error de extracción, no valida el método ni la verdad del claim. Checks por dimensión y versión, nunca `verified` global.
**Qué se pretende evaluar:** si la cadena `Asset→Run→Artifact` puede conservar y comunicar incertidumbre de extracción.

### Caso 3 — Teórica (`question → equations → reasoning → verification → conclusion`)

**Capabilities:** `doc.equations` según §10.7.4 si parte de una fuente, `math.dimension_analysis`, `math.latex_parse`, `render.latex`, más `lit.*` mínima; `math.sympy` solo para checks aplicables, no requisito de extracción.
**Cadena:** `Question` → `Claim` (conjetura, `falsifiable_by`) → `Run(derivation)` → `Artifact(derivation.md + latex)` → `Run(verify)` con oráculo **simbólico** (SymPy: ¿la identidad se sostiene?, ¿las dimensiones cierran?, ¿el límite da lo esperado?) → checks sobre `Claim@revision`, bajo supuestos declarados.
**Por qué importa:** es el caso que más tienta al workflow rígido ("primero la literatura, después las ecuaciones"). La arquitectura debe permitir entrar directo a la matemática.
**Checks:** SymPy y análisis dimensional comprueban propiedades bajo dominio y supuestos expresos; una identidad o dimensiones correctas no validan un modelo físico. Registrar límites y methodological assessment además del check mecánico.
**Riesgo detectado:** una derivación larga puede tener un error en un paso intermedio. Mitigación de diseño: el `Run(derivation)` puede declarar **pasos intermedios como Claims** con sus propias verificaciones — la granularidad de claim es una decisión abierta (§20 OQ2).

### Caso 4 — Experimental (`question → experiment → observations → data → analysis`)

**Capabilities:** `data.*`, `compute.*`, `code.*`, `render.*`, y quizá `hpc.*`.
**Cadena:** `Question` → `Claim(hipótesis, falsifiable_by: R-xxxx)` → `Run(experiment)` con `env_digest` obligatorio y outputs de instrumento → `Asset(observaciones, kind=measurement)` → `Run(analysis)` con oráculo `metric_compare` → `Artifact(tabla)` → `Claim` con links de soporte/refutación y checks por versión.
**Checks:** comparar dos Runs mide execution reproduction según tolerancias; repetir el mismo dato/entorno no asegura independencia y puede preservar sesgos. Registrar controles y evaluación metodológica por separado.
**Contraevidencia y nulos:** un link puede refutar un claim; un resultado nulo puede ser inconcluso y no demuestra ausencia de efecto. Ambos se conservan, sin marcar el Run como fallido si ejecutó correctamente.

### Caso 5 — Computacional (`question → literature → code → computation → analysis`)

**Capabilities:** `lit.*`, `code.*`, `compute.*` (local/contenedor), `data.*`, `render.*`, y si aplica `hpc.*`.
**Cadena:** literature para el estado del arte → `code.generate` + `code.test` (TDD, oráculo determinista) → `Run(computation)` con `env_digest` e imagen por digest → `Artifact(resultados)` → `Run(analysis)` → `Artifact(figura)` → eventualmente `Manuscript`.
**Qué se pretende evaluar:** si coding puede ser una **capability heredada**, no la arquitectura. El `Run` enlaza código y tests del code subject, pero el sistema no exige feature branches, PRs ni review de código.
**Presupuesto:** el `budget governor` es relevante: iteraciones de cómputo consumen tokens en debugging.

### Caso 6 — Completa (combinación)

**Capabilities:** casi todas.
**Cadena:** literature (Caso 1) → teoría (Caso 3) → modelo computacional (Caso 5) → validación experimental (Caso 4) → manuscrito con figuras de todas las fuentes (Caso 2 + §16).
**Qué se pretende evaluar:** si la estructura de grafo soporta evidencia heterogénea sin cambiar de modo. Una investigación completa no es seis workflows encadenados: es un grafo que crece.
**Punto de estrés real:** aquí el `Claim` de la conclusión depende de claims de teoría, cómputo y experimento. La consulta `lineage(claim=conclusion)` debe devolver el árbol completo, y `impact(source=X)` debe mostrar qué conclusiones dependen de una fuente retractada. **Esa consulta es la prueba de que el ledger no es decorativo.**

### 19.1 Matriz de revisión conceptual (no ejecución ni validación)

Expectativas de diseño: ✅ = compatibilidad prevista; ⚠️ = condición parcial; ❌ = ese escenario requiere código. No son resultados observados. «Sin red» presupone inputs ya disponibles y autorizados; no acceso universal offline.

| Requisito | C1 | C2 | C3 | C4 | C5 | C6 |
| --- | --- | --- | --- | --- | --- | --- |
| Funciona sin código | ✅ | ✅ | ✅ | ⚠️ parcial | ❌ | ⚠️ |
| Funciona sin red | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Unidad persistente = Research | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Trazabilidad claim→evidencia | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Verificación mecánica disponible | ✅ | ✅ | ✅✅ | ✅✅ | ✅✅ | ✅ |
| Sin estados obligatorios | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Incertidumbre propagada | — | ✅✅ | — | ✅ | ✅ | ✅ |

**Lectura de la matriz:** los símbolos expresan compatibilidad esperada o necesidad de capability, no checks `pass`. Los seis casos son hipótesis de cobertura; no se ejecutaron. No permiten concluir ausencia de sesgo disciplinar. M0b y los cortes posteriores deben buscar contraejemplos antes de expandir alcance.

---

## 20. Open Questions

Decisiones que **deliberadamente** deben quedar abiertas antes de implementar. Cada una con la tensión real y con las opciones.

**OQ1 — Markdown-como-verdad vs eventos-como-verdad.**
Elegimos Markdown para entidades y JSONL para derivaciones (§11.3). El riesgo de *dual-write* es real. Alternativas: (a) event-sourcing puro con proyecciones generadas (pierde editabilidad humana), (b) Markdown como única verdad con eventos derivados (pierde inmutabilidad), (c) la elegida, con `research check` como control.
*Default reversible vigente:* protocolo recuperable §11.3, sin last-writer-wins. M1 debe probarlo; revisar si el coste o recuperación fallan.

**OQ2 — Granularidad del `Claim`.**
¿Un claim por oración, por párrafo, por hallazgo? Oración = explosión combinatoria y mantenimiento insostenible. Hallazgo = se pierde el locator fino. Ésta es **la pregunta más profunda del diseño** y afecta directamente el coste de extracción.
*Opciones:* (a) claim por hallazgo con `locator` múltiple, (b) claim atómico con jerarquía `parent_claim`, (c) claim generado solo bajo demanda (al citar), (d) umbral adaptativo por tipo de investigación.

**OQ3 — Quién escribe el ledger: agente o humano.**
Si el agente auto-promueve claims, el ledger se contamina y pierde valor. Si todo requiere firma humana, se abandona el sistema por fricción.
*Default reversible:* conservar propuestas y evidencia conflictiva; promoción/publicación según riesgo. Nunca `verified` global, ni siquiera con firma humana.

**OQ4 — ¿Hace falta vector index / graph DB?**
Nuestra posición: son aceleradores opcionales, nunca la verdad. Pero el punto de quiebre de escala (§11.5) es una estimación, no una medición.

**OQ5 — Colaboración multi-investigador.**
El diseño filesystem-first lo hace *posible* (git), pero dos humanos editando `claims/` generan conflictos de merge semánticos. ¿CRDT? ¿ledger por investigador con merge por derivación?

**OQ6 — Modelo de ejecución de chains: ¿sugerir o conducir?**
Tensión entre composición y autonomía. ¿El orquestador *sigue* un chain paso a paso, o lo *usa como inspiración* y decide en cada paso? Lo segundo es más fiel a P5, pero más caro y menos predecible.
*Nota:* Feynman resuelve esto con prompts de workflow (rígido); gentle con `chains/*.chain.md` (declarativo). Ninguno tiene evidencia empírica sobre cuál rinde mejor.

**OQ7 — Nivel de promesa de reproducibilidad.**
¿Bit-exacta (contenedor + digest + lockfile), estadística (mismos resultados dentro de tolerancia), o "descrita" (método reproducible, resultados variables)? Debe declararse **por investigación**, y determina qué se exige en `env_digest` y en el oráculo.

**OQ8 — Cómo representar resultados negativos y no significativos sin inflar el grafo.**
Un resultado nulo es información valiosa (sesgo de publicación), no fallo ni prueba de ausencia. Default: Run exitoso con resultado, incertidumbre y límites interpretativos (§12.3); conservar también refutaciones.

**OQ9 — Ejecución long-running: bloqueante o durable.**
Un job de 8 h en Slurm ¿pausa al agente, o el `Run` vive en el ledger con estado y el agente continúa? Nuestra inclinación es durable (§15.5), pero requiere un scheduler/notificación que hoy no está diseñado.

**OQ10 — Datos con licencia restringida.**
Git y content-addressing no otorgan derechos ni privacidad. Default: referencias externas si no se puede retener el blob; grants y política de retención/egress en §15.3.1. Hashes y metadata también requieren evaluación.

**OQ11 — Idioma de los artefactos generados.**
Esta propuesta está en español porque es un documento de discusión. Falta decidir la política de idioma para: ledger, skills, prompts, manuscritos, y comentarios de código. Es una decisión de producto, no técnica, pero afecta la reutilización de los prompts de Feynman.

**OQ12 — Confianza en `evidence.extract_claims`.**
La extracción de claims por LLM es el punto más frágil: si extrae mal, el ledger se contamina aguas arriba. ¿Verificación humana obligatoria? ¿Doble extracción con comparación? ¿Validación por `evidence.verify_locator` como gate obligatorio?
*Contrato vigente:* se conservan claims propuestos sin evidencia validada; un EvidenceLink sin locator es inválido y uno no comprobado no se presenta como comprobado. locator validity no juzga semantic support (§24.4).

**OQ13 — Default reversible: `advisory`, configurable por riesgo.** `[gates] code_review = "advisory" | "required" | "ignore"`. El receipt no determina verdad científica, pero puede detectar errores que afecten resultados. Exigirlo para código reutilizable/publicado o riesgos declarados. Los checks mecánicos tampoco garantizan validez metodológica (§7.4). Revisar cuando un caso real exija mayor control.

**OQ14 — RESUELTA: hermanos fuera del research, un repo por subject.** Se adopta la opción (b): `research/../code/<subject>/`. El code subject vive fuera del directorio de investigación, como repo Git independiente. Razones: (i) `gentle-ai` indexa el estado de review por `RepositoryID` derivado del git common dir, así que **un repo por subject = lineages independientes** y abandonar un subject no toca los demás; (ii) el directorio de investigación se mantiene portable y sin repos anidados; (iii) `S3` del predecesor muestra que mezclar capas de scope en un mismo árbol fue parte del problema. Coste aceptado: el `Run` guarda rutas repo-relativas al code subject, no a la investigación, así que mover la investigación de máquina requiere mover también `code/`.

**OQ15 — Pregunta histórica, respuesta en §22.**
El relevamiento original proponía analizar sus ADRs (ADR-008 *global shared literature library*, ADR-009 *hybrid retrieval and collections*, ADR-002 RAG híbrido, ADR-004 memoria propia, ADR-006 data-to-paper, ADR-007 adversarial review). Si su Library tier ya está diseñada con más detalle que la de este documento, hay que **adoptar su vocabulario** en lugar de inventar uno paralelo. Pero su historia es la de 9 ADRs con estado `Planned`/`Partially Implemented` y 37 herramientas removidas: hay que distinguir qué parte del diseño es buena y qué parte del *proceso* fue el modo de falla.

---

## 20.1 Compromisos, defaults e hipótesis (estado vigente)

No hay cierre empírico de decisiones. Los compromisos de integridad delimitan qué se pretende garantizar; los defaults permiten explorar sin volver irreversible el diseño; las hipótesis requieren evidencia. Esta tabla y §11.3/§12/§21 prevalecen sobre formulaciones históricas de cierre.

| OQ | Resolución | Trigger para revisarla |
| --- | --- | --- |
| **OQ1** Persistencia | **Default reversible:** archivos legibles, snapshots, protocolo prepare/commit, eventos append-only y SQLite derivado (§11.3). **Compromiso:** preservar historia y ambos lados de un conflicto | M1: crash, edición manual, missing/duplicate event, Git conflict; revisar si recuperación/coste fallan |
| **OQ2** Granularidad | **Hipótesis:** relevancia argumentativa, con locators múltiples cuando corresponda (§24.2) | M0b: pérdida de alcance o coste excesivo de extracción/mantenimiento |
| **OQ3** Autoría/promoción | **Default reversible:** propuestas conservadas, promoción durable y publicación explícitas; gates por riesgo | M0b/M4: carga humana o exposición indebida |
| **OQ4** Índices sofisticados | **Default reversible:** diferidos, nunca autoridad | M5: necesidad medida de búsqueda/escala, no umbral estimado por sí solo |
| **OQ5** Colaboración multi-investigador | **Default reversible:** un escritor por research + Git con reconciliación §11.3. Colaboración simultánea diferida, sin CRDT ni merge semántico | Primer colaborador real; no habilitar escrituras concurrentes sin protocolo probado |
| **OQ6** Chains | **Compromiso:** no workflow científico obligatorio. Plantillas opcionales; permisos/integridad sí gatean operaciones | Si un caso necesita protocolo regulado, distinguir política del research de máquina de estados universal |
| **OQ7** Reproducción | **Compromiso:** declarar alcance/comparador; **default reversible:** descrita, estadística o bit-exact según tarea. Ninguna etiqueta equivale a check ejecutado | M3: tolerancias, variabilidad, hardware y dependencias incompletas |
| **OQ8** Nulos/contraevidencia | **Compromiso:** conservarlos sin equiparar nulo con ausencia ni con fallo de ejecución. Soporte/refutación simultáneos visibles (§12.3) | M0b: detectar sobreinterpretación de nulo y sesgo de selección |
| **OQ9** Jobs durables | **Default reversible:** Run recuperable con handle externo, estado y cancelación; no depende de sesión viva | M5/primer job largo: reinicio, expiración de grant, reconciliación remota |
| **OQ10** Datos restringidos | **Compromiso:** permisos de acceso, egress, secreto, privacidad y retención (§15.3.1). **Default reversible:** puntero externo sin blob cuando no se puede retener | Primer dataset restringido; revisar también filtración por metadata/hash y backups |
| **OQ11** Idioma | **Default reversible:** identificadores en inglés; prosa humana según investigación. Esta arquitectura conserva español | Primer consumidor con requisitos distintos de idioma |

**OQ12 — Compromiso:** locator validity y semantic support separados, sin bloquear la conservación de propuestas (§24.4). **Trigger:** M0b, no-entailment o coste de checking.

**Hipótesis transversal:** separación de reviewers y ledger aportan utilidad neta. El estudio comparativo posterior a M1 debe buscar error correlacionado y medir coste completo; M0b solo mide el tiempo del dogfood. Un resultado favorable no cierra la fiabilidad general. La implementación no se autoriza por el mero hecho de existir defaults.

---

## 21. Recommended MVP Scope

**Qué implementar primero — sin implementarlo ahora.**

### 21.1 El criterio

**[hipótesis]** Un ledger puede mejorar trazabilidad y revisión sin imponer workflow, a un coste asumible frente a archivos con sidecar. No se «confirma» esa tesis con ejemplos favorables: se busca falsarla y medir utilidad a calidad equivalente. Bibliografía y cómputo serán cortes separados tras M0a/M0b y M1, no un MVP simultáneo de todas las capas.

### 21.2 Primer alcance: M0a → M0b → M1

- **M0a — contrato de garantías:** dimensiones, outcomes, versiones, contraevidencia, límites de revisión y permisos. No fijar ahora schemas de código como si las garantías estuvieran probadas.
- **M0b — falsación por dogfooding:** un paper real (Jeon, Lee, Lee & Bathe 2015, en sustitución de Ko, Lee & Bathe 2017 por disponibilidad), nueve casos congelados y referencias humanas fijadas antes de los checks: dos controles válidos, locator falso, cita no implicante, método inválido reproducible, cambio de versión, soporte/refutación simultáneos, nulo sobreinterpretado y un claim real en página a dos columnas. Se registra el tiempo por actividad. Un resultado favorable permite continuación cauta, no fiabilidad poblacional. La comparación ciega/expuesta y manual/sistema a coste completo se difiere a después de M1, cuando exista un sistema que comparar ([protocolo](odd/tasks/srh-m0-spike.md)).
- **M1 — integridad durable e identidad:** corte mínimo de registros versionados, protocolo recuperable §11.3, checks por dimensión, linaje, impacto y salida legible sin Pi. Definir contratos de identidad interna/externa, versiones, idempotencia y merge/split reversible (§22.2), sin implementar todavía todos los importadores. Probar crashes, ediciones manuales, eventos faltantes/duplicados y conflictos Git antes de enriquecer capacidades.

Las cinco posturas, registry completo y paquetes de §23 son posibilidades de composición, no cinco agentes ni decenas de paquetes obligatorios en el primer corte. Empezar con el mínimo que permita evaluar el contrato.

### 21.3 Diferido hasta demanda observada

Conectores amplios, viewers especializados, digitalización avanzada, memoria/vector search sofisticados, graph DB, ejecución multi-backend, HPC y colaboración simultánea no son prerrequisitos. Cada uno requiere tarea real, beneficio frente al coste y contrato/permisos suficientes. Cómputo remoto y extensiones llegan en M5, escritura trazable en M6. Exportación legible mínima es core; perfiles RO-Crate y otros formatos se agregan por necesidad. Telemetría apagada por defecto; cualquier activación requiere consentimiento y política de datos.

### 21.4 Criterios propuestos, ninguno observado

Cada milestone necesita criterios predeclarados y evidencia propia; este documento no los marca completados. **M2** deberá demostrar importación/resolución real y consultas de citas sin reparsear prosa, incluidos los casos de §22.2.3; cadena bibliográfica con locator validity y semantic support distintos, contraevidencia y retiro de fuente; una tabla nativa y una fórmula acotada a LaTeX (§10.7.5). **M3** añade un único caso calibrado gráfico → tabla → análisis local, capturando código/inputs exactos, incertidumbre y coste; comparar bajo tolerancias declaradas y conservar un caso reproducible pero metodológicamente inválido. **M4** deberá permitir que otra persona retome sin sesión original, con ramas alternativas y checks pendientes visibles. No convierte M2/M3 en una plataforma general de extracción; más formatos/backends y remoto solo por demanda en M5.

**Triggers de pausa:** error de alcance de garantías, pérdida de historia, permisos eludibles, reconciliación inviable, utilidad inferior al flujo manual a igual calidad o necesidad de pipeline obligatorio. Corregir el contrato/default antes de ampliar capacidades; no construir conectores para ocultar una hipótesis central fallida.

### 21.5 Roadmap compartido (secuencia vigente)

| Hito | Resultado buscado | Condición para continuar |
| --- | --- | --- |
| **M0a — contrato de garantías** | Checks acotados por dimensión/versión, límites y permisos | Contrato comprensible sin `verified` científico global |
| **M0b — falsación por dogfooding** | Nueve casos congelados sobre un paper real, referencia humana y registro de tiempo | Cero rechazos falsos de locator, X1 detectado, formato expresivo y tiempo dentro del presupuesto congelado |
| **M1 — integridad durable e identidad** | Escritura recuperable, historial, contratos de identidad/idempotencia y export legible sin Pi | Recuperación/conflictos y preservación de versiones/evidencia, no solo hashes felices |
| **M2 — bibliografía + extracción acotada** | Ingesta/resolución real, consultas de citas, fuentes versionadas, una tabla nativa y una fórmula → LaTeX | Matrices §22.2.3/§10.7.5; locators y soporte/refutación separados, sin duplicados por reimport |
| **M3 — gráfico + análisis local** | Un gráfico calibrado → tabla → análisis, grants, registro exacto y reproducción con tolerancias | Incertidumbre/coste visibles; separar ejecución, reproducción y evaluación del método |
| **M4 — handoff/reuso** | Paquete retomable por otro usuario/host, ramas y revisión incremental | Sin depender de sesión original; límites visibles |
| **M5 — extensiones por demanda + cómputo remoto** | Conectores/backends necesarios y pipelines existentes | Caso real, permisos, presupuesto y beneficio justificados |
| **M6 — escritura trazable** | Manuscrito ligado a revisiones y artefactos | Cifras/citas trazables, incertidumbre y contraevidencia no ocultas |

El orden reemplaza las antiguas prioridades P0/P1 de construcción simultánea. Los catálogos de §10 y la topología de §23 describen extensibilidad futura, no un backlog obligatorio para M1.

---

## 22. Library Tier y adopción del predecesor

### 22.1 Antecedente histórico que informa el diseño

Según el relevamiento histórico, no reinspeccionado en esta revisión, el proyecto predecesor `../sciwriter-ai` (121 commits, commit raíz `6145d85` del 2026-04-04, desmantelado por las slices `S0`–`S3` del 2026-09-22) **ya diseñó y en parte implementó** las piezas centrales de este documento, con más rigor del que este documento les puso:

| Pieza del predecesor | Concepto equivalente en este documento |
| --- | --- |
| Store de artefactos **content-addressed por SHA-256**, con writes atómicos (`tempfile` + `os.replace`) y `source_file_sha256` como **FK a un objeto real, no un string que alguien tipeó** | §11 Assets, **P7** (identidad + locator + derivación) |
| Grafo tipado de derivaciones: columna `value_kind`, tabla `value_derivations`, `derivation_inputs`, y **gate de admisión que rechaza todo valor cuyo tipo no sea `measured`** | El **ledger** y **P3** (status derivado, nunca declarado) |
| Library global desacoplada de `project_dir` (`ADR-008`) | La Library tier de este apartado |
| Retrieval híbrido léxico + semántico con **fusión RRF**, declaración de señales y **degraded flag con razón** (`ADR-002`, `ADR-009` RT2) | `capability` de retrieval (§10.7, §17) |
| **Collections de pertenencia no exclusiva** que no mutan la pertenencia global (RT1) | Agrupamiento por encima de la library |
| **Detección de cambio de modelo de embeddings** (RT3): una query corrida contra otro modelo que el registrado **no es comparable** | §12, `Run.env_digest` extendido a contexto de recuperación |
| Capa canónica de **sinónimos** para expansión de query, **desactivable**, y una expansión desactivada no puede reemplazarse por otra implícita (RT4) | Declaración explícita de método de búsqueda (`SearchProtocol`) |
| Review adversarial de **3 agentes ciegos** (Methodologist / Domain Expert / Editor) → *Decision Letter* | Posturas de §9, y §7.4.2 (lenses de dominio son **nuestras**) |
| Pipeline determinista **data → paper**: el agente escribe el script, corre en entorno fijado, produce `results.json` + figuras, y el redactor lee el JSON | §16: el manuscrito es una **proyección**, no un documento paralelo |
| Taxonomía de memoria de **7 tipos**, incluyendo `constraint`, `procedure` y **`failure_pattern`** | §14.3 (memoria de caminos fallidos) |

**Decisión histórica de reutilización:** heredar *ideas*, no portar código del predecesor. La intención histórica de retirarlo no autoriza ninguna eliminación en esta tarea. Lo que se adopta es su **vocabulario y su ontología** —`value_kind`, `value_derivations`, `derivation_inputs`, `bib_key`, `collections`, `source_file_sha256`— más las lecciones de sus commits de desmantelamiento. El harness se construye **desde cero sobre Pi** (§23), con Feynman aportando la epistemología de investigación y `gentle` el harness de código. **Nada de su implementación se reutiliza**, porque su implementación *era* el modo de falla (Clase 2, §22.4): un harness propio donde Pi ya provee uno.

### 22.2 Tier 0 · Library (compartible e independiente)

La Library es un tier **por encima** del ledger de investigación: contiene registros reutilizables *fuera* de tu argumento (identidades bibliográficas, versiones de corpus, retrieval, bibliometría), mientras el ledger contiene lo que crees *dentro* de él (claims, evidencia, derivaciones). `EvidenceLink` es el puente: apunta hacia la library y **nunca** la modifica.

```text
Tier 0 · LIBRARY              (compartible · cross-research · identificada)
  sources/        registros JSON/JSONL con Source IDs internos, versiones e IDs externos
  artifacts/      blobs content-addressed  sha256[0:2]/sha256/name
  events.jsonl    revisiones/eventos append-only + snapshots recuperables (§11.3)
  library.yaml    configuración de resolución/políticas, no catálogo paralelo
  index.sqlite    consultas estructuradas + FTS5 · DERIVADO (embeddings diferidos)
  search/         SearchProtocols registrados (query · fecha · filtros · conteos)
  screening/      decisiones de inclusión/exclusión con provenance
  bibliometrics/  derivado del corpus, no de tu argumento (autores, venues, co-cita)

Tier 1 · RESEARCH LEDGER      (privado · por investigación)
  Question · Claim · EvidenceLink(→ library) · Run · Artifact · Decision
```

**Motivo del default:** separar corpus reutilizable y argumento permite dedup y políticas distintas, pero ni compartición ni privacidad «caen solas». Los objetos pueden ser restringidos; grants, egress y retención deben aplicarse también al corpus (§15.3.1). Compartir un directorio requiere autorización y no habilita colaboración simultánea ni merge semántico.

#### 22.2.1 Autoridad bibliográfica e identidades

**[compromiso]** Registros portables JSON/JSONL más revisiones/eventos append-only son la autoridad bibliográfica; SQLite es una proyección indexada reconstruible con watermark (§11.3). YAML configura políticas, no duplica registros editables. Consultas de autores, referencias, citas entrantes/salientes y colecciones leen el índice, **sin reparsear papers ni prosa en cada consulta**. Fichas Markdown, BibTeX, RIS y CSL-JSON exportados son vistas. Decisión prevista: [ADR 0005](docs/decisions/0005-canonical-bibliographic-ingestion.md).

| Concepto | Contrato normativo |
| --- | --- |
| `Source` | ID interno estable de obra, independiente de DOI, título o citekey; identificadores externos son assertions con provenance, no la clave primaria |
| `SourceVersion` / `Asset` | Preprint, publicación y corrección se distinguen; relaciones versionales explícitas, sin asumir equivalencia. El Asset conserva bytes/hash de la versión consultada |
| `CitationMention` | Entrada/mención original, texto crudo, import/documento y locator/version; puede permanecer sin resolver |
| `CitationEdge` | Relación bibliográfica de una fuente/versión citante a otra resuelta, con menciones de origen; no implica soporte ni refutación |
| `EvidenceLink` | Relación epistémica de claim con evidencia y locator exactos; no se genera soporte por el mero hecho de citar |
| `Collection` | Pertenencia organizativa no exclusiva; no identidad ni relación de cita |
| `Author` / `Authorship` | Entidad con ORCID, aliases y provenance; autoría con orden/rol/fuente. No fusionar homónimos o iniciales por igualdad de nombres |
| `KeywordLabel` / `Concept` | Preservar etiqueta cruda y vocabulario de origen; asignación/equivalencia explícita y atribuida. No expandir sinónimos implícitamente en consultas |

Metadatos y cobertura de [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api) y [OpenAlex](https://help.openalex.org/how-to/api-recipes/) son incompletos y cambiantes: guardar proveedor, fecha, respuesta cruda permitida, campos aportados y alcance. Referencias ausentes/desconocidas **no significan cero citas**. El índice no fabrica completitud ni convierte una métrica de proveedor en verdad universal.

#### 22.2.2 Una sola ingesta antes de admitir entidades canónicas

**Todas** las rutas —BibTeX, RIS, CSL-JSON, APIs y referencias extraídas del documento— pasan por **ingest → normalize → resolve → canonical admission**, no por insert directo desde cada parser.

1. **Ingest:** conservar entrada/mención cruda, hash, import ID, formato, fecha y origen/locator; citekeys como aliases **dentro del import**, nunca IDs globales. Cada campo conserva provenance incluso si otra fuente discrepa.
2. **Normalize:** producir representación comparable sin destruir raw; normalizar DOI/URLs, nombres, títulos y fechas con reglas versionadas. Normalización de texto no decide identidad de obra, autor ni concepto.
3. **Resolve:** buscar IDs externos y compatibilidad de metadatos/versiones. DOI exacto es evidencia fuerte **condicionada** a metadatos compatibles; conflictos quedan visibles, no gana silenciosamente el último proveedor. Sin ID, coincidencias aproximadas producen candidatos pendientes, no nueva obra canónica duplicada. Una entrada sin candidato necesita resolución/admisión explícita, no fallback automático por baja confianza.
4. **Admit:** transacción consistente y autorizada sobre la library destino. Diferentes citekeys de la misma obra apuntan a un Source; mismo citekey para obras distintas conserva Sources distintos y aliases por import. Registrar decisión, campos elegidos, alternativas y revisiones; no prometer cero errores fuzzy.

**Idempotencia:** reimportar la misma entrada no aumenta Sources, Authorships ni CitationEdges canónicos. Conservar las menciones realmente distintas (otra posición o documento) aunque resuelvan al mismo edge; repetir la misma posición del mismo input tampoco inventa otra mención. La clave de replay usa import/input/posición estables; se pueden registrar intentos de importación aparte sin inflar el grafo.

**Rechazo o ambigüedad:** preservar raw y diagnóstico en staging/pending con candidatos y motivo. No modificar entidades canónicas, campos elegidos, autorías, edges ni sus contadores. Los eventos de intento/rechazo y contadores pending solo cambian si se registran explícitamente y de forma idempotente; nunca se presentan como Sources admitidos.

**Merge/split reversible:** eventos nuevos con IDs previos/nuevos, mapping, motivo, autor y revisiones base; conservar historia y permitir corrección inversa. Ninguna fusión/split mueve silenciosamente EvidenceLinks, versiones, Assets o locators ni hereda checks. Los checks siguen ligados a sujetos/revisiones originales; una nueva vinculación requiere decisión explícita y reevaluación de dependencias. Una vista de identidad vigente puede señalar reemplazos sin reescribir lo que se leyó.

#### 22.2.3 Matriz de aceptación prospectiva de identidad

**Toda la evidencia está pendiente.** Son criterios para M1 (contratos) y M2 (ingesta/consultas reales), no tests ejecutados. Cada caso debe observar estado antes/después, conteos canónicos separados de imports/pending/menciones y provenance consultable por interfaz pública; no basta comprobar un mensaje favorable.

| Caso | Resultado exigido y efecto observable | Evidencia |
| --- | --- | --- |
| Dos `.bib`, una obra con citekeys distintos | Un Source y autorías no duplicadas; dos aliases import-scoped y raw/provenance conservados | Pendiente |
| Reimport del mismo input/posición | Sin aumento de Sources/Authorships/edges/menciones; intento adicional separado si se registra | Pendiente |
| Referencia extraída y entrada API/BibTeX de la misma obra | Mismo resolver/Source; un edge por relación tipada, menciones distintas conservadas con locators | Pendiente |
| Referencia inicialmente no resuelta | Raw/pending sin Source ni edge canónico inventado; al resolver, vínculo explícito y auditable, sin duplicación | Pendiente |
| Mismo citekey, obras diferentes | Sources distintos tras resolución; aliases por import sin sobrescritura ni unión por clave | Pendiente |
| Sin ID / título parecido / ID ambiguo | Un título parecido propone candidatos pending; un título normalizado igual con año concordante o declarado en una sola parte reutiliza el Source existente sin insertar duplicado; un ID ambiguo queda pending sin elegir entre Sources. Sources/autorías/edges y campos canónicos sin cambio | Pendiente |
| DOI idéntico con metadata incompatible | Conflicto visible/pending, no merge ni reemplazo de campos; conteos canónicos sin cambio | Pendiente |
| Homónimos/iniciales; ORCID incompatible | No merge mecánico; aliases/provenance preservados y conflicto pendiente sin alterar autorías previas | Pendiente |
| Etiquetas similares/sinónimos | Raw conservado, conceptos no colapsados sin equivalencia explícita; consulta sin expansión implícita | Pendiente |
| Proveedor discrepa o carece de referencias | Campo/coverage con origen y desacuerdo, no sobrescritura silenciosa ni «cero citas» inferido | Pendiente |
| Preprint/publicación/corrección | Versiones/relaciones explícitas y Assets exactos; no reemplazar evidencia de una versión por otra | Pendiente |
| Merge erróneo seguido de split/inversa | Historia recuperable, mapping reversible; locators/versiones originales y checks ligados a revisiones intactos, sin herencia automática | Pendiente |
| Admisión rechazada por conflicto, grant o integridad | Sin mutación ni incremento canónico; solo diagnóstico/pending/evento explícito, replay sin inflación | Pendiente |
| Misma obra en dos libraries independientes | Dedup federado solo de presentación; IDs calificados y conflictos visibles, ninguna escritura cruzada | Pendiente |

### 22.3 Discrepancia declarada con D3 (una sola library global)

`ADR-008` decidió *"exactly ONE global library, not scoped to a project"*, con la norma *"a supplied project directory MUST NOT change which library is read"*. El propio ADR documenta el coste con honestidad: *"**Global state is global.** Two concurrent writers now contend on one file"*, *"**A single file is a single point of failure**"*, y rechaza la opción de fallback porque produciría *"two candidate sources of truth"*.

**La objeción:** collections resuelven **agrupamiento**, no **independencia**. Una collection es una *vista* sobre una library; no da aislamiento, no permite *no compartir*, ni políticas distintas por conjunto, ni sobrevivir a la corrupción de un archivo. El requisito expresado es "compartible **o** independiente por proyecto", y una library global con collections satisface lo primero pero no lo segundo.

**Contra-propuesta — named libraries con path de resolución**

```yaml
# <research>/library.yaml
resolution: [research-private, lab-shared, personal, global-public]
policies:
  research-private: { share: never,  retention: forever }
  lab-shared:       { share: group,  retention: 5y }
  personal:         { share: user,   retention: forever }
  global-public:    { share: public, read_only: true }
```

| | Ventaja |
| --- | --- |
| Independencia real | `research-private/` no se filtra aun si el corpus es compartido |
| Compartición selectiva | `lab-shared/` es lo compartido, sin exponer lo privado |
| Políticas por library | Retención, licencias de datos restringidos (**OQ10**) y read-only por conjunto |
| Aislamiento de fallos | Una library corrupta no tumba las demás |
| Continuidad | `personal/` da la biblioteca del investigador a través de proyectos |

**Coste aceptado:** una consulta federada puede hallar candidatos equivalentes o en conflicto entre libraries. La deduplicación canónica persistente ocurre **dentro de una sola library** mediante §22.2.2; entre libraries solo se agrupa para presentación, con correspondencias/provenance explícitas. La precedencia no demuestra identidad ni autoriza merges o escrituras cruzadas.

**Esto NO revive la opción rechazada de `ADR-009`** (per-project DB como único mecanismo de scoping). Un path de resolución no es un scope único: la búsqueda sigue siendo global *por defecto* si el path declara solo `global-public`, y se vuelve privada cuando el investigador lo declara. La diferencia es que la decisión se toma **por investigación**, no por el sistema.

#### 22.3.1 OQ16 — DECIDIDA: named libraries con path de resolución

> Registrada como [ADR-0009](docs/decisions/0009-named-libraries-with-resolution-path.md) (#16), con las opciones rechazadas y sus consecuencias.

**Default reversible adoptado:** *named libraries con path de resolución y precedencia declarada por investigación.* Comenzar con una sola library; varias libraries y resolución federada solo ante demanda demostrada en M5. Revisar si las identidades/ACL y el coste de resolver conflictos superan el beneficio. Razones de diseño, no benchmarks:

| Criterio | Por qué gana |
| --- | --- |
| **General** | Expresa igual de bien un investigador solo (una library), un laboratorio (compartida), una colaboración multi-institución (federada) y un setup de reproducción (corpus público read-only). Una library global **no puede expresar "esto no se comparte"** |
| **Escalable** | Reparte las escrituras entre archivos en vez de contender sobre uno: es la propia consecuencia negativa que `ADR-008` declaró. Una library corrupta o gigante no bloquea las demás, y una puede vivir en un mount de red con la privada local |
| **Útil** | Es el único modelo que satisface el requisito real: **"compartible *o* independiente por proyecto"** |

**El detalle que disuelve la objeción de `ADR-008`.** Su `Option F` se rechazó porque un fallback produciría *"two candidate sources of truth"*. Correcto — pero eso ocurre solo si la referencia **no lleva la librería en su identidad**. Nuestra identidad de referencia sí la lleva:

```text
Reference = ( library_id , canonical_id , content_hash )
            library://lab-shared/S-004@v1#sha256:9f2c…
```

Con eso, dos registros con el mismo DOI en libraries distintas conservan identidades calificadas distintas. Pueden ser equivalentes o estar en conflicto; el DOI solo no lo resuelve. La deduplicación **federada** es una vista, no un hecho persistido; la deduplicación canónica interna sigue siendo durable. El `EvidenceLink` cita el objeto exacto que leyó, con su library, y la trazabilidad queda inequívoca. Una consulta que atraviesa libraries deduplica *para mostrar*, nunca *para almacenar*.

**Precedencia:** el path ordena la presentación de metadata solo cuando existe una correspondencia explícita entre identidades calificadas; un ID interno de una library no se busca como si fuera global. Mostrar conflictos/provenance, sin sobrescribirlos. La evidencia siempre cita la library, SourceVersion y Asset concretos leídos. Leer una library no otorga grant de escritura en ella ni permite retargeting silencioso.

### 22.4 Lo que NO se hereda, y por qué

| Se deja | Razón | Evidencia |
| --- | --- | --- |
| Subsystem `phases/` (18 archivos) y el DAG `init → explore → plan → research → draft → cite → review → refine → verify → export` | Es el **anti-patrón que P5 prohíbe**. Un pipeline no-looping no puede re-planificar cuando la evidencia lo contradice | 217 archivos originales; el propio análisis lo lista primero entre lo descartable |
| `orchestrator/` (12 archivos) + `crew/` (CrewAI, 6) | Pi provee orquestación, subagentes y delegación | `src/sciwriter/{orchestrator,crew}/` |
| Memoria propia (SMS, **10 tablas** removidas en S3) | El ledger la reemplaza (§14). **Pero se retiene su lección**: el reemplazo de Engram se justificó por *"silent failure mode"* — memoria ausente ⇒ agentes sin estado **sin aviso** | `ADR-004` (44 KB) |
| Review propio (`ADR-007` Judgment Day) como mecanismo | Se reparte: gentle para código (§7.4), `critic` + lenses de dominio para claims | `ADR-007` |
| `mcp_server.py` de **93 KB** como el producto | Es el síntoma de la Clase 2: el producto colapsó en un host de tools escrito a mano | `src/papermine/mcp_server.py` |
| ChromaDB + langchain como KB | Ya degradado a extra opcional marcado *"backward compat only, do NOT use for new features"* | `pyproject.toml` |
| `pymupdf` como parser de PDF | **AGPL-3.0**. `pdfplumber` ya está presente y es MIT; `Docling` es MIT | `pyproject.toml` (§18) |

### 22.5 Lo que sí se hereda (con evidencia)

1. **El store content-addressed** y `source_file_sha256` como FK real.
2. **`value_kind` + `value_derivations` + `derivation_inputs`** y el admission gate `measured`. Es el corazón de **P3**.
3. **RRF** y retrieval híbrido, con **señales declaradas** y **degraded flag con razón**.
4. **Collections de pertenencia no exclusiva** que no mutan la biblioteca.
5. **Detección de cambio de modelo de embeddings**: la incomparabilidad se declara, no se promedia.
6. **Sinónimos desactivables** sin reemplazo implícito.
7. **La disciplina de migración**: cambiar los dos helpers por los que todo pasa hace que 15 tool bodies lean la library sin tocarlos, y **el nombre del shim deja el grep del concepto viejo como censo completo de call sites no migrados** — *"the removal of the shim is the completion criterion"*.
8. **La disciplina de borrado**: *"a deletion slice's real deliverable is the residue guard, not the deletions"*, con 5 negative controls.
9. **La taxonomía de 7 tipos** de memoria, sobre todo `constraint`, `procedure` y **`failure_pattern`**.
10. **Determinismo data → paper**: el redactor lee el JSON de resultados, no los números de su propia memoria.
11. **Persistencia por migración, nunca por `DROP`**: las tablas retiradas salen del DDL y la base existente conserva cada fila.

### 22.6 OQ resueltas y nuevas

**OQ15 — Decisión de reutilización.** El predecesor aporta **ideas fundacionales y vocabulario**, no código; no se porta su implementación. Esta revisión no opera sobre aquel proyecto. Se heredan `value_kind` + `value_derivations` + `derivation_inputs` + admission gate, library, RRF, collections y la taxonomía de memoria; se construye desde cero sobre Pi. Ver §22.1.

**OQ16 — RESUELTA (§22.3.1, [ADR-0009](docs/decisions/0009-named-libraries-with-resolution-path.md)).** *Named libraries con path de resolución* y precedencia declarada por investigación. Se resuelve la objeción de "dos fuentes de verdad" haciendo que la **library forme parte de la identidad de la referencia**: `library://lab-shared/S-004@v1#sha256:9f2c…`. El dedup entre libraries es entonces una *vista*, no un hecho almacenado.

**OQ17 — RESUELTA: taxonomía sí, tablas no.** Se retiene la taxonomía de 7 tipos del predecesor (`fact`, `preference`, `constraint`, `procedure`, `event`, `failure_pattern`, `tool_affordance`) como **`kind` de las entidades del ledger** — `Decision`, y una entidad liviana `MemoryEntry` para lo que no llega a claim. Se descartan las 10 tablas de memoria propias, que eran la Clase 2 del modo de falla. `failure_pattern` es el tipo más valioso y alimenta §14.3.

**Estado de OQ1–OQ12: §20.1.** Compromisos, defaults reversibles e hipótesis pendientes de evidencia; no autorización automática para implementar.

---

## 23. Arquitectura de extensión — paquetes independientes

### 23.1 El requisito, y por qué es el más exigente

> *`gentle-ai` debería poder actualizarse todo el tiempo dentro de este proyecto sin que yo tenga que tocar su código, porque es un proyecto independiente.*

Generalizado, y elevado a **P11**: **ningún componente de este sistema se forkea, se vendorea ni se parchea.** Todo se consume como paquete npm, ref de git, binario externo o frontera MCP — y cada uno evoluciona a su propio ritmo.

Esto no es una preferencia de empaquetado: es **la decisión arquitectónica de mayor alcance del documento después del ledger**, porque determina si el sistema puede sobrevivir a los próximos dos años de cambios en Pi y en `gentle`. La alternativa —forkear lo que no nos gusta— garantiza que dentro de seis meses tengamos un fork abandonado de cada dependencia, que es la Clase 2 del modo de falla del predecesor con otra cara.

**El precio, y hay que pagarlo explícito:** independencia sin contratos es ruptura mutua. La independencia se compra con **contratos negociados, versionados y verificados** (§23.4).

### 23.2 Topología de paquetes (posible destino, no alcance inicial)

```text
                        ┌─────────────────────────────┐
   TERCEROS (nunca se   │  Pi  ·  gentle-pi  ·  gentle-ai  ·  pi-subagents
   tocan, solo se       │  pi-docparser  ·  pi-web-access  ·  Pandoc  ·  Docling
   consumen)            └──────────────┬──────────────┘
                                       │ adapter (§23.5)
                        ┌──────────────▼──────────────┐
   PROPIOS              │  srh-core                   │  ← contratos + tipos + schema. LO MÁS ESTABLE
   (un repo/paquete     │  entities · event.schema    │      sin lógica que cambie seguido
   cada uno)            │  capability.contract        │
                        └──────────────┬──────────────┘
                    ┌──────────────────┼──────────────────┐
                    ▼                  ▼                  ▼
            ┌──────────────┐   ┌──────────────┐   ┌──────────────┐
            │ srh-ledger   │   │ srh-library  │   │ srh-methods  │
            │ events·index │   │ tier0·retriev│   │ skills·chains│
            └──────┬───────┘   └──────┬───────┘   └──────┬───────┘
                   └──────────┬───────┘                  │
                              ▼                          │
            ┌─────────────────────────────────┐          │
            │  srh-caps-*  (capabilities)     │◀─────────┘
            │  lit · doc · evidence · figure  │   ← NINGUNA depende de otra
            │  math · data · compute · hpc    │      entre sí: solo de core/library
            │  render · prov                  │
            └────────────────┬────────────────┘
                             ▼
            ┌─────────────────────────────────┐
            │  srh-harness  (paquete Pi)      │  ← compone; NO implementa
            │  orchestrator · subagents ·     │
            │  prompts · wiring de tools      │
            └─────────────────────────────────┘
```

### 23.3 Reglas de dependencia (no negociables)

| # | Regla | Por qué |
| --- | --- | --- |
| **R1** | **Acíclico y hacia adentro.** Todo apunta a `srh-core`; nada apunta hacia arriba | Hace que cada paquete sea reemplazable por separado |
| **R2** | **`srh-core` no tiene lógica volátil.** Solo tipos, schemas y contratos | Es el único paquete del que todos dependen: si cambia seguido, todos cambian seguido |
| **R3** | **Ninguna capability depende de otra capability.** `evidence.*` no importa `caps-lit` | Si dependieran, "independiente" sería una palabra, no una propiedad. Se comunican por los tipos de `srh-core` |
| **R4** | **`srh-harness` es el único que conoce el conjunto completo.** Compone, no implementa | Concentra el wiring en un lugar y deja los demás limpios |
| **R5** | **Todo acoplamiento a un tercero pasa por un adapter propio, en nuestro paquete** | Cuando `gentle-ai` cambie, el único módulo que puede necesitar cambios es el adapter — y sus tests lo dicen al instante |
| **R6** | **Versionado semántico + pin de rango.** Nunca `*`, nunca un SHA flotante | Una actualización debe ser una decisión, no un accidente |

### 23.4 Contratos: lo que se paga por la independencia

Actualizabilidad independiente **sin contratos** significa ruptura mutua. Cuatro contratos, en orden de importancia:

| Contrato | Quién lo posee | Evolución | Precedente que ya existe |
| --- | --- | --- | --- |
| **Ledger / event schema** | `srh-core` | **Aditivo solamente** (campos nuevos opcionales). Un cambio de mayor exige migración explícita | `ArtifactSubjectSchemaV1` → `V2` en `gentle-ai/internal/reviewtransaction/artifact_subject.go` |
| **Capability contract** | `srh-core` (el manifiesto de §10.2) | Versionado por capability; `consumes`/`produces` tipados | `ReviewCapabilitiesV2` negociado antes de invocar |
| **Third-party provider contract** | El tercero | **Pinneado y verificado con fixture** | `gentle-pi/contracts/review-provider-contract-mirror/provider-contract.lock.json` |
| **Pi package manifest** | Pi | Estándar del runtime | `pi` key en `package.json` (`docs/packages.md`) |

**Regla de oro:** un paquete declara qué versión de contrato **emite** y qué versiones **acepta**. El ledger y el registry **rechazan** un mayor desconocido en vez de intentar interpretarlo. Un fallo declarado es infinitamente más barato que un fallo silencioso — es la misma lección que el propio predecesor aprendió al rechazar Engram por *"silent failure mode"*.

### 23.5 El patrón adapter

Un módulo por dependencia de terceros, **en nuestro paquete**, con su propio test y su fixture de contrato:

```text
packages/srh-adapter-gentle/src/
  index.ts              # la ÚNICA superficie que el resto del sistema importa
  capabilities.ts       # qué le pedimos y qué hacemos si no lo tiene
  contract.fixture.json # el contrato pinneado que testeamos
  index.test.ts         # tests contra el fixture, no contra el binario vivo
```

El resto del sistema **nunca** importa `gentle-ai` directamente; importa `srh-adapter-gentle`.

#### Cada adapter declara su degradación (P4)

```yaml
# srh-adapter-gentle/manifest.yaml
dependency: gentle-ai
actions: [review.start, review.status, review.advance, review.acknowledge-approved]
requires_contract: ^2.0.0
absent_behavior:   "Registrar review_unavailable; bloquear solo el uso que exija review, sin alterar otros checks"
incompatible:      "idem + sugerencia de rango soportado; nunca se degrada a 'sin review' en silencio"
```

### 23.6 Cómo se ve en la práctica: actualizar `gentle-ai` sin tocar su código

```text
1. `gentle-ai` publica v2 con un contrato nuevo.
2. Nuestro pin de rango NO se mueve solo. La actualización es una decisión explícita.
3. Se actualiza el pin → corre el test del adapter contra el fixture de contrato v2.
   - VERDE  → funciona. No se tocó una línea de `gentle-ai` ni del ledger.
   - ROJO   → el adapter dice exactamente qué capability cambió. Se ajusta el adapter
              (1 módulo), o se queda el pin en v1 y se declara la degradación.
4. En ningún escenario se forkea `gentle-ai`, ni se parchea su código, ni se copia su
   lógica al ledger.
```

Ése es el test de que **P11 se cumplió**: si actualizar una dependencia mayor obliga a tocar el ledger, las capabilities o el harness, entonces el adapter estaba mal puesto.

### 23.7 Los tres niveles de acoplamiento permitidos

| Nivel | Cuándo | Coste |
| --- | --- | --- |
| **Dependencia directa** (npm/git/binary) | El componente es estable y su contrato es claro | Bajo. Es el default |
| **Adapter propio** | Hay una diferencia de vocabulario o de modelo de datos | Medio. Es el default para terceros |
| **Frontera MCP** | El componente es ajeno, no confiable, o no exporta tipos | Alto pero aislado. Se usa cuando no hay alternativa |
| ~~Fork / vendor / patch~~ | **Nunca** | Garantiza deuda permanente |

**Corolario:** extender comportamiento de un tercero se hace **componiendo** (una capability nueva, un lens propio, un skill propio), nunca editando. Es exactamente lo que §7.4.2 concluyó para los lenses de `gentle`: no se extienden, se complementan.

---

## 24. Granularidad, autoría y confianza del ledger (OQ2, OQ3, OQ12)

### 24.1 Por qué estas tres van juntas

| Pregunta | Tensión |
| --- | --- |
| **OQ2** — ¿un `Claim` por oración, por párrafo, por hallazgo? | Oración ⇒ explosión combinatoria e insostenible. Hallazgo ⇒ se pierde el locator fino |
| **OQ3** — ¿quién escribe el ledger: agente o humano? | Auto ⇒ contaminación. Firma obligatoria ⇒ abandono por fricción |
| **OQ12** — ¿cuánta confianza en `evidence.extract_claims`? | Es el punto más frágil: extrae mal y contamina **aguas arriba** |

Las tres se acoplan: *¿qué merece un registro, qué coste impone y qué checks requiere cada uso?* Se proponen defaults conjuntos, sin declararlos probados ni cerrados.

### 24.2 OQ2 — Granularidad por **relevancia argumentativa**, no por estructura

**[hipótesis]** Heurística de granularidad, no gate universal de admisión:

> Un `Claim` es una aserción **falsable** que, **si fuera falsa, rompería una parte específica de tu argumento**.

- Si no es central al argumento elegido, todavía puede merecer registro como contraevidencia, resultado nulo o alternativa. La relevancia no puede usarse para filtrar evidencia adversa.
- Si combina aserciones evaluables por separado, se divide; romper un párrafo por sí solo no demuestra que sea compuesta.

| Modelo | Claims en una review de 40 páginas | Locator | Mantenimiento |
| --- | --- | --- | --- |
| Por oración | ~2.000 | Fino | Insostenible |
| Por párrafo | ~250 | Medio | Alto, y agrupa cosas independientes |
| Por hallazgo | ~30 | Grueso | Bajo, pero pierde trazabilidad fina |
| **Por relevancia argumentativa** | Por medir | Fino donde importa, si es posible | Hipótesis a evaluar en M0b |

Un claim puede necesitar múltiples locators para una sola aserción (definición más resultado, o evidencias convergentes). No se divide por contar páginas: se divide si mezcla aserciones que pueden evaluarse por separado. Extraer locators cuesta trabajo y puede fallar; registrar cobertura e incertidumbre. Las cifras de otras filas son ilustraciones históricas, no estimaciones medidas. Revisar la heurística si omite contraevidencia o vuelve insostenible el mantenimiento.

### 24.3 OQ3 — Los agentes escriben libre; los humanos gatean la **exposición**

El reparto correcto no es "quién escribe", sino **dónde está el costo del error**:

| | Coste de un exceso | Coste de un defecto | Quién decide |
| --- | --- | --- | --- |
| **Dentro del ledger** | Puede ser alto: anclaje y propagación de error aunque luego se corrija | Evidencia perdida | Agente autorizado propone; controles de integridad y procedencia siempre aplican |
| **Dentro de un `Artifact` publicado** | **Alto** (es un error de publicación) | Bajo | **Humano**, si `[gates]` lo declara |

**Default reversible:** conservar propuestas sin fingir soporte; separar registro, promoción durable y publicación (§13.4). El agente puede promover dentro de su grant y política, pero no por el mero hecho de haber creado un archivo. El humano revisa contenido de alto impacto, conflictos y permisos cuando corresponda; la fricción no se presume nula y se mide en M0b. Contraevidencia, nulos y alternativas descartadas también merecen persistencia.

### 24.4 OQ12 — Locator no es soporte semántico

**Contrato:** un EvidenceLink requiere locator a una versión exacta; los claims propuestos, hipótesis sin evidencia y contraevidencia no se pierden por no pasar un checker. Conservarlos no los certifica. Una publicación exige los checks requeridos por su política de uso, no un gate universal que confunda bibliografía con toda investigación.

1. **locator validity:** la dirección estructural (página/región) debe resolver contra el Asset versionado; si no, `fail`. La cita es evidencia asimétrica, nunca gate: hallada en la región ⇒ `pass`; hallada con confianza en otro lugar ⇒ `fail` (locator mal ubicado); no hallada en ninguna parte ⇒ `inconclusive` con extractor y versión, porque la ceguera del extractor no prueba ausencia. Si no se ejecutó, `not_run`. Base preliminar: el spike revertido rechazó 3 de 4 claims reales con un gate de cita literal sobre `pdftotext` ([ADR-0006](docs/decisions/0006-structural-locators.md)).
2. **semantic support:** evaluar por separado si el pasaje implica la aserción y bajo qué alcance, o la refuta/solo menciona. Encontrar el mismo número no prueba causalidad ni interpretación.
3. **execution reproduction y methodological assessment:** son dimensiones distintas cuando aplican. Un test de locator no las hereda ni reemplaza. Un `fail` se conserva con razón; no se borra el claim ni su desafío.

```text
Propuesta + links + revisiones → admisión de registro íntegro (§11.3)
                            ├─ locator validity
                            ├─ semantic support
                            ├─ execution reproduction
                            └─ methodological assessment
Cada check: versión + criterio + evidencia + pass/fail/inconclusive/not_run
Publicación: decisión y checks requeridos para ese uso, no verdad global
```

El gate `measured` del predecesor es un antecedente histórico sobre procedencia numérica, no validación empírica de este contrato ni una prueba de verdad científica. M0b debe incluir citas existentes que no sustentan el claim y métodos inválidos reproducibles.

### 24.5 Las tres juntas

```text
Relevancia argumentativa   ⇒   heurística a medir, sin cuota de claims
Propuestas persistibles    ⇒   hipótesis, soporte y contraevidencia visibles
Promoción/publicación      ⇒   permisos y política según uso
Checks por dimensión       ⇒   alcance, versiones y limitaciones explícitos
Revisión separada          ⇒   juicio atribuido, sin independencia presumida
```

### 24.6 Mapa del resto de OQ1–OQ12

| OQ | Tema | Estado |
| --- | --- | --- |
| **OQ1** | Reconciliación Markdown vs eventos | Protocolo propuesto §11.3; probar recuperación en M1, no solo detección |
| **OQ4** | Vector index / graph DB | **Diferida por diseño (P2).** Aceleradores opcionales; nunca la verdad |
| **OQ5** | Colaboración multi-investigador | Diferible. El diseño filesystem-first lo hace posible |
| **OQ6** | ¿El chain sugiere o conduce? | Plantilla opcional por compromiso P5; no workflow obligatorio |
| **OQ7** | Nivel de promesa de reproducibilidad | **Debería declararse por investigación** al inicio de cada una. Barato de agregar como campo de `research.toml` |
| **OQ8** | Resultados negativos | Conservar nulos y contraevidencia; no son necesariamente fallo ni refutación (§12.3) |
| **OQ9** | Ejecución durable de jobs largos | **Tocando el core.** Es el estado `queued/running/done` del `Run` y toca el replanteo asíncrono de `gentle_review` — conviene resolverlo junto con el primer `compute.execute` real |
| **OQ10** | Datos restringidos | `share` es intención; grants, privacidad, retención y acceso efectivo en §15.3.1 |
| **OQ11** | Idioma de artefactos generados | Decisión de producto, no técnica |

**Estado vigente: §20.1.** Esta tabla es un mapa de temas, no otro cierre de decisiones. La recuperación se especifica en §11.3; los triggers y el orden M0a–M6 en §20.1/§21.

---

## Apéndice A — Trazabilidad de la evidencia usada en este documento

Las rutas/versiones de esta tabla son referencias del relevamiento histórico, no archivos reinspeccionados ni pruebas ejecutadas en esta corrección documental. Las búsquedas negativas describen solo aquel alcance: no demuestran ausencia de funciones en competidores o releases actuales. Las fuentes públicas de Claude Science están atribuidas con sus límites en §5.8 y son insumos de diseño, no resultados de tests.

| Afirmación del relevamiento histórico | Referencia registrada |
| --- | --- |
| Pi: sesiones JSONL en árbol, branches, compaction, extensions in-process, skills on-demand, packages | `pi-coding-agent/docs/how-pi-works.md`, `skills.md`, `packages.md`, `session-format.md` |
| Pi host packages son MIT | `node_modules/@earendil-works/*/package.json` (v1.0.0) |
| gentle-pi es MIT y su nombre de paquete es `gentle-pi` v4.0.0 | `gentle-shell/LICENSE`, `gentle-shell/package.json` |
| gentle define agentes como Markdown+frontmatter con `tools`/`thinking` | `gentle-shell/assets/agents/gentle-ai-explorer.md` |
| gentle tiene autoridad de routing por agente con niveles de thinking | `gentle-shell/lib/model-routing-authority.ts` (`THINKING_LEVELS`, `AgentRoutingEntry`) |
| gentle tiene protocolo RPC de subagentes con eventos tipados | `gentle-shell/lib/agents-protocol.ts:36,113`, `agents-runner.ts` |
| gentle usa exposición dinámica de tools y tools "quiet" | `gentle-shell/extensions/quiet-tools.ts`, `lib/quiet-tools-config.ts` |
| gentle tiene chains declarativas en Markdown con `output:`/`progress:` | `gentle-shell/assets/chains/4r-review.chain.md` |
| gentle hace inferencia de fase desde tool calls | `gentle-shell/lib/odd-phase-inference.ts`, `odd/tasks/odd-phase-inference.md` |
| gentle versiona contratos con lock espejado | `gentle-shell/contracts/review-provider-contract-mirror/provider-contract.lock.json` |
| gentle preserva ambas versiones ante ediciones irreconciliables | `gentle-shell/assets/orchestrator-memory.md` |
| Feynman es `@companion-ai/feynman` v0.5.24, license `MIT` en package.json, **sin archivo LICENSE** en el tarball | `app/package.json`, búsqueda de `LICENSE*` en el árbol instalado |
| Feynman reemplaza el system prompt y scaffoldea el workspace | `app/dist/pi/runtime.js` (`buildPiArgs`, `ensureFeynmanWorkspaceScaffold`), `app/.feynman/SYSTEM.md` |
| Feynman declara 4 subagentes en `.feynman/agents/` | `app/AGENTS.md` §Pi subagents, `app/.feynman/agents/*.md` |
| Feynman exige `.provenance.md` para `/deepresearch` y `/lit` | `app/AGENTS.md` §Provenance and verification |
| Feynman usa handoff por archivo y delega internamente | `app/AGENTS.md` §Delegation rules; `app/.feynman/SYSTEM.md` §Delegation |
| Feynman pide `Blocked`/`Unverified` en vez de frenar | `app/.feynman/SYSTEM.md` §Tools |
| Feynman registra iteraciones de autoresearch en JSONL con keep/revert | `app/prompts/autoresearch.md`, `app/skills/autoresearch/SKILL.md` |
| Feynman tiene 16 skills incl. docker, pdf-explore, replication, paper-code-audit | `app/skills/` |
| Feynman filtra modelos premium y ordena por preferencia de investigación | `app/dist/model/catalog.js` (`compareByResearchPreference`) |
| Feynman/los pi-* deps son MIT | `node_modules/*/package.json` |
| Feynman integra alphaXiv (servicio propietario) además de OpenAlex/arXiv/S2/PubMed/EuropePMC/Crossref | `app/extensions/research-tools/*`, `app/.feynman/agents/researcher.md` |
| PROV-DM distingue core/extended y define Entity-Activity-Agent | W3C PROV-DM |
| RO-Crate usa `ro-crate-metadata.json` (JSON-LD); Workflow/Provenance Run Crate describe step executions y tool executions | researchobject.org |
| Nanopublicación = assertion + provenance + publication info | nanopub.net guidelines |
| PaperQA2 supera a expertos en síntesis sobre literatura (LitQA2) | arXiv 2409.13740 / FutureHouse |
| El AI Scientist encadena idea→experimento→paper→review; evaluaciones independientes señalan literatura simplista y autoevaluación débil | Sakana AI blog; arXiv 2502.14297 |
| SciFact: claims con rationale sentences (locator a nivel oración) | ACL 2020 / allenai/scifact |
| meta-pipe: 10 etapas con oversight humano obligatorio en puntos críticos | arXiv 2606.28363 |
| Snakemake/Nextflow capturan provenance por DAG con entornos fijados; DVC versiona datos, MLflow trackea runs | fuentes comparativas MLOps |
| Los routers aprendidos tienen "plateau" por generalizar tendencias globales | arXiv 2606.07587, LLMRouterBench |
| Pandoc es GPL-2.0+; la discusión sobre bundling wasm es explícita | jgm/pandoc COPYRIGHT, discussion #11506 |
| citeproc-js es CPAL/AGPL y la frontera API está en discusión abierta | Juris-M/citeproc-js issue #77 |
| GROBID (Apache-2.0) invoca pdfalto (GPL) como proceso externo y lo considera correcto | grobidOrg/grobid FAQ |
| Docling es MIT con pesos permisivos; Marker es Apache-2.0 en código pero pesos OpenRAIL-M con umbrales | Docling Tech Report; análisis comparativo 2026 |
| PyMuPDF es AGPL/comercial; pdfplumber/Camelot/gmft son MIT; unstructured es Apache-2.0 | camelot comparativa; PyMuPDF COPYING |
| OpenAlex es CC0 (excepción snapshot MAG-format, ODC-BY) | openalex-docs/license.md |
| Whole Tale: tales como research objects ejecutables con entorno capturado | wholetale.org architecture |
| HPC requiere descomposición, monitoreo, diagnóstico multi-capa y retry | RASER arXiv 2609.03598; ORNL xLOOP; AGI pipeline |
| MCP estandariza tools/resources/prompts sobre JSON-RPC | modelcontextprotocol.io specification |
| Pi soporta MCP y exposición dinámica de tools | `pi-coding-agent/docs/mcp.md`, `docs/extensions.md` (§Activate tools dynamically) |
| El candidato de review de gentle-ai es un par de árboles Git + manifiesto de paths + lens, con 4 selectores | `gentle-ai/internal/reviewtransaction/candidate_identity.go:24-36`, `artifact_subject.go` |
| gentle-ai corre headless vía `--contract` + `--agent` con JSON por stdout | `gentle-ai/internal/cli/review_facade.go:22-33, 130-183` |
| La aprobación de gentle es advisory, nunca autoriza delivery | `gentle-ai/internal/cli/review_facade.go:156-157` |
| gentle-ai bootstrapea un workspace no-git con `git init` | `gentle-ai/internal/reviewtransaction/repository_bootstrap.go:15-46` |
| El estado de review vive en `<git-common-dir>/gentle-ai/review-transactions/` por `lineageID` | `gentle-ai/internal/reviewtransaction/store.go:166-170`, `compact_store.go:65-72` |
| El conjunto de lenses de gentle es un const congelado de 4 lenses con disparo heurístico de código | `gentle-shell/lib/review-triggers.ts:22-45, 95-99` |
| Feynman tiene grafo de citas en ambas direcciones (1 hop) y análisis de autor/venue | `feynman/app/extensions/research-tools/science-databases.ts:415-445`, `science-database-openalex.ts:266-288` |
| En el alcance histórico de Feynman no se observó corpus persistente; se registraron anotaciones remotas | inspección del árbol instalado; `extensions/research-tools/alpha.ts:143-158` |
| Búsqueda histórica de términos bibliométricos sin coincidencias; no prueba ausencia de capacidad | `grep -riE "cocitation | bibliographic coupling | coauthor | vosviewer | bibliometr"` → 0 coincidencias |
| Feynman filtra explícitamente tablas y figuras al parsear JATS | `extensions/research-tools/science-database-pubmed-parsers.ts` (~línea 255) |
| En los paths inspeccionados de Feynman se observó `openAccessPdf` como metadata, no descarga/indexación | `extensions/research-tools/science-databases.ts:22, 359` |

---

## Apéndice B — Glosario mínimo

| Término | Significado en este documento |
| --- | --- |
| **Ledger** | El sustrato epistémico: entidades (Markdown) + derivaciones (JSONL) + índice derivado (SQLite) |
| **Derivation / Activity** | Registro inmutable de que una entidad fue producida a partir de otras, por un agente, con un instrumento |
| **EvidenceLink** | Relación tipada Claim↔(Source\|Asset) con locator obligatorio |
| **Capability** | Unidad de extensión con manifest y límites. Puede ser primitive, method (skill) o chain (composición); no implica determinismo |
| **Chain** | Composición declarativa y **opcional** de capabilities con contrato de artefactos entre pasos |
| **Posture** | El rol de verificación de un subagente (scout/worker/verifier/writer/critic) |
| **Oracle** | Comparador mecánico de una propiedad declarada bajo supuestos/tolerancias; no decide verdad científica ni validez metodológica |
| **env_digest** | Identidad del entorno capturado; no garantiza captura completa ni reproducción observada. Faltantes se declaran |
| **Gate** | Condición de integridad/permisos o de uso/publicación según política; una decisión humana de publicación no certifica verdad científica |
| **Promotion** | Admisión explícita de output temporal/propuesta a registro durable; publicar o exportar requiere autorización separada |
| **Staleness** | Aviso de dependencias/versiones cambiadas que exige reevaluar aplicabilidad de checks; no prueba falsedad |
| **Research** | La investigación completa, unidad persistente de meses |
| **Session** | La conversación Pi, unidad de interacción, efímera |
