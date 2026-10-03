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
> **Revisión 5 (cierre de decisiones).** Se **resolvieron OQ13** (`code_review` advisory por defecto; **el oráculo gatea, el review informa** — §7.4), **OQ14** (code subjects hermanos fuera del research, un repo por subject) y **OQ17** (taxonomía de 7 tipos sí, tablas no). Se agregó **§24** con la propuesta para **OQ2/OQ3/OQ12**, las tres decisiones acopladas que **bloquean la implementación** del ledger.
>
> **Revisión 6 (diseño cerrado).** Se agregó **§20.1**, que cierra **OQ1–OQ12**: todas resueltas o diferidas con **default explícito y trigger declarado**. **No quedan decisiones abiertas ni bloqueantes.**
>
> ---
>
> ### Punto de entrada (si volvés en unos meses)
>
> **Diseño cerrado.** No hay hilos abiertos: todas las decisiones están tomadas o diferidas con default y trigger (§20.1). Para retomar sin releer 24 secciones, el orden de lectura es:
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
> **Estado de implementación: no iniciada.** La tarea terminó en arquitectura por mandato explícito. El primer corte de código sería `srh-core` (tipos + `event.schema.json` + `capability.contract`, sin lógica volútil) y después `srh-ledger`.

> Convención de lectura: el texto va en español; **identificadores, nombres de entidad, claves de configuración, rutas y esquemas van en inglés**, porque son el vocabulario con el que después se escribe el código. Cuando afirmo algo sobre un proyecto, va con evidencia `ruta:línea` o con fuente externa. Cuando es opinión de diseño, va marcado como **[decisión]** o **[hipótesis]**.

---

## 1. Executive Summary

### 1.1 La pregunta

> ¿Cómo debería diseñarse un research harness sobre Pi que conserve las fortalezas de un coding-agent harness como gentle-shell, incorpore las ideas de un research agent como Feynman y permita integrar nuevas capacidades científicas sin convertirse en un workflow rígido?

### 1.2 La respuesta en una frase

**Separar cuatro capas que hoy están mezcladas en todas las referencias estudiadas**

1. **Runtime** → Pi. Conversación, tools, sesiones, contexto, providers.
2. **Epistemic substrate** → un *ledger* de investigación: grafo append-only de aserciones y derivaciones. **Esto no existe ni en gentle ni en Feynman.**
3. **Capability fleet** → paquetes de capacidad deterministas y opcionales, con manifest y contrato de provenance.
4. **Methodology packets** → skills, prompts y *chains* declarativas que son **sugerencias de camino, nunca estados del sistema**.

### 1.3 Las siete decisiones que definen esta arquitectura

| # | Decisión | Por qué |
|---|---|---|
| **D1** | El sustrato epistémico es un **grafo de provenance tipado** basado en W3C PROV-DM, no una carpeta de documentos | Feynman tiene trazabilidad *a nivel documento* (`.provenance.md` como contabilidad de fuentes). Nadie en el landscape tiene trazabilidad *a nivel claim con locator*. Es la diferencia entre "auditable" y "verificable". |
| **D2** | **Persistencia en dos niveles**: sesión (efímera, Pi JSONL) y *research* (durable, meses). El puente es explícito: *nada es conocimiento hasta que está en el ledger* | gentle-shell persiste **proceso** (`odd/tasks/*.md`); Feynman persiste **narrativa** (`CHANGELOG.md`, artefactos). Faltaba persistir **episteme**: qué creemos, por qué, con cuánta fuerza. |
| **D3** | **El estado de verificación se deriva, nunca se declara.** `claim.status = verified` solo existe si hay una *Actividad de verificación* cuyo agente es distinto del autor | Es la mejor idea de Feynman (`.feynman/agents/verifier.md`) endurecida: Feynman la pide por prompt, nosotros la hacemos estructuralmente imposible de falsear. |
| **D4** | La unidad de extensión es la **capability**, no el agente. Y la activación de capabilities es **demand-driven**, no por modo | Resuelve simultáneamente "coding no debe aparecer artificialmente" y "no quiero un workflow obligatorio", sin introducir una máquina de estados. |
| **D5** | **Un orquestador + roles como *posturas de verificación*, no como cargos.** El disparador de delegación es contexto/paralelismo/independencia, nunca "existe el rol" | Evita la inflación de agentes. En investigación el fallo caro es la autocofirmación, entonces los roles que importan son los que la rompen. |
| **D6** | **Oraláculos mecánicos antes que opiniones de modelo.** Donde existe un oráculo determinista (re-ejecutar un experimento, verificar una URL, sympy, un test), la verificación es mecánica. El modelo verifica solo donde no hay oráculo | Un "verifier agent" opinando sobre un resultado numérico es teatro. Re-ejecutar y comparar es verificación. |
| **D7** | **Mecanismo de verdad *human-editable* + índice derivado.** Los archivos Markdown son la verdad de las entidades; el JSONL es la verdad de los eventos; SQLite es índice reconstruible | Sobre meses, el proyecto debe sobrevivir a la muerte de la herramienta. Regla RO-Crate aplicada a la memoria del agente. |
| **D8** | **Dos loops, un puente.** El código vive en *code subjects* gobernados por el harness de gentle (inner loop, git, review con lenses de software). El conocimiento vive en el ledger (outer loop, epistemología). El puente es la entidad `Run` | Un research científico casi siempre contiene software (análisis, simulación, digitalización). Ahí la disciplina de gentle —tests, verificación, revisión, cambios acotados— **es** la correcta, y reusarla es el mayor apalancamiento del diseño. No hay conflicto de autoridad porque la aprobación de gentle es **advisory** por diseño (§7.4) |

### 1.4 Propiedades de la arquitectura resultante

- Una investigación **puramente bibliográfica** y una **intensiva en HPC** son el mismo sistema con distinto conjunto de capabilities activas (§19).
- **No hay estados obligatorios.** El sistema *gatea integridad*, no *secuencia*.
- El **código es una capability más** (`code.*`, `compute.*`), no una capa fundacional. La disciplina de desarrollo de software de gentle (TDD, work-unit commits, verificación) se hereda **dentro de una Actividad experimental**, no como marco del sistema.
- La **trazabilidad es core**; la **infraestructura científica es opcional**. Si OpenAlex está caído, la investigación sigue siendo válida, solo queda marcada `unverified`.

### 1.5 Advertencia de alcance

Esta arquitectura **no** optimiza para CFD, ni para HPC, ni para escribir papers. Optimiza para la abstracción pedida: *Pi como runtime + infraestructura de agente/coding de gentle + metodología de research de Feynman + sistema extensible de capacidades científicas*. Las seis validaciones de §19 existen para **falsar sesgos**, no para elegir un dominio.

---

## 2. Landscape

### 2.1 Lo que se estudió a nivel de código

| Sistema | Naturaleza | Evidencia relevada |
|---|---|---|
| **Pi** (`@earendil-works/pi-coding-agent@1.0.0`, MIT) | Runtime de agente. Sesiones JSONL en árbol con branches, compaction, extensions TS in-process, skills, prompt templates, themes, packages npm/git, RPC/SDK, MCP | `docs/how-pi-works.md`, `docs/skills.md`, `docs/packages.md`, `docs/extensions.md`, `docs/session-format.md`, `docs/compaction.md` |
| **gentle-pi / gentle-shell** (`package.json:"gentle-pi"` v4.0.0, MIT) | Harness de desarrollo sobre Pi: orquestador + subagentes + ODD/RDD + review nativo | `extensions/` (18 módulos), `lib/` (170+ módulos), `assets/orchestrator*.md`, `assets/chains/4r-review.chain.md`, `runtime/gentle-shell-launcher.mjs` |
| **gentle-ai** (Go, MIT) | Autoridad de review, provisioning, contratos, CLI auditado | `contracts/review-provider-contract-mirror/provider-contract.lock.json`, `internal/`, `cmd/` |
| **Feynman** (`@companion-ai/feynman@0.5.24`, MIT en `package.json`, **sin archivo LICENSE en el tarball**) | Research agent sobre Pi: 4 subagentes, 11 prompts, 16 skills, extension de research-tools, provenance sidecars | `.feynman/SYSTEM.md`, `.feynman/agents/*.md`, `AGENTS.md`, `prompts/*.md`, `skills/*/SKILL.md`, `extensions/research-tools/`, `dist/pi/*.js`, `dist/model/catalog.js` |

### 2.2 Referencias externas estudiadas (con la pieza que aportan)

| Referencia | Pieza arquitectónica que aporta | Descartable / limitación |
|---|---|---|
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
|---|---|---|---|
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
|---|---|---|
| **ODD (authorize/explore/classify/track/implement/close)** | Workflow de desarrollo con tareas durables | Su *forma* (track antes de la primera escritura, evidencia por tarea, cierre por commit) sí sirve. Su *contenido* (feature branches, commits, PR) no. En investigación el "cierre" de una tarea es *evidencia registrada*, no un commit |
| **RDD / review authority / lineage** | Autoridad de revisión ligada a candados Git: lineage, revision, candidate, acknowledgement | Está acoplada a "el candidato es un commit o un PR slice". En investigación el candidato es un **claim o un artefacto**, y la autoridad debe resolver sobre el ledger, no sobre Git |
| **`native-review-cli.ts` (162 KB), `review-*` (30+ módulos)** | Maquinaria de review de código | Enorme y específica. Reutilizable conceptualmente la *independencia del verificador*, no el mecanismo |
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

### 4.2 Invariantes arquitectónicos de Feynman (los 10 que definen el sistema)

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
|---|---|---|---|
| Contrato epistémico | `.feynman/SYSTEM.md` (42 líneas) | **Integrity policy** como artefacto versionado y por capa | Nosotros lo dividimos: política inmutable (core) + política por investigación |
| Rol `verifier` | Prompt + `fetch_content` para verificar URLs | **Derivation-based verification** | Feynman lo pide; nosotros lo hacemos estructural |
| `.provenance.md` | Sidecar con contabilidad de fuentes | **Provenance sidecar como proyección del ledger** | Nuestro sidecar se *genera*, no se escribe a mano |
| `autoresearch.jsonl` | Loop acotado con keep/revert | **Failed-approach memory** + oráculo mecánico por benchmark | Es la semilla más valiosa y la más subexplotada |
| Esquema de paper por secciones | `alpha-sections.ts` (abstract…conclusion) | **Document schema registry por tipo de entregable** | Generalizar a review, informe técnico, protocolo, preprint |
| Model routing anti-premium | `catalog.js:compareByResearchPreference` | **Budget governor** por investigación | Nosotros lo generalizamos a presupuesto con techo duro |
| Slug-based isolation | Prefijo `<slug>-` en todo archivo | **Research-scoped sandboxing** | Lo llevamos a la raíz de la investigación, no del run |
| Subagentes | 4 con `tools` acotadas | **Role-shaped verification postures** | Conservamos los 4 y agregamos `scout` (de gentle) |

### 4.4 Qué no resuelve Feynman (nuestro diferencial)

| Gap | Consecuencia | Nuestra respuesta |
|---|---|---|
| **No hay grafo claim↔evidencia.** La provenance es *contabilidad documental* | No se puede preguntar "¿qué sostiene esta afirmación?", "¿qué se cae si retracto esta fuente?", "¿dónde hay contradicción?" | **Ledger con `EvidenceLink` y locator obligatorio** (§8, §12) |
| **Estado de verificación declarado en prosa** | El verifier *dice* que verificó; nada lo obliga. Un writer puede saltarse el paso | `status` derivado de derivaciones; ausencia de derivación ⇒ `unverified` |
| **Nada de computación/experimento como provenance** | `replication` y `autoresearch` existen, pero los `runs` no producen un registro de derivación con entorno | **`Run` como entidad de primera clase con environment digest obligatorio** (§15) |
| **Modelo de sesión = espacio de trabajo** | La unidad es "el directorio donde corriste Feynman"; no hay jerarquía research→questions→artifacts | **`Research` como raíz durable con preguntas, ledger y manifiesto** (§6) |
| **Trazabilidad de figuras/tablas** | No modela "esta figura salió de este CSV que salió de este paper" | **Cadena de artefactos** (§13) |
| **Sin gates humanos en el ledger** | Todo lo decide el agente | **Promoción a human-confirmed para claims de alto impacto** (§20, OQ3) |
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

- **meta-pipe / otto-SR / SynthScholar / A4SLR / agentic-research** → aportan algo decisivo: **dónde van los gates humanos**. Todos convergen en que screening, extracción de evidencia y evaluación de riesgo de sesgo requieren decisión humana registrada. Esto valida que en nuestro ledger exista **`Decision` como entidad** y que ciertas transiciones de estado exijan firma humana (§12.5).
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

---

## 6. Architectural Principles

Los principios se ordenan por poder de decisión: cuando dos alternativas empatan, gana el principio de número más bajo.

| # | Principio | Consecuencia operativa |
|---|---|---|
| **P1** | **Pi es el runtime, nunca la ontología.** Ningún concepto científico puede existir solo dentro de un prompt | Todo concepto relevante tiene representación en archivos. Un prompt *sugiere*, el ledger *define* |
| **P2** | **La verdad es append-only y reconstruible desde archivos planos.** Sin estado oculto | SQLite es índice derivado y descartable. Borrar el índice y reconstruirlo debe ser trivial |
| **P3** | **El estado de verificación se deriva, no se declara.** Sin derivación ⇒ `unverified` | Un agente no puede escribir `verified`. Solo puede crear la Actividad que lo produce |
| **P4** | **Las capabilities son opcionales; la integridad no.** El sistema degrada a `unverified`, nunca a inválido | Toda capability declara qué se pierde si falta; el ledger lo registra |
| **P5** | **Composición sobre configuración.** Un workflow es un camino sugerido, nunca un estado | No hay `research.phase`. Hay entidades y derivaciones; los chains se ofrecen |
| **P6** | **Oraláculos mecánicos antes que opiniones de modelo.** Si existe verificación determinista, se usa | `replicate` (re-ejecutar) > `verify-by-reading`. Esto cambia el diseño de §15 |
| **P7** | **Toda verdad durable lleva tres cosas: identidad, locator y derivación** | `content_hash` (identidad), `locator` (dónde exactamente), `activity_id` (cómo se produjo). Sin las tres, la entidad no es durable |
| **P8** | **El contexto es un presupuesto, no un contenedor.** Lazy loading, retornos acotados, handoff por archivo | Igual que gentle: nada entra al contexto sin justificar su coste (§10.4) |
| **P9** | **La independencia es un recurso que se aprovisiona, no se espera** | El verificador se provisiona con contexto y (si aplica) familia de modelo distintos |
| **P10** | **El humano decide en el nivel epistémico, no en el nivel de proceso** | El humano no aprueba "pasos"; aprueba/desafía **claims, decisiones y promociones** |
| **P11** | **Cada componente es un paquete independiente: nada se forkea, se vendorea ni se parchea** | Es lo que permite actualizar `gentle-ai`, `gentle-pi`, Pi o una capability **sin tocar código ajeno**, cada uno a su ritmo. El precio se paga en **contrato negociado y versionado** (§23): lo que no se paga en contrato se paga en acoplamiento oculto |

---

## 7. System Architecture

### 7.1 Vista de capas

```
┌──────────────────────────────────────────────────────────────────────────────┐
│  L4 · METHODOLOGY PACKETS            (opcional, declarativo, NO estados)     │
│   skills/ · prompts/ · chains/*.chain.md · templates/ · journal-templates/    │
│   ── enseñan secuencias; nunca las imponen ──                                 │
├──────────────────────────────────────────────────────────────────────────────┤
│  L3 · CAPABILITY FLEET               (opcional, determinista, manifest)      │
│   lit.*      doc.*     evidence.*   figure.*   math.*                        │
│   data.*     code.*    compute.*    hpc.*      render.*    provenance.*      │
│   ── cada una: tools + manifest + contrato de provenance ──                   │
├──────────────────────────────────────────────────────────────────────────────┤
│  L2 · LEDGER / EPISTEMIC SUBSTRATE   (CORE — obligatorio)                    │
│   entities:  Question Source Asset Claim EvidenceLink Run Artifact Decision  │
│   edges:     Activity (Entity→Entity) — PROV-DM especializado                │
│   files:     markdown (entidades) + events.jsonl (derivaciones) + index.sqlite│
│   ── la única fuente de verdad de conocimiento ──                             │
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
  L -->|gate de integridad| G{¿verificación existe?}
  G -->|no| NV[status = unverified]
  G -->|sí| V[status derivado]
  H[Humano] -->|aprueba claims y decisiones| L
```

### 7.3 Contrato de las capas (quién puede tocar qué)

| Capa | Puede leer | Puede escribir | Puede delegar | Puede llamar red/compute |
|---|---|---|---|---|
| L4 Methodology | L3, L2 | nada (solo propone) | no | no |
| L3 Capability | L2 (lectura de inputs declarados) | **solo** vía emisión de derivaciones + artefactos | no | sí (declarado en manifest) |
| L2 Ledger | todo | **solo** append de eventos | no | no |
| L1 Harness | L2, L4 | L2 vía L3 o vía ingesta | sí | solo a través de L3 |
| L0 Pi | todo | sesión | sí | sí (tools del usuario) |

**La regla dura:** una capability **nunca** muta el ledger directamente. Emite un *evento de derivación* con `uses`/`wasGeneratedBy` y el ledger decide. Esto hace la provenance no-bypasseable, que es el punto entero de **D1/D3**.

---

### 7.4 Composición con el harness de código — dos loops, un puente

**La premisa:** una investigación científica casi siempre incluye trabajo de software — limpieza y análisis de datos, código de simulación, scripts de digitalización, generación de figuras, pipelines de reproducibilidad. Ese trabajo tiene exactamente las propiedades para las que `gentle` fue construido: corrección, tests, reproducibilidad, mantenimiento y review acotado. Reusar gentle ahí **no es una concesión: es el mayor apalancamiento del diseño**, porque ya existe y ya está probado para eso.

```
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

```
review_receipt  ──▶  es UN input de la derivación de Claim.status, no LA derivación
```

**La regla derivada: el oráculo gatea, el review informa.**

| Evidencia del `Run` | Efecto sobre `Claim.status` |
|---|---|
| Oráculo mecánico **PASS** (re-run / checksum / metric_compare) **+** `env_digest` | puede alcanzar `verified` |
| Sin oráculo declarado | tope `supported`, y el ledger lo marca `oracle: none` |
| `env_digest` ausente | `unreproducible` → tope `supported` |
| `code_review` | **no afecta el status.** Se registra como `approved` / `advisory-only` / `absent`: visible y consultable, pero no gatea |

**Por qué el review no gatea, y por qué el oráculo sí.** Un review de código no prueba que el código sea correcto: prueba que cuatro lenses lo miraron. Es evidencia **inferencial** sobre *legibilidad, resiliencia y mantenibilidad* — es decir, sobre el **trabajo futuro**, no sobre la validez de *este* resultado. La corrección de *este* resultado la prueba un oráculo determinista (**P6**). Gatear el status epistémico con un review sería cambiar una prueba por una opinión.

Y hay un motivo de dominio que refuerza lo mismo: una investigación científica **no deriva en software comercial**. El riesgo que un gate de review protege —"se publica software defectuoso a usuarios"— no es el riesgo de la investigación. El riesgo real es **"un claim descansa en código defectuoso que nadie probó"**, y eso se protege con el oráculo, no con una revisión.

**Qué gatea entonces el review.** `code_review` controla una sola cosa, y es la correcta: si el code subject puede **promoverse a deliverable reutilizable** (un código de simulación que se publica, un paquete de replicación que otros van a ejecutar). Ahí la mantenibilidad *es* un resultado de investigación y el switch se pone en `required`. Por defecto, `advisory`.

**El efecto de segundo orden, y es el importante.** Si el oráculo es el gate y el review no, entonces **el oráculo pasa a ser la pieza crítica**: el campo `oracle` de `capability.yaml` (§15.3) deja de ser declarativo y pasa a ser *load-bearing*. Y habilita la consulta más útil del ledger para la integridad:

```text
oracle_coverage(question) → «68% de los claims de esta pregunta descansan en Runs
                             con oráculo mecánico; 32% en Runs sin oráculo»
```

Ninguno de los sistemas estudiados puede responder esa pregunta. Es la métrica que dice cuánto de tu evidencia es **mecánicamente verificable**, y es exactamente lo que un revisor escptico va a preguntar.

#### 7.4.1 Frontera de integración (lo que hay que respetar)

| Aspecto | Contrato verificado | Evidencia |
|---|---|---|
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
|---|---|---|---|
| **Código** (análisis, simulación, repro) | **gentle** | 4R (risk/resilience/readability/reliability) | Sus heurísticas de disparo son las correctas para código |
| **Claims, evidencia, manuscrito** | **Nuestro `critic` + skills de método** | Lenses de dominio (rigor metodológico, validez estadística, integridad de citas) como assets Markdown + derivaciones del ledger | Es review epistémico, no de código. Es tuyo y debe evolucionar con tu dominio |

**Y no se confunde el modelo de tareas.** Las tareas de ODD de gentle (`odd/tasks/*.md`) rastrean el desarrollo de una *feature*; las tareas del ledger rastrean el avance hacia una *pregunta*. Ciclos de vida distintos, unidos por el `Run`. No se unifican.

---

## 8. Core Abstractions

Evaluación de cada concepto propuesto por el usuario con el criterio: **¿tiene ciclo de vida propio? ¿tiene rol de provenance propio? ¿algo se rompe sin él?**

### 8.1 Adoptados (core)

| Entidad | Definición | Ciclo de vida | Por qué es necesaria |
|---|---|---|---|
| **Research** | La raíz durable. Identidad, alcance, políticas, capabilities activas, presupuesto | Abre → activo → archivado | Es la unidad persistente (§6). Sin ella no hay continuidad de meses |
| **Question** | Una pregunta de investigación, refinable, sub-divisible, con estado (`open`/`answered`/`abandoned`) | Nace → refina → responde/abandona | Ancla el grafo. Una investigación es pregunta-céntrica, no artefacto-céntrica |
| **Source** | Entidad bibliográfica/registro externo con identificador estable (`doi`, `arxiv`, `s2`, `isbn`, `url`) | Descubierta → resuelta → usada → (retractada/reemplazada) | Es el anclaje de verdad *externa*. Sin identidad estable, la trazabilidad es textual y frágil |
| **Asset** | Recurso recuperable concreto y content-addressed (PDF, CSV, imagen, notebook, script, output) | Adquirido/creado → hasheado → referenciado | Todo lo que se puede leer, ejecutar o citar es un Asset. Es el puente entre "esto es un archivo" y el grafo |
| **Claim** | Aserción atómica, con `stance` (`supports`/`refutes`/`inconclusive`) y `confidence` **derivada** | Propuesta → sustentada → verificada / desafiada / retractada | Es la unidad epistémica. Todo el valor de la arquitectura depende de que exista |
| **EvidenceLink** | Relación Claim↔(Source\|Asset) con `relation` (`supports`/`refutes`/`mentions`) y **`locator` obligatorio** (page/section/figure/table/sentence-span) | Creada → contestada → reemplazada | **El átomo de trazabilidad.** El locator es lo que separa "citado" de "verificable" (§12) |
| **Run** | Una derivación ejecutada: extracción, análisis, simulación, experimento, medición, re-ejecución. Con `params`, `env_digest`, `inputs`, `outputs`, `status` | Planificado → ejecutado → registrado → fallido/repetido | Es el `Activity` de PROV con carga científica. Hace la reproducibilidad una propiedad del grafo |
| **Artifact** | Entregable producido (figura, tabla, sección, reporte, dataset procesado). Distinto de `Asset` por tener **derivación entrante** | Generado → versionado → publicado | Permite la cadena `Paper→Figure→Extracted Data→Analysis→New Figure→Manuscript` (§13) |
| **Decision** | Decisión registrada con racional: qué se eligió, qué se descartó y por qué | Tomada → revisada → superseded | Memoria de caminos fallidos + gates humanos de PRISMA/meta-pipe. Barato de agregar, carísimo de perder |
| **Task** | Unidad de trabajo (estado de *proceso*, no de conocimiento) | Abierta → en curso → cerrada/bloqueada | Continuidad operativa. Lleva el peso que en gentle lleva `odd/tasks/*.md`, pero liviano |

### 8.2 Rechazados / fundidos (y por qué)

| Concepto propuesto | Veredicto | Razón |
|---|---|---|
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
| **Table / Figure** | **`Artifact` con `kind`** | Figure y Table son presentaciones de datos. Son Artifacts con un renderer asociado |

### 8.3 Relaciones (el vocabulario de bordes)

```
Question  ──addressed_by────────▶ Run | Source | Claim
Source    ──has_asset───────────▶ Asset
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

```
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
    │ return │ │compute │ │ inde-│ │ claims │ │        │
    └────────┘ └────────┘ │ pend │ └────────┘ └────────┘
                          └──────┘
```

### 9.2 Por qué no más agentes

#### Test de admisión para crear un subagente (los tres son obligatorios para crear uno nuevo)

| # | Condición | Justificación |
|---|---|---|
| **A1** | **Presupuesto de contexto**: la tarea leería más de ~10k tokens que el padre no necesita | Regla de gentle (`assets/orchestrator.md`). Es la razón #1 de delegar |
| **A2** | **Independencia requerida**: la tarea es una *verificación* y debe tener contexto (y opcionalmente familia de modelo) distinto del autor | Rompe la autocofirmación. Es el corazón de **P9** y **D3** |
| **A3** | **Paralelismo real**: dos o más ramas independientes que no comparten escritura | Regla base: escritura single-threaded, lectura paralelizable |

**Anti-test:** *"¿Existe el rol en la literatura?"* → **no es admisible como razón.**

Las cinco posturas actuales satisfacen A1/A2/A3 así:

| Postura | A1 | A2 | A3 | Charter |
|---|---|---|---|---|
| `scout` | ✅ | — | ✅ | Exploración read-only, retorno acotado con `path:line` |
| `worker` | — | — | — | Escritura acotada: código, extracción, cómputo. Una superficie de edición declarada |
| `verifier` | ✅ | ✅✅ | ✅ | Adversarial, contexto independiente, **y oráculo mecánico si existe** |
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

```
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

1. Toda Actividad lleva `wasAttributedTo: <agent_id>` y `session_id`.
2. Cuando un `worker` produce un `Artifact`, la derivación incluye `used: [<input hashes>]` y `instrument: <capability_id>`. El padre **no re-declara** la derivación.
3. `CRITIC` y `VERIFIER` **nunca** editan el claim: emiten una derivación `verification` o `refutation` que apunta al claim. El estado del claim se recomputa (§12.3).
4. Si un subagente falla, se registra un `Decision`/`Task` con `blocked`, no se omite (**lección directa de `SYSTEM.md` de Feynman**: "record the failure and still write the requested artifact with a clear Blocked or Unverified status").

### 9.6 Cómo se evita la duplicación de contexto

| Mecanismo | Origen | Efecto |
|---|---|---|
| Regla de evidence-budget (≤3 lecturas, ~10k tokens) | gentle `assets/orchestrator.md` | El padre lee solo lo que necesita para decidir |
| Retorno de scout ≤ ~2k tokens con `path:line` | gentle (regla de evidence-budget) | Evita el "scout que devuelve todo" |
| Handoff por archivo | gentle + Feynman | Los intermedios no vuelven al contexto |
| `capability_describe` en vez de tools cargadas | nueva (§10.4) | El inventario de tools no infla el system prompt |
| **El ledger como caché de conocimiento** | nueva | Un hallazgo ya verificado no se re-descubre: se consulta |

El último punto es el más subestimado: en gentle y Feynman, un hallazgo verificado vive en un `.md` que nadie indexa. En nuestro sistema, un claim verificado es una **query de una línea**. Eso convierte el ledger en el principal ahorrador de contexto del sistema.

### 9.7 Comparación de alternativas de orquestación

| Modelo | Cuándo gana | Cuándo pierde | Veredicto |
|---|---|---|---|
| **Single agent + tools** | Research pequeño, contexto suficiente, alta cohesión | Research largo: el contexto explota y no hay independencia | Es el fallback correcto, no el default |
| **Orquestador + posturas (elegido)** | Research real, largo, con necesidad de verificación | Overhead de delegación en tareas triviales | ✅ Elegido. La delegación es **demand-driven** (A1/A2/A3), no estructural |
| **Pipeline rígido (AI Scientist)** | Benchmark reproducible, dominio fijo | Investigación real: el camino no se sabe de antemano | ❌ Anti-patrón (evidencia de evaluación externa del propio sistema) |
| **Enjambre de especialistas permanentes** | Problemas altamente paralelizables y homogéneos | Investigación exploratoria; duplica contexto y coordinación | ❌ Contradice "no multiplicar agentes" |
| **Debate multi-agente** | Desempate sobre juicios ambiguos | Coste 3–5×, convergencia a consenso no a verdad | ⚠️ Solo como `critic` acotado, nunca como mecanismo de prueba |

---

## 10. Tool Architecture

### 10.1 Tres capas de capacidad

| Capa | Nombre | Naturaleza | Test de admisión |
|---|---|---|---|
| **L0-cap** | **Primitive** | Determinista, sin LLM. Librería o proceso externo. Ej.: `lit.resolve_doi`, `doc.parse_pdf`, `math.sympy_solve`, `data.pandas_run`, `compute.slurm_submit`, `render.pandoc` | ¿Es determinista y testeable con un oráculo? Si no, no es primitive |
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

determinism: deterministic # deterministic | stochastic
network: required          # none | required | optional
auth: [openalex.key]       # opcional
cost: { model: none, tokens: 0, wall_s: 5, money: low }

model_profile:
  default: { model: fast, thinking: low }
  on_retry: { model: balanced, thinking: medium }

fallback_when_unavailable: "Source discovery unavailable: mark all downstream claims unverified"
limitations: "OpenAlex no cubre literatura no indexada; cobertura sesgada a STEM anglosajón"
```

Campos que hacen trabajo real:

| Campo | Qué habilita |
|---|---|
| `produces` / `consumes` | **Type-checking de chains**: una chain solo compone capabilities cuyos tipos encajan. Da flexibilidad sin rigidez |
| `emits_derivation` | El wrapper genera la derivación automáticamente. **La provenance no depende de que el agente se acuerde** |
| `determinism` | Decide si un resultado puede usarse como oráculo en verificación (**P6**) |
| `fallback_when_unavailable` | Materializa **P4**: qué se degrada, explícitamente |
| `model_profile` | Routing de §17 sin acoplar a proveedor |
| `limitations` | Se expone al agente en `capability_describe` para que no use una tool fuera de su dominio |

### 10.3 Taxonomía de capabilities por namespace

#### Literatura
`lit.search` (multi-fuente) · `lit.resolve` (DOI/arXiv/PMID → Source canónico) · `lit.expand` (cited-by / references / co-citations) · `lit.similar` (recomendación) · `lit.corpus_search` (búsqueda **restringida a la bibliografía seleccionada** — crucial para escribir sin alucinar) · `lit.verify_citation` (¿el DOI existe, el título y año coinciden?) · `lit.retraction_check` (Retraction Watch / Crossref updates)

#### Documentos
`doc.fetch` (URL/DOI → Asset, con `content_hash`) · `doc.parse_pdf` (texto estructurado + layout) · `doc.sections` · `doc.figures` · `doc.tables` · `doc.equations` · `doc.ocr` (fallback escaneado) · `doc.references_extract` (→ `Source` + `Asset`)

#### Evidencia
`evidence.extract_claims` (LLM + locator obligatorio) · `evidence.link` (Claim↔Source con locator) · `evidence.verify_locator` (¿la cita respalda *ese* número?) · `evidence.detect_contradiction` (par de Claims → `contradicts`) · `evidence.grade` (fuerza de evidencia por método: PRISMA/GRADE-style scorecard) · `evidence.lineage` (query: qué sostiene qué, y qué se cae si retracto esta fuente)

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

#### Provenance (namespace interno, siempre presente)
`prov.emit` · `prov.query` · `prov.export_rocrate` · `prov.diff` (¿cambió el resultado entre dos Runs?) · `prov.staleness` (¿este claim depende de un Asset que cambió?)

### 10.4 Cómo se registran y consumen (sin inflar el contexto)

**El problema:** con 60+ capabilities, cargar todas las tools destruye el contexto. La solución en dos pasos:

```
System prompt contiene SOLO:
  namespaces: lit doc evidence figure math data code compute hpc render prov
  + tool: capability_search(query | namespace)
  + tool: capability_describe(capability_id)   ← devuelve manifest + schema de params
  + tools core: read write edit bash ledger_* subagent todo

Cuando el modelo decide que necesita literatura:
  capability_describe("lit.search")  → manifest + schema   (~200 tokens)
  → la tool queda expuesta para el resto de la sesión
  (activación dinámica; Pi soporta exposición dinámica de tools)
```

Esto es la generalización de `extensions/quiet-tools.ts` + `lib/quiet-tools-config.ts` de gentle (`PI_PRETTY_SUPPRESSED_TOOL_NAMES`, `mergeDisabledTools`). Coste de contexto: **O(namespaces) + O(capabilities usadas)**, no O(capabilities totales).

### 10.5 MCP: frontera, no interfaz interna

| Uso | Veredicto |
|---|---|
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
    capability: prov.verify_independent
    requires: [Claim, EvidenceLink]
    postcondition: "cada Claim.status ∈ {verified, unverified} derivado, nunca declarado"
    independent: true                 # ← exige contexto/modelo distinto
```

#### Propiedades clave
- `checkpoint` es **declarativo por research**, no obligatorio por chain.
- `independent: true` es una **postcondición verificable por el ledger**, no una promesa.
- Un chain es **abandonable en cualquier paso**: el ledger queda consistente con lo que sí pasó. Eso es lo que lo hace "plantilla reutilizable" y no "estado obligatorio".

---

## 11. Research State

### 11.1 La unidad persistente: respuesta

> **El `Research` es la unidad persistente. La `Session` es la unidad de interacción. El `Ledger` es la unidad de conocimiento.**

No se elige entre sesión y proyecto: son tres cosas distintas que las referencias confunden.

| | Session | Research | Ledger |
|---|---|---|---|
| Naturaleza | Conversación | Contenedor | Conocimiento |
| Duración | Horas | Meses | Meses, append-only |
| Verdad | Pi JSONL | Manifest | Markdown + events.jsonl |
| Descartable | Sí (compaction, pruning) | No | No |
| Consultable | No (por diseño) | Sí | **Es el índice de conocimiento** |

Feynman y gentle convergen en un error de escala: **su unidad durable es el directorio de trabajo de un run**. Feynman usa un `slug` por run (`AGENTS.md`); gentle usa `odd/tasks/<feature>.md` por feature. Ninguno modela *la investigación como un objeto que dura y acumula*. La primera vez que el usuario abandona un tema por tres semanas y vuelve, esa diferencia es la que decide si el sistema es útil.

### 11.2 Layout en disco

```
<research-root>/                       # 1 investigación = 1 directorio
├── research.toml                      # identidad, alcance, politicas, presupuesto
├── capabilities.yaml                  # capabilities declaradas + activas
├── questions/
│   ├── Q-001.md                       # + frontmatter: status, parent, relates
│   └── Q-002.md
├── sources/
│   ├── index.json                     # identidad canonica (doi/arxiv/s2/url) -> id
│   └── S-<hash>.md                    # ficha bibliografica + estado (retracted, etc.)
├── corpus/
│   ├── objects/<sha256>               # content-addressed blobs (PDFs, data, imgs)
│   └── attachments/<slug>/            # assets parseados por paper
├── claims/
│   └── C-<short>.md                   # asercion + stance + confidence DERIVADA
├── evidence/
│   └── E-<short>.md                   # claim <-> source/asset + LOCATOR obligatorio
├── runs/
│   └── R-2026-03-04T12-00-00-<short>/ # params.json env.lock logs/ outputs/
├── artifacts/
│   └── A-<short>/                     # manifest.json + el artefacto + el script que lo genera
├── decisions/
│   └── D-004-rechazo-modelo-turbulencia.md
├── tasks/                             # estado de proceso (liviano, tipo ODD)
│   └── T-007.md
├── notes/
│   └── sessions/                      # logs de sesion, lab notebook
├── manuscripts/
│   └── paper-01/  (paper.qmd, refs.bib, style.csl, figures/ ← symlinks o generados)
├── ledger/
│   ├── events.jsonl                   # APPEND-ONLY. Verdad de las derivaciones
│   └── index.sqlite                   # DERIVADO. Reconstruible. Descartable.
└── sessions/                          # (o symlink a Pi session dir)
```

### 11.3 El mecanismo de verdad (y su riesgo declarado)

**Decisión:** *dos verdades complementarias + un índice descartable.*

| Artefacto | Autoridad sobre | Formato | Editabilidad humana |
|---|---|---|---|
| `claims/*.md`, `sources/*.md`, `evidence/*.md`, `questions/*.md`, `decisions/*.md` | **entidades** (qué creemos y qué sabemos) | Markdown + YAML frontmatter | ✅ Alta — Obsidian, git diff, edición manual |
| `ledger/events.jsonl` | **derivaciones** (cómo se produjo) | JSONL append-only | ⚠️ Solo append |
| `ledger/index.sqlite` | nada | SQLite derivado | ❌ Se reconstruye: `research reindex` |

**Por qué Markdown y no un DB:** el conocimiento de una investigación debe sobrevivir a la herramienta, ser diffeable en git y editable a mano. Ésta es la lección de RO-Crate llevada al almacenamiento interno, no solo al export.

**El riesgo, explícito:** *dual-write*. Un humano edita un `.md` y el índice queda desactualizado; o un agente emite un evento que contradice el `.md`.

#### Mitigaciones (obligatorias en el diseño, no opcionales)
1. Todo `.md` de entidad lleva `content_hash` en frontmatter; el índice guarda el hash indexado.
2. Comando `research check` → detecta drift (archivo cambiado sin evento, o evento sin archivo), reporta y **no auto-resuelve**.
3. La reconciliación siempre **preserva ambos lados** y pide decisión humana solo sobre el conflicto real (misma política que `orchestrator-memory.md` de gentle: *"Preserve both versions on irreconcilable edits and ask only about the real conflict"*).
4. Los eventos son **inmutables**; una corrección es un evento nuevo (`retract`, `supersede`), nunca un edit.

### 11.4 Esquema conceptual de eventos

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
  "used":      ["asset:sha256:9f2c...", "source:doi:10.1234/xyz"],
  "generated": ["claim:C-004", "evidence:E-004"],
  "agent":     { "id": "worker-3", "model": "provider/model-id", "session": "ses-77" },
  "env":       { "digest": "sha256:..." },        # solo para kind computacional
  "outcome":   "success",                          # success | failed | blocked | partial
  "note":      "Locators: p.4 §3.2, Figure 2b"
}
```

### 11.5 Escala

| Escala | Estrategia |
|---|---|
| < 1k entidades | Markdown + grep. SQLite es conveniencia |
| 1k–100k | SQLite con FTS5 + el JSONL. Vector index **opcional** |
| > 100k | Sharding por Question / Topic; aún sin graph DB obligatorio |

**Regla:** el vector index y el graph DB son **aceleradores opcionales**. La verdad nunca vive ahí (**extensión de P2**). Nota: guardar embeddings locales en un archivo (p. ej. índice de vectores en disco) es suficiente hasta 100k entidades.

---

## 12. Evidence / Provenance

### 12.1 Las dos cadenas que el sistema debe poder responder

```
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
|---|---|
| **Identidad** | `content_hash` (sha256) para Assets; identificador estable para Sources (`doi`/`arxiv`/`s2`/`url` normalizado) |
| **Derivación automática** | Todo call de capability pasa por el wrapper que emite el evento. El agente **no** puede producir un Asset sin derivación |
| **Locator obligatorio** | Un `EvidenceLink` sin `locator` es inválido por construcción. Un `locator` es una **dirección estructural** `{asset, page?, section?, figure?, table?, span?}`, y el gate mecánico verifica que **resuelva** — no que un texto coincida (§24.4, ADR-0003) |
| **Estado derivado** | `Claim.status` = `∃ verification ∧ agent ≠ author` ? `verified` : `unverified`. Nunca un campo editable |
| **Inmutabilidad y corrección** | `retract` / `supersede` como eventos nuevos. Un claim retractado propaga `stale` a sus derivados |
| **Verificación mecánica preferida** | Si `capability.determinism == deterministic`, la verificación es re-ejecutar y comparar (**P6**) |
| **Consultas de linaje** | `lineage(claim)` → cadena completa; `impact(source)` → qué claims caen si esta fuente se retracta; `staleness(claim)` → si algún input cambió |
| **Export** | `prov.export_rocrate` para interoperar con repositorios |

### 12.3 El grafo de estados de un Claim

```
        ┌──────────────────────────────────────────────────┐
        │  proposed         (creado por extraction/synthesis)
        └────────────┬─────────────────────────────────────┘
                     │ EvidenceLink(s)
                     ▼
        ┌──────────────────────────────────────────────────┐
        │  supported        (≥1 link con relation=supports)
        └───────┬──────────────────────────┬───────────────┘
                │ verification Activity    │ refutation Activity
                │ (independent)            │ (independent)
                ▼                          ▼
   ┌────────────────────────┐    ┌──────────────────────┐
   │ verified               │    │ contested            │──▶ retracted
   │ (derived, no editable) │    └──────────────────────┘
   └───────────┬────────────┘
               │ un input cambia (staleness) o source retractada
               ▼
   ┌────────────────────────┐
   │ stale  →  needs_recheck│──▶ vuelve a supported/unverified
   └────────────────────────┘
```

**Ninguna flecha se dispara por decisión del autor.** Todas se disparan por derivaciones.

### 12.4 Qué es CAPABILITY (opcional, puede faltar)

`lit.verify_citation` · `lit.retraction_check` · `evidence.detect_contradiction` · `evidence.grade` (scorecard de fuerza) · `evidence.verify_locator` (¿la cita respalda *este* número?) · `figure.digitize` con provenance de calibración · `prov.export_rocrate` · `prov.diff` entre Runs · integración con DVC/git-lfs para blobs grandes · captura de provenance de notebook · captura de provenance HPC/Slurm cross-facility.

**La prueba de la separación:** con todas las capabilities apagadas y sin red, el sistema debe poder (a) registrar claims y evidence links a mano, (b) computar `status` derivado, (c) responder consultas de linaje, y (d) exportar Markdown. Todo lo demás es enriquecimiento.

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
                                     # 'required' solo si el código se publica como deliverable
```

Un gate significa: el claim puede existir con `status=supported`, pero **no puede entrar en un Artifact publicado** sin una `promotion` Activity cuyo agente sea humano. Es un gate *epistémico*, coherente con **P10**.

---

## 13. Artifact Model

### 13.1 Asset vs Artifact

| | **Asset** | **Artifact** |
|---|---|---|
| Origen | Adquirido o creado como insumo | **Producido** por una Activity |
| Ejemplos | PDF bajado, CSV crudo, imagen de figura, script | Figura generada, tabla, sección, reporte, dataset procesado |
| Derivación entrante | opcional (`fetch`, `parse`) | **obligatoria** |
| Re-derivable | No (es un hecho externo) | **Sí, en principio** (tiene un script/param que lo produce) |
| Rol en provenance | Ancla de verdad | Nodo intermedio o entregable |

Esta distinción es lo que permite la cadena del enunciado:

```
Paper(Source) → Asset(pdf) → Asset(figura recortada)
  → Run(digitize) → Artifact(CSV)  → Run(analysis) → Artifact(resultado)
  → Run(plot) → Artifact(figura nueva) → Manuscript §4.2
```

Cada flecha es una `Activity` registrada. **Ningún salto se pierde.**

### 13.2 Requisito de re-derivabilidad

Todo `Artifact` debe declarar **cómo se regenera**:

```yaml
# artifacts/A-0042/manifest.json
{
  "kind": "figure",
  "output": "figure-2b.png",
  "regenerate": { "capability": "figure.roundtrip", "params": { "...": "..." } },
  "used": ["artifact:A-0039", "asset:sha256:9f2c..."],
  "run": "R-2026-03-04T12-00-00-ab12",
  "env_digest": "sha256:...",           # si aplica
  "code_revision": "sha256:..."          # hash del script generador
}
```

Un Artifact sin capacidad de re-derivación se marca `not_regenerable` — lo cual es honesto y **visible**. Esto es la diferencia entre "hay una figura" y "hay una figura que puedo volver a producir".

### 13.3 Figuras y tablas

- **Figure** y **Table** son `Artifact` con `kind` y un `renderer` asociado.
- Una figura generada por código lleva **el código al lado** (script + manifiesto).
- Una figura **digitalizada** de un paper lleva: (a) el Asset de la imagen recortada, (b) la calibración de ejes (con incertidumbre), (c) el CSV resultante, (d) **un flag `extraction_error_estimate`**. Esto es crítico y normalmente se omite: una figura digitalizada **no es dato**, es dato estimado, y el sistema debe propagar esa incertidumbre hacia los claims que la usan.
- Un `Manuscript` referencia **siempre** el Artifact, nunca una copia pegada. `manuscript.check` falla si hay números en el texto que no trazan a un Artifact/Claim.

---

## 14. Memory

### 14.1 Tres memorias que no deben confundirse

| Memoria | Naturaleza | Dónde vive | Duración | Qué la escribe |
|---|---|---|---|---|
| **Working** | Conversación, tool calls, razonamiento | Pi session JSONL (+ compaction, branches) | Horas | Pi |
| **Epistemic** | Claims, evidencia, derivaciones, decisiones | El ledger (§11) | Meses | Capabilities vía wrapper |
| **Procedural** | Qué métodos funcionaron, qué caminos fallaron | `decisions/` + `notes/` + skills mejoradas | Meses | Agente + humano |

Y una cuarta, **opcional y derivada**:

| **Semantic accelerator** | Embeddings sobre corpus y ledger | Índice de vectores en disco | Reconstruible | Reindexado |

**La regla que evita el error clásico:** *el ledger es la verdad; los embeddings son caché.* Nunca al revés. El fracaso típico de sistemas RAG-como-KB es que la respuesta "no sé" se convierte en "alucino" cuando el índice está incompleto.

### 14.2 El puente sesión → ledger (promoción)

**No automático, pero casi siempre implícito**

| Qué | Cuándo se promueve | Cómo |
|---|---|---|
| Asset creado por una tool | Automático | El wrapper emite derivación + hash |
| Claim extraído | Automático, `status=supported` | `evidence.extract_claims` requiere locator |
| Claim de alto impacto | **Requiere promoción humana** | Gate de §12.5 |
| Decisión de diseño/metodológica | Cuando el agente o humano la declaró | `decision` event |
| Nota libre | Nunca (queda en `notes/`) | Decisión humana |
| Razonamiento del agente | **Nunca** | Queda en la sesión, se descarta con ella |

**Por qué las notas libres no se promueven solas:** porque el ledger debe poder leerse como el estado *confiable* de la investigación. Si todo entra, nada vale. Ésta es la lección que ni gentle ni Feynman aplican: ambos aceptan que el `CHANGELOG.md` y el plan se conviertan en la memoria de facto, y esos son **proceso**, no **conocimiento**.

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

> **Coding y compute son capabilities, no una capa fundacional. Pero cuando están presentes, su verificación es mecánica.**

La arquitectura conceptual **no** es `Coding Agent + Scientific Tools`. Es `Research Agent` con un namespace `compute.*` que aparece cuando se necesita.

### 15.2 Activación demand-driven (sin "modo")

Cómo se evita que la cadena de tooling de código aparezca en una investigación bibliográfica **sin** introducir un modo:

1. **Lazy exposure** (§10.4): el modelo ve el namespace `compute`, no 25 tools. `capability_describe` las materializa al usarlas.
2. **Declared set** en `capabilities.yaml`: la investigación declara qué está *disponible*, no qué está *activo*. La distinción importa: disponible ≠ cargado.
3. **Sin gate de modo**: el orquestador puede usar `compute.execute` en cualquier momento. No hay estado que lo prohíba ni que lo habilite.

Resultado: una investigación bibliográfica nunca materializa `hpc.slurm_submit`, y una de CFD nunca necesita que se lo habiliten.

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

El resultado es un `Run` con: `params`, `env_digest`, `inputs` (hashes), `outputs`, `logs`, `exit_code`, `host`, `duration`. **Sin `env_digest` el Run se marca `unreproducible`** y los claims que dependen de él no pueden alcanzar `verified`.

### 15.4 Proveedores de ejecución

| Provider | Cuándo | Notas de diseño |
|---|---|---|
| `local` | Iteración rápida, scripts chicos | Sin aislamiento; el `env_digest` es del host |
| `container` | Default para reproducibilidad | Imagen por digest; Feynman ya tiene una skill `docker` con `allowed-tools: Bash(docker:*)` como precedente |
| `remote_ssh` | Máquina propia con más recursos | Captura de `host`, `uname`, `env_digest` remoto |
| `slurm` | HPC | Ver §15.5 |
| `cloud` | Elástico / GPU puntual | Coste declarado en el manifest → entra al budget governor |

**No reimplementar orquestadores:** si el usuario ya usa Snakemake/Nextflow, `compute.execute` puede *delegar* en ellos y capturar el *Workflow Run Crate* como provenance. Competir con ellos es trabajo perdido.

### 15.5 HPC como provider de primera clase (pero opcional)

La evidencia del landscape (RASER, ORNL xLOOP, AGI pipeline, onfield-assistant) dice que HPC necesita: **descomposición a jobs, envío, monitoreo, diagnóstico multi-capa, retry y provenance**. Eso es una interfaz, no una feature difusa:

```
hpc.plan(spec)        → job graph (DAG de jobs Slurm con dependencias)
hpc.submit(jobgraph)  → run_ids[]
hpc.monitor(run_ids)  → estado, cola, uso de recursos
hpc.diagnose(run_id)  → clasificación de fallo (OOM | timeout | node fail | código | entorno)
hpc.collect(run_ids)  → outputs + logs + provenance cross-job
```

**Regla:** el agente no hace polling bloqueante. `hpc.monitor` es *query*, y el Run vive en el ledger con estado `queued/running/done/failed`. Esto permite investigación que avanza mientras un job corre durante 8 horas — algo que ni gentle ni Feynman modelan.

### 15.6 Coding como capability heredada

Cuando una investigación necesita software, se aplica la disciplina de gentle **dentro del `Run`**:

- Cada `runs/R-XXXX/` es un mini-repo con sus tests.
- Test-first donde hay un oráculo determinista (**P6**): RED → GREEN → refactor, con `code.test` como oráculo.
- El commit/branch es opcional y del usuario; lo que **no** es opcional es que el `Artifact` declare su `code_revision` (hash del script generador).
- Un `verifier` con oráculo mecánico es **obligatorio** si el Run alimenta un Claim de alto impacto.

Esto hereda lo mejor de gentle (evidencia de verificación, tamaño de cambio acotado) sin arrastrar la maquinaria de review de código ni la obligación de commits por tarea.

### 15.7 El code subject y su ciclo de vida

Un **code subject** es un repositorio Git (o un directorio que se bootstrapea a uno, `repository_bootstrap.go:15-46`) que contiene el software de una línea de trabajo: un pipeline de análisis, un código de simulación, un conjunto de scripts de digitalización. Se materializa como unidad revisable, y como todo lo demás en este sistema **es opcional**: una investigación bibliográfica tiene cero code subjects.

```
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

- **Asincronía obligatoria.** `review.start` tiene ~120 s de timeout y consume LLM calls; el agente **no** espera bloqueado. El `Run` vive en el ledger con estado `pending_review` y se resuelve cuando el receipt llega. Mismo patrón que §15.5 para jobs largos.
- **Nada de review de código sobre no-código.** El engine de gentle no es domain-agnostic (su vocabulario de enforcement es `commit`/`branch`/`diff`/`pr`). Un manuscrito o un claim no pasan por ahí: pasan por `critic` + lenses de dominio.
- **Un repo por subject, no un mono-repo.** Como el estado de review se indexa por `RepositoryID` y vive en el git common dir, N subjects = N lineages independientes. Eso da aislamiento y permite abandonar un subject sin tocar los demás.
- **El code subject no es la investigación.** Es un *insumo revisable* de un `Run`. Si el code subject se abandona, la investigación sigue: los claims que dependían de él quedan `stale`, no desaparecen.

---

## 16. Writing Layer

### 16.1 El principio

> **El manuscrito es una proyección del ledger, no un documento paralelo.**

El objetivo del enunciado — "minimizar la copia manual de números, referencias, tablas, figuras y resultados" — se logra con una regla dura: **en el manuscrito no hay valores literales que tengan origen en el ledger.**

### 16.2 Pipeline

```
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
|---|---|
| Números copiados a mano | Placeholders resueltos en render: `{{value:claim:C-004#mean}}` → se sustituye desde el ledger. Si el claim cambia, el número cambia |
| Bibliografía desincronizada | `refs.bib` **se genera** desde `sources/`. Editarlo a mano es un error detectable (`bib.check`) |
| Figuras pegadas | El manuscrito referencia el Artifact por id; el build copia desde `artifacts/` |
| Tablas copiadas | Se generan desde el Artifact/Run por script versionado |
| Afirmación sin respaldo | `manuscript.check`: toda oración asertiva del texto debe mapear a un `Claim` con `status ∈ {verified, supported}`; si no, falla con el listado |
| Estilo de cita de revista | CSL por plantilla de journal; el estilo es un dato, no una decisión manual |
| Formato de salida | Pandoc con template de journal; `docx` para co-autores, `pdf` para envío |

### 16.4 Selección de herramientas y la trampa de licencias

| Necesidad | Elección | Por qué |
|---|---|---|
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
  discussion: "cada afirmación debe trazar a un Claim con status != unverified"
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
|---|---|---|
| Extracción estructurada (claims, tablas, metadatos) | `cheap` + thinking low | Alto volumen, baja ambigüedad, verificable mecánicamente |
| Limpieza de OCR / normalización | `cheap` | Igual |
| Parseo de PDF | sin modelo | Determinista (**P6**) |
| Búsqueda bibliográfica | sin modelo (o `cheap` para reformular queries) | API + heurística |
| **Síntesis de literatura** | `strong` + thinking high | Ambigüedad alta, consecuencias altas |
| **Razonamiento matemático / teórico** | `reasoning` + thinking high/max | Donde el error es silencioso |
| **Coding / debugging** | `coding` | Modelo con aptitud de código |
| **Verificación adversarial** | `strong`, **familia distinta al autor** | **P9 + D3** |
| Critical review de dominio | `strong` + thinking high | Requiere juicio |
| Redacción y estilo | `balanced` | Coste/calidad |
| Render / formatos | sin modelo | Determinista |

### 17.3 Cómo se resuelve (precedencia)

```
research.toml  >  capabilities.yaml  >  user settings (Pi)  >  defaults del sistema
```

Overridable por investigación, por capability y por postura. **El orquestador nunca hardcodea un modelo.** Y nunca se nombra un proveedor: se nombran *perfiles* (`fast`, `balanced`, `strong`, `reasoning`, `coding`) que un mapa de perfiles resuelve a modelos concretos.

### 17.4 Independencia del verificador (mecanismo, no intención)

```
verifier = resolve_profile(
    posture    = "verification",
    claim_risk = "high",
    exclude    = { model_family: author_model_family,
                   session:      author_session }   # contexto distinto
)
```

Dos garantías, ambas verificables por el ledger:
1. **Independencia de contexto**: el verificador no ve la sesión del autor (session distinta).
2. **Independencia de modelo**: para claims de alto impacto, familia distinta.

Si no hay modelo alternativo disponible, el sistema **degrada honestamente**: registra `verification_degraded: same_model_family` en la derivación, y el claim **no** alcanza `verified`, alcanza `supported` con la degradación anotada. Preferimos un estado honesto a una verificación fingida.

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

Tres modos de reutilización, distinguidos explícitamente:

- **R** = reutilizar **código** (copiar/vendorizar/depender).
- **A** = reutilizar **arquitectura/ideas** (diseño).
- **D** = usar como **dependencia externa** (binario/servicio/proceso).

| Proyecto | Licencia | Reutilización posible | Condiciones | Observaciones |
|---|---|---|---|---|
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
| **Docling** | **MIT** (código); pesos Apache-2.0/CDLA-Permissive/MIT | **R/A/D** | Verificar licencia de *cada* peso/modelo descargado | **Opción preferida** para parseo de PDF estructurado |
| **Marker** | Código Apache-2.0 (desde v2.0.0); **pesos Surya bajo OpenRAIL-M modificada** con umbrales de ingresos/uso | ⚠️ **D** con cuidado | La restricción está en los **pesos**, no en el código: un producto comercial puede violarla | Riesgo real: el mismo stack puede cambiar de licencia por el modelo, no por el código |
| **PyMuPDF** | **AGPL-3.0** o comercial | ❌ Evitar | AGPL contamina si se distribuye | Alternativas MIT: **pdfplumber**, **Camelot**, **gmft**. `unstructured`: Apache-2.0 |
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
3. **Marker es Apache-2.0 en código pero OpenRAIL-M en pesos.** → El stack de parseo elegido por defecto es **Docling** (MIT) con Tesseract (Apache-2.0) como fallback. `pdfplumber`/`Camelot` (MIT) para tablas. **PyMuPDF (AGPL) fuera.**

### 18.2 Qué recomiendo reutilizar y cómo

| Qué | Modo | Prioridad |
|---|---|---|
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
|---|---|---|
| El binario `gentle-ai` como harness de review de code subjects | **D** | Advisory por diseño; no hay conflicto de autoridad |
| El modo headless negociado (`--contract`) | **D** | Es la frontera de integración estable |
| El contrato `ReviewIntegrationContractV2` + capabilities | **A/D** | Versionado y lockeable |
| Los assets de los 4R review agents | **A** | Markdown, adaptables como referencia |
| La enumeración de `REVIEW_LENS` y la política de disparo | ❌ | En código, específicos de software |
| La maquinaria de ODD/RDD task tracking | ❌ | Ciclos de vida distintos al del ledger (§7.4.2) |

---

## 19. Example Research Scenarios

Seis escenarios usados **solo para falsar sesgos**. Si alguno requiere cambiar el modelo de datos, la arquitectura está sesgada.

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
**Punto crítico:** los `Claim`s que dependen de datos digitalizados heredan la incertidumbre. El ledger propaga `estimated: true, error: ±X`. Un `Claim` basado solo en figures digitalizadas **no puede alcanzar `verified`** sin una segunda fuente o una re-digitización independiente.
**Qué valida:** que la cadena `Asset→Run→Artifact` es de primera clase, y que la incertidumbre de extracción es un dato, no una nota.

### Caso 3 — Teórica (`question → equations → reasoning → verification → conclusion`)

**Capabilities:** `math.sympy`, `math.dimension_analysis`, `math.latex_parse`, `render.latex`, más `lit.*` mínima.
**Cadena:** `Question` → `Claim` (conjetura, `falsifiable_by`) → `Run(derivation)` → `Artifact(derivation.md + latex)` → `Run(verify)` con oráculo **simbólico** (SymPy: ¿la identidad se sostiene?, ¿las dimensiones cierran?, ¿el límite da lo esperado?) → `Claim(verified)`.
**Por qué importa:** es el caso que más tienta al workflow rígido ("primero la literatura, después las ecuaciones"). La arquitectura debe permitir entrar directo a la matemática.
**Verificación:** `math.sympy` y `math.dimension_analysis` son **oraláculos deterministas** → verificación mecánica (**P6**). Es el caso donde el "verifier agent" opinando sería más ridículo.
**Riesgo detectado:** una derivación larga puede tener un error en un paso intermedio. Mitigación de diseño: el `Run(derivation)` puede declarar **pasos intermedios como Claims** con sus propias verificaciones — la granularidad de claim es una decisión abierta (§20 OQ2).

### Caso 4 — Experimental (`question → experiment → observations → data → analysis`)

**Capabilities:** `data.*`, `compute.*`, `code.*`, `render.*`, y quizá `hpc.*`.
**Cadena:** `Question` → `Claim(hipótesis, falsifiable_by: R-xxxx)` → `Run(experiment)` con `env_digest` obligatorio y outputs de instrumento → `Asset(observaciones, kind=measurement)` → `Run(analysis)` con oráculo `metric_compare` → `Artifact(tabla)` → `Claim(supported/refuted)`.
**Verificación:** **la re-ejecución es el verificador** (`prov.diff` entre dos Runs). En `P6` eso es una Activity `replication`, cuyo agente puede ser el mismo (es mecánica) pero cuya *independencia* está en el entorno y el dato.
**Diferencia de `stance`:** acá el `Claim` puede quedar `refuted` — y eso es un resultado con valor. El sistema debe modelar **resultados negativos de forma natural** (no como fallo).

### Caso 5 — Computacional (`question → literature → code → computation → analysis`)

**Capabilities:** `lit.*`, `code.*`, `compute.*` (local/contenedor), `data.*`, `render.*`, y si aplica `hpc.*`.
**Cadena:** literature para el estado del arte → `code.generate` + `code.test` (TDD, oráculo determinista) → `Run(computation)` con `env_digest` e imagen por digest → `Artifact(resultados)` → `Run(analysis)` → `Artifact(figura)` → eventualmente `Manuscript`.
**Qué valida:** que coding es una **capability heredada** y no la arquitectura. El `Run` es un mini-repo con sus tests, pero el sistema no exige feature branches, PRs ni review de código.
**Presupuesto:** el `budget governor` es relevante: iteraciones de cómputo consumen tokens en debugging.

### Caso 6 — Completa (combinación)

**Capabilities:** casi todas.
**Cadena:** literature (Caso 1) → teoría (Caso 3) → modelo computacional (Caso 5) → validación experimental (Caso 4) → manuscrito con figuras de todas las fuentes (Caso 2 + §16).
**Qué valida:** que la **misma** estructura de grafo soporta seis naturalezas distintas de evidencia, y que no hay un punto donde el sistema "cambie de modo". Una investigación completa no es seis workflows encadenados: es un grafo que crece.
**Punto de estrés real:** aquí el `Claim` de la conclusión depende de claims de teoría, cómputo y experimento. La consulta `lineage(claim=conclusion)` debe devolver el árbol completo, y `impact(source=X)` debe mostrar qué conclusiones dependen de una fuente retractada. **Esa consulta es la prueba de que el ledger no es decorativo.**

### 19.1 Matriz de validación (¿está sesgada la arquitectura?)

| Requisito | C1 | C2 | C3 | C4 | C5 | C6 |
|---|---|---|---|---|---|---|
| Funciona sin código | ✅ | ✅ | ✅ | ⚠️ parcial | ❌ | ⚠️ |
| Funciona sin red | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Unidad persistente = Research | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Trazabilidad claim→evidencia | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Verificación mecánica disponible | ✅ | ✅ | ✅✅ | ✅✅ | ✅✅ | ✅ |
| Sin estados obligatorios | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Incertidumbre propagada | — | ✅✅ | — | ✅ | ✅ | ✅ |

**Conclusión:** ningún caso exige cambiar el modelo de datos. Los únicos ajustes son de vocabulario de `kind` y de capabilities activas. **La arquitectura no está sesgada a disciplina.**

---

## 20. Open Questions

Decisiones que **deliberadamente** deben quedar abiertas antes de implementar. Cada una con la tensión real y con las opciones.

**OQ1 — Markdown-como-verdad vs eventos-como-verdad.**
Elegimos Markdown para entidades y JSONL para derivaciones (§11.3). El riesgo de *dual-write* es real. Alternativas: (a) event-sourcing puro con proyecciones generadas (pierde editabilidad humana), (b) Markdown como única verdad con eventos derivados (pierde inmutabilidad), (c) la elegida, con `research check` como control.
*Por qué queda abierta:* la política de reconciliación (¿auto-merge?, ¿qué gana?) no debería decidirse sin uso real.

**OQ2 — Granularidad del `Claim`.**
¿Un claim por oración, por párrafo, por hallazgo? Oración = explosión combinatoria y mantenimiento insostenible. Hallazgo = se pierde el locator fino. Ésta es **la pregunta más profunda del diseño** y afecta directamente el coste de extracción.
*Opciones:* (a) claim por hallazgo con `locator` múltiple, (b) claim atómico con jerarquía `parent_claim`, (c) claim generado solo bajo demanda (al citar), (d) umbral adaptativo por tipo de investigación.

**OQ3 — Quién escribe el ledger: agente o humano.**
Si el agente auto-promueve claims, el ledger se contamina y pierde valor. Si todo requiere firma humana, se abandona el sistema por fricción.
*Opciones:* promoción diferencial por impacto (nuestra propuesta) con umbral configurable; o `supported` automático + `verified` solo con gate.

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
Un resultado nulo es información valiosa (sesgo de publicación) pero multiplica entidades. ¿`Claim` con `stance=inconclusive`? ¿una clase aparte? No decidido.

**OQ9 — Ejecución long-running: bloqueante o durable.**
Un job de 8 h en Slurm ¿pausa al agente, o el `Run` vive en el ledger con estado y el agente continúa? Nuestra inclinación es durable (§15.5), pero requiere un scheduler/notificación que hoy no está diseñado.

**OQ10 — Datos con licencia restringida.**
El proyecto es git-based y content-addressed. ¿Qué pasa con datos que no se pueden redistribuir? ¿Referencias por hash sin blob? ¿Almacenamiento externo con puntero? No decidido.

**OQ11 — Idioma de los artefactos generados.**
Esta propuesta está en español porque es un documento de discusión. Falta decidir la política de idioma para: ledger, skills, prompts, manuscritos, y comentarios de código. Es una decisión de producto, no técnica, pero afecta la reutilización de los prompts de Feynman.

**OQ12 — Confianza en `evidence.extract_claims`.**
La extracción de claims por LLM es el punto más frágil: si extrae mal, el ledger se contamina aguas arriba. ¿Verificación humana obligatoria? ¿Doble extracción con comparación? ¿Validación por `evidence.verify_locator` como gate obligatorio?
*Inclinación:* `evidence.verify_locator` **obligatorio** en el camino crítico — un claim sin locator validado no entra al ledger, solo a `notes/`.

**OQ13 — RESUELTA: `advisory` por defecto, configurable.** `[gates] code_review = "advisory"` (default) | `"required"` | `"ignore"`. El review **no gatea `Claim.status`**; el oráculo mecánico sí. Motivo de fondo: el review es evidencia inferencial sobre *mantenibilidad* (trabajo futuro), no sobre la validez de *este* resultado; y una investigación no deriva en software comercial, así que el riesgo que un gate de review protege no es el riesgo real. `"required"` se activa cuando el **código mismo es un deliverable** (código de simulación publicado, paquete de replicación), porque ahí la mantenibilidad sí es un resultado de investigación. Detalle y efecto de segundo orden (`oracle_coverage`) en §7.4.

**OQ14 — RESUELTA: hermanos fuera del research, un repo por subject.** Se adopta la opción (b): `research/../code/<subject>/`. El code subject vive fuera del directorio de investigación, como repo Git independiente. Razones: (i) `gentle-ai` indexa el estado de review por `RepositoryID` derivado del git common dir, así que **un repo por subject = lineages independientes** y abandonar un subject no toca los demás; (ii) el directorio de investigación se mantiene portable y sin repos anidados; (iii) `S3` del predecesor muestra que mezclar capas de scope en un mismo árbol fue parte del problema. Coste aceptado: el `Run` guarda rutas repo-relativas al code subject, no a la investigación, así que mover la investigación de máquina requiere mover también `code/`.

**OQ15 — ¿Se adopta `papermine`/`sciwriter` como diseño de referencia o se descarta entero?**
Pendiente del análisis de sus ADRs (ADR-008 *global shared literature library*, ADR-009 *hybrid retrieval and collections*, ADR-002 RAG híbrido, ADR-004 memoria propia, ADR-006 data-to-paper, ADR-007 adversarial review). Si su Library tier ya está diseñada con más detalle que la de este documento, hay que **adoptar su vocabulario** en lugar de inventar uno paralelo. Pero su historia es la de 9 ADRs con estado `Planned`/`Partially Implemented` y 37 herramientas removidas: hay que distinguir qué parte del diseño es buena y qué parte del *proceso* fue el modo de falla.

---

## 20.1 Cierre de OQ1–OQ12

Resolución final de las decisiones que quedaban. Cada una se **cierra** o se **difiere con default y trigger** — no hay tercera opción, porque una pregunta sin default es una pregunta que va a bloquear a futuro.

| OQ | Resolución | Trigger para revisarla |
|---|---|---|
| **OQ1** Reconciliación Markdown vs eventos | **Cerrada.** El Markdown es autoridad del *contenido de entidad*; el JSONL es autoridad de las *derivaciones*. Toda entidad lleva `content_hash` en frontmatter y el índice guarda el hash indexado, así que **drift = mismatch**. `research check` reporta y **no auto-resuelve**; un conflicto real se emite como evento `conflict` y **se preservan ambos lados**. **Last-writer-wins prohibido** | Primera semana de implementación, con archivos reales. Es la decisión con más probabilidad de necesitar ajuste |
| **OQ2** Granularidad del `Claim` | **Cerrada (§24.2).** Test de relevancia argumentativa | — |
| **OQ3** Quién escribe el ledger | **Cerrada (§24.3).** Escritura automática; exposición gateada | — |
| **OQ4** Vector index / graph DB | **Diferida por diseño (P2).** Nunca la verdad, solo acelerador. Umbral en §11.5 | Al superar ~100k entidades |
| **OQ5** Colaboración multi-investigador | **Diferida con default.** Default: **un escritor por research + git**. Sin CRDT y sin merge semántico | Primer colaborador real sobre una misma investigación |
| **OQ6** ¿El chain sugiere o conduce? | **Cerrada: sugiere.** Un chain es plantilla que el agente *puede* seguir; **el ledger no registra la posición en el chain** y nada bloquea por no seguirlo (P5). Se carga como skill, no como máquina de estados | Si un chain demuestra necesitar checkpoint duro |
| **OQ7** Promesa de reproducibilidad | **Cerrada.** Campo por investigación: `reproducibility = "described" \| "statistical" \| "bit-exact"`. Determina qué exige `env_digest` y el oráculo: `described` no exige env; `statistical` exige `env_digest` + oráculo con tolerancia; `bit-exact` exige imagen por digest + lockfile + checksum | — |
| **OQ8** Resultados negativos | **Cerrada.** `Claim` con `stance = inconclusive` para el resultado nulo, más `Decision(kind = failure_pattern)` para el *por qué* y `Run` con `outcome = failed`. **No se crea entidad nueva** | — |
| **OQ9** Ejecución durable de jobs largos | **Cerrada a nivel de modelo.** El `Run` tiene estados `pending → running → done \| failed` y **el agente nunca bloquea**: `compute.execute` y `gentle_review` son asíncronos y el resultado entra al ledger cuando llega (§7.4.1, §15.5). El notificador espera al primer `compute.execute` real | Primer job real de más de unos minutos |
| **OQ10** Datos con licencia restringida | **Cerrada en su mayoría (§22.3).** Política `share: never` de una library privada, más un `Asset` de tipo `external` (hash + locator, **sin blob**), cubren el caso sin redistribuir | Primer dataset realmente restringido |
| **OQ11** Idioma de artefactos | **Cerrada.** Identificadores, esquemas, nombres de capability, rutas, commits y comentarios de código en **inglés**. Manuscritos y prosa dirigida a humanos en el `language` declarado por investigación. Ledger y skills, en inglés | — |

**Ninguna queda abierta.** Las diferidas lo están con default explícito y trigger declarado, y ninguna bloquea el arranque.

---

## 21. Recommended MVP Scope

**Qué implementar primero — sin implementarlo ahora.**

### 21.1 El criterio

El MVP debe **falsar o confirmar la tesis central**: *un ledger de provenance tipado permite investigación con y sin código, sin workflow rígido, y agrega valor real frente a un `.md` con sidecar.*

Un MVP que solo lea papers no prueba nada. Un MVP que solo corra código tampoco. **El MVP necesita un vertical bibliográfico y uno computacional.**

### 21.2 Dentro del MVP

#### A. Núcleo del ledger (P0)
1. Modelo de entidades: `Research`, `Question`, `Source`, `Asset`, `Claim`, `EvidenceLink`, `Run`, `Artifact`, `Decision`, `Task`.
2. `ledger/events.jsonl` append-only + wrapper que emite derivación en cada call de capability.
3. `content_hash` (sha256) + store content-addressed.
4. SQLite como índice derivado, con `research reindex` que lo reconstruye desde cero.
5. `research check` → detección de drift (no auto-resolución).
6. **`status` derivado de `Claim`** (la pieza que justifica todo).
7. Consultas: `lineage(claim)`, `impact(source)`, `staleness(claim)`, `failed_attempts(question)`.
8. Proyección `.provenance.md` **generada** (no escrita a mano).

#### B. Harness de agentes (P0)
9. Paquete Pi con el orquestador + contrato epistémico propio (reescritura del de Feynman, sin dependencia del tarball).
10. Cinco subagentes: `scout`, `worker`, `verifier`, `writer`, `critic` — con frontmatter estilo gentle.
11. Handoff por archivo + contrato de retorno acotado.
12. Presupuesto de contexto (evidence-budget) + exposición dinámica de tools.
13. Routing declarativo por perfil (`fast`/`balanced`/`strong`/`reasoning`/`coding`), con independencia de modelo para `verifier` cuando esté disponible.

#### C. Capabilities mínimas (P0) — seis, elegidas para cubrir el espectro
14. `lit.search` (OpenAlex + Crossref + arXiv; los tres son libres y sin fricción legal)
15. `doc.fetch` (Asset + hash)
16. `doc.parse_pdf` (Docling; fallback pdfplumber/Tesseract)
17. `evidence.extract_claims` + `evidence.verify_locator` (locator obligatorio)
18. `compute.execute` (providers `local` + `container`, con `env_digest` obligatorio y oráculo `metric_compare`)
19. `render.pandoc` + `bib.generate` (manuscrito como proyección)

#### D. Metodología mínima (P1)
20. Dos skills de método (una bibliográfica, una computacional) y **un** chain declarativo de ejemplo.
21. `capability.yaml` manifest + `capability_search` / `capability_describe`.

#### E. Presupuesto (P1)
22. Budget governor con techo duro y `on_exceed`.

### 21.3 Fuera del MVP (diseñado, no construido)

| Fuera | Por qué |
|---|---|
| `hpc.*` / Slurm | Provider adicional sobre el mismo contrato. Se agrega sin rediseño |
| `figure.digitize` + calibración | Vertical valioso, pero el MVP ya prueba la cadena `Asset→Run→Artifact` con cómputo |
| Export RO-Crate / PROV-O | Se **diseña el mapeo** desde el día 1 (no bloquear), se implementa después |
| Vector index / embeddings | Acelerador opcional (**P2**). No hace falta a escala MVP |
| Graph DB | Lo mismo |
| Colaboración multi-usuario | Sin resolver (OQ5) |
| `manuscript.check` completo | Se implementa la proyección `{{value:claim:C-004#mean}}` mínima; el chequeo total después |
| MCP como frontera de terceros | Solo si aparece un caso real |
| Chains múltiples / librería de chains | Uno alcanza para validar el mecanismo |
| Integración Zotero | Formato `.bib` alcanza |
| Observabilidad/telemetría | Deuda explícita; cero telemetría es el default correcto |

### 21.4 Validación del MVP (los criterios de salida)

El MVP está terminado cuando puede ejecutar **end-to-end**:

**Vertical 1 (bibliográfico, Caso 1):** una pregunta → búsqueda → parseo de 3 PDFs → extracción de claims con locator → síntesis → verificación adversarial → `.provenance.md` generado. Y después: `lineage(claim)` devuelve la cadena hasta la página del PDF, y `impact(source)` responde qué claims caen si una fuente se retracta.

**Vertical 2 (computacional, Caso 5):** una pregunta → código con test (RED→GREEN observado) → `Run` en contenedor con `env_digest` → re-ejecución independiente → `prov.diff` detecta coincidencia o divergencia → `Claim` con `status` derivado → `Artifact(figura)` → `.md` con el número citado desde el ledger, **no copiado**.

**Criterio de falsación:** si al construir los dos verticales aparece la necesidad de una máquina de estados, de un `phase` en `research.toml`, o de un pipeline obligatorio, **la arquitectura de §6/P5 falló** y hay que revisarla antes de escalar. Ese es el experimento que vale la pena correr primero.

### 21.5 Orden de implementación sugerido (por riesgo, no por dependencia)

1. **`status` derivado + `EvidenceLink` con locator** — es la tesis. Si esto no convence, el resto no importa.
2. **Wrapper de derivación + `research check`** — la mecánica de P2/P3. Si el dual-write es inmanejable, hay que cambiar §11.3 ahora, no después.
3. **Scheme de `Run` + `env_digest` + oráculo** — habilita el Vertical 2 y el principio P6.
4. **Harness de agentes (5 posturas) + handoff por archivo** — se apoya en gentle y Feynman.
5. **Manifest de capability + exposición lazy** — habilita el crecimiento sin inflar contexto.
6. **Las seis capabilities P0.**
7. Los dos verticales end-to-end.
8. `bib.generate` + proyección mínima de manuscrito.

---

## 22. Library Tier y adopción del predecesor

### 22.1 El hallazgo que reordena el trabajo

El proyecto predecesor `../sciwriter-ai` (121 commits, commit raíz `6145d85` del 2026-04-04, desmantelado por las slices `S0`–`S3` del 2026-09-22) **ya diseñó y en parte implementó** las piezas centrales de este documento, con más rigor del que este documento les puso:

| Pieza del predecesor | Concepto equivalente en este documento |
|---|---|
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

**Consecuencia arquitectónica: el predecesor se elimina, y de él se heredan las *ideas*, no el código.** El proyecto `sciwriter-ai` va a ser borrado; no se porta ni se mantiene. Lo que se adopta es su **vocabulario y su ontología** —`value_kind`, `value_derivations`, `derivation_inputs`, `bib_key`, `collections`, `source_file_sha256`— más las lecciones de sus commits de desmantelamiento. El harness se construye **desde cero sobre Pi** (§23), con Feynman aportando la epistemología de investigación y `gentle` el harness de código. **Nada de su implementación se reutiliza**, porque su implementación *era* el modo de falla (Clase 2, §22.4): un harness propio donde Pi ya provee uno.

### 22.2 Tier 0 · Library (compartible e independiente)

La Library es un tier **por encima** del ledger de investigación: contiene lo que es verdadero *fuera* de tu argumento (identidades bibliográficas, corpus, retrieval, bibliometría), mientras el ledger contiene lo que crees *dentro* de él (claims, evidencia, derivaciones). `EvidenceLink` es el puente: apunta hacia la library y **nunca** la modifica.

```
Tier 0 · LIBRARY              (compartible · cross-research · identificada)
  sources/        identidad canónica (doi | arxiv | pmid | s2 | isbn | url)
  artifacts/      blobs content-addressed  sha256[0:2]/sha256/name
  index.db        metadata + FTS5(BM25) + embeddings · ÍNDICE DERIVADO
  search/         SearchProtocols registrados (query · fecha · filtros · conteos)
  screening/      decisiones de inclusión/exclusión con provenance
  bibliometrics/  derivado del corpus, no de tu argumento (autores, venues, co-cita)

Tier 1 · RESEARCH LEDGER      (privado · por investigación)
  Question · Claim · EvidenceLink(→ library) · Run · Artifact · Decision
```

**Por qué la separación es la correcta:** el dedup cae solo (identidad canónica + content-addressing ⇒ el mismo PDF es un objeto aunque lo usen cinco investigaciones); la compartición cae sola (la library es un directorio que puede ser un repo compartido); y la privacidad queda donde corresponde (tus claims son tuyos; los objetos de evidencia son comunes). Es el patrón de un gestor de paquetes: **registro compartido, manifiesto privado.**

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
|---|---|
| Independencia real | `research-private/` no se filtra aun si el corpus es compartido |
| Compartición selectiva | `lab-shared/` es lo compartido, sin exponer lo privado |
| Políticas por library | Retención, licencias de datos restringidos (**OQ10**) y read-only por conjunto |
| Aislamiento de fallos | Una library corrupta no tumba las demás |
| Continuidad | `personal/` da la biblioteca del investigador a través de proyectos |

**Coste aceptado:** hay que resolver identidad y dedup *entre* libraries (una consulta puede devolver el mismo DOI desde dos). Se resuelve con la identidad canónica ya existente y una precedencia determinista.

**Esto NO revive la opción rechazada de `ADR-009`** (per-project DB como único mecanismo de scoping). Un path de resolución no es un scope único: la búsqueda sigue siendo global *por defecto* si el path declara solo `global-public`, y se vuelve privada cuando el investigador lo declara. La diferencia es que la decisión se toma **por investigación**, no por el sistema.

#### 22.3.1 OQ16 — DECIDIDA: named libraries con path de resolución

**Decisión adoptada:** *named libraries con path de resolución y precedencia declarada por investigación.* Se elige por ser el modelo **más general, más escalable y más útil**:

| Criterio | Por qué gana |
|---|---|
| **General** | Expresa igual de bien un investigador solo (una library), un laboratorio (compartida), una colaboración multi-institución (federada) y un setup de reproducción (corpus público read-only). Una library global **no puede expresar "esto no se comparte"** |
| **Escalable** | Reparte las escrituras entre archivos en vez de contender sobre uno: es la propia consecuencia negativa que `ADR-008` declaró. Una library corrupta o gigante no bloquea las demás, y una puede vivir en un mount de red con la privada local |
| **Útil** | Es el único modelo que satisface el requisito real: **"compartible *o* independiente por proyecto"** |

**El detalle que disuelve la objeción de `ADR-008`.** Su `Option F` se rechazó porque un fallback produciría *"two candidate sources of truth"*. Correcto — pero eso ocurre solo si la referencia **no lleva la librería en su identidad**. Nuestra identidad de referencia sí la lleva:

```
Reference = ( library_id , canonical_id , content_hash )
            library://lab-shared/doi:10.1234/xyz#sha256:9f2c…
```

Con eso, el mismo DOI presente en dos libraries **no es una ambigüedad: son dos objetos con identidad distinta**, y el dedup pasa a ser una *vista*, no un hecho. El `EvidenceLink` cita el objeto exacto que leyó, con su library, y la trazabilidad queda inequívoca. Una consulta que atraviesa libraries deduplica *para mostrar*, nunca *para almacenar*.

**Precedencia:** primera library del path que resuelve `canonical_id` gana para *metadata*; la evidencia se registra siempre contra la library concreta donde se leyó el objeto. Sin excepciones.

### 22.4 Lo que NO se hereda, y por qué

| Se deja | Razón | Evidencia |
|---|---|---|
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

**OQ15 — RESUELTA.** El predecesor aporta **ideas fundacionales y vocabulario**, no código. El proyecto se elimina y su implementación no se porta. Se heredan `value_kind` + `value_derivations` + `derivation_inputs` + admission gate, library, RRF, collections y la taxonomía de memoria; se construye desde cero sobre Pi. Ver §22.1.

**OQ16 — RESUELTA (§22.3.1).** *Named libraries con path de resolución* y precedencia declarada por investigación. Se resuelve la objeción de "dos fuentes de verdad" haciendo que la **library forme parte de la identidad de la referencia**: `library://lab-shared/doi:10.1234/xyz#sha256:9f2c…`. El dedup entre libraries es entonces una *vista*, no un hecho almacenado.

**OQ17 — RESUELTA: taxonomía sí, tablas no.** Se retiene la taxonomía de 7 tipos del predecesor (`fact`, `preference`, `constraint`, `procedure`, `event`, `failure_pattern`, `tool_affordance`) como **`kind` de las entidades del ledger** — `Decision`, y una entidad liviana `MemoryEntry` para lo que no llega a claim. Se descartan las 10 tablas de memoria propias, que eran la Clase 2 del modo de falla. `failure_pattern` es el tipo más valioso y alimenta §14.3.

**Estado de OQ1–OQ12: ver §20.1** — todas cerradas o diferidas con default explícito y trigger declarado. Ninguna bloquea el arranque.

---

## 23. Arquitectura de extensión — paquetes independientes

### 23.1 El requisito, y por qué es el más exigente

> *`gentle-ai` debería poder actualizarse todo el tiempo dentro de este proyecto sin que yo tenga que tocar su código, porque es un proyecto independiente.*

Generalizado, y elevado a **P11**: **ningún componente de este sistema se forkea, se vendorea ni se parchea.** Todo se consume como paquete npm, ref de git, binario externo o frontera MCP — y cada uno evoluciona a su propio ritmo.

Esto no es una preferencia de empaquetado: es **la decisión arquitectónica de mayor alcance del documento después del ledger**, porque determina si el sistema puede sobrevivir a los próximos dos años de cambios en Pi y en `gentle`. La alternativa —forkear lo que no nos gusta— garantiza que dentro de seis meses tengamos un fork abandonado de cada dependencia, que es la Clase 2 del modo de falla del predecesor con otra cara.

**El precio, y hay que pagarlo explícito:** independencia sin contratos es ruptura mutua. La independencia se compra con **contratos negociados, versionados y verificados** (§23.4).

### 23.2 Topología de paquetes

```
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
|---|---|---|
| **R1** | **Acíclico y hacia adentro.** Todo apunta a `srh-core`; nada apunta hacia arriba | Hace que cada paquete sea reemplazable por separado |
| **R2** | **`srh-core` no tiene lógica volátil.** Solo tipos, schemas y contratos | Es el único paquete del que todos dependen: si cambia seguido, todos cambian seguido |
| **R3** | **Ninguna capability depende de otra capability.** `evidence.*` no importa `caps-lit` | Si dependieran, "independiente" sería una palabra, no una propiedad. Se comunican por los tipos de `srh-core` |
| **R4** | **`srh-harness` es el único que conoce el conjunto completo.** Compone, no implementa | Concentra el wiring en un lugar y deja los demás limpios |
| **R5** | **Todo acoplamiento a un tercero pasa por un adapter propio, en nuestro paquete** | Cuando `gentle-ai` cambie, el único módulo que puede necesitar cambios es el adapter — y sus tests lo dicen al instante |
| **R6** | **Versionado semántico + pin de rango.** Nunca `*`, nunca un SHA flotante | Una actualización debe ser una decisión, no un accidente |

### 23.4 Contratos: lo que se paga por la independencia

Actualizabilidad independiente **sin contratos** significa ruptura mutua. Cuatro contratos, en orden de importancia:

| Contrato | Quién lo posee | Evolución | Precedente que ya existe |
|---|---|---|---|
| **Ledger / event schema** | `srh-core` | **Aditivo solamente** (campos nuevos opcionales). Un cambio de mayor exige migración explícita | `ArtifactSubjectSchemaV1` → `V2` en `gentle-ai/internal/reviewtransaction/artifact_subject.go` |
| **Capability contract** | `srh-core` (el manifiesto de §10.2) | Versionado por capability; `consumes`/`produces` tipados | `ReviewCapabilitiesV2` negociado antes de invocar |
| **Third-party provider contract** | El tercero | **Pinneado y verificado con fixture** | `gentle-pi/contracts/review-provider-contract-mirror/provider-contract.lock.json` |
| **Pi package manifest** | Pi | Estándar del runtime | `pi` key en `package.json` (`docs/packages.md`) |

**Regla de oro:** un paquete declara qué versión de contrato **emite** y qué versiones **acepta**. El ledger y el registry **rechazan** un mayor desconocido en vez de intentar interpretarlo. Un fallo declarado es infinitamente más barato que un fallo silencioso — es la misma lección que el propio predecesor aprendió al rechazar Engram por *"silent failure mode"*.

### 23.5 El patrón adapter

Un módulo por dependencia de terceros, **en nuestro paquete**, con su propio test y su fixture de contrato:

```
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
absent_behavior:   "code RRun no alcanza `verified`; se marca review_unavailable"
incompatible:      "idem + sugerencia de rango soportado; nunca se degrada a 'sin review' en silencio"
```

### 23.6 Cómo se ve en la práctica: actualizar `gentle-ai` sin tocar su código

```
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
|---|---|---|
| **Dependencia directa** (npm/git/binary) | El componente es estable y su contrato es claro | Bajo. Es el default |
| **Adapter propio** | Hay una diferencia de vocabulario o de modelo de datos | Medio. Es el default para terceros |
| **Frontera MCP** | El componente es ajeno, no confiable, o no exporta tipos | Alto pero aislado. Se usa cuando no hay alternativa |
| ~~Fork / vendor / patch~~ | **Nunca** | Garantiza deuda permanente |

**Corolario:** extender comportamiento de un tercero se hace **componiendo** (una capability nueva, un lens propio, un skill propio), nunca editando. Es exactamente lo que §7.4.2 concluyó para los lenses de `gentle`: no se extienden, se complementan.

---

## 24. Granularidad, autoría y confianza del ledger (OQ2, OQ3, OQ12)

### 24.1 Por qué estas tres van juntas

| Pregunta | Tensión |
|---|---|
| **OQ2** — ¿un `Claim` por oración, por párrafo, por hallazgo? | Oración ⇒ explosión combinatoria e insostenible. Hallazgo ⇒ se pierde el locator fino |
| **OQ3** — ¿quién escribe el ledger: agente o humano? | Auto ⇒ contaminación. Firma obligatoria ⇒ abandono por fricción |
| **OQ12** — ¿cuánta confianza en `evidence.extract_claims`? | Es el punto más frágil: extrae mal y contamina **aguas arriba** |

Las tres son **la misma pregunta vista desde tres ángulos**: *¿cuál es el costo mínimo de entrada al ledger, y qué lo vuelve confiable?* Si se decide una sola, las otras dos se deciden mal por arrastre. Se cierran juntas.

### 24.2 OQ2 — Granularidad por **relevancia argumentativa**, no por estructura

Test de admisión, y es el único:

> Un `Claim` es una aserción **falsable** que, **si fuera falsa, rompería una parte específica de tu argumento**.

- Si al negarla **no se rompe nada** ⇒ no es un claim. Es una `MemoryEntry` de tipo `fact`.
- Si al negarla **se rompe un párrafo entero** ⇒ está **compuesta**. Se divide.

| Modelo | Claims en una review de 40 páginas | Locator | Mantenimiento |
|---|---|---|---|
| Por oración | ~2.000 | Fino | Insostenible |
| Por párrafo | ~250 | Medio | Alto, y agrupa cosas independientes |
| Por hallazgo | ~30 | Grueso | Bajo, pero pierde trazabilidad fina |
| **Por relevancia argumentativa** | **30–80** | **Fino donde importa** | **Sostenible** |

**Consecuencia no obvia:** como el claim es atómico y falsable, **el locator sale fino gratis**. Si necesitás citar dos locators en páginas distintas para sostener una aserción, entonces son **dos claims**, y la granularidad se resuelve sola por el test de falsabilidad. No hay que elegir un nivel de granularidad global: el test lo decide caso por caso.

### 24.3 OQ3 — Los agentes escriben libre; los humanos gatean la **exposición**

El reparto correcto no es "quién escribe", sino **dónde está el costo del error**:

| | Coste de un exceso | Coste de un defecto | Quién decide |
|---|---|---|---|
| **Dentro del ledger** | Bajo (se retracta con un evento) | **Alto** (conocimiento perdido, quizá para siempre) | **Agente, automático** |
| **Dentro de un `Artifact` publicado** | **Alto** (es un error de publicación) | Bajo | **Humano**, si `[gates]` lo declara |

Por eso: **escritura al ledger automática; exposición en artefacto publicado gateada.** El estado `proposed` existe exactamente para eso — un claim `proposed` es visiblemente no confiable, y ninguno entra a un `Artifact` sin pasar `[gates] claim_promotion`.

Esto resuelve OQ3 sin fricción: el agente nunca espera permiso para *pensar*, y el humano nunca revisa contabilidad interna — solo lo que va a publicarse.

### 24.4 OQ12 — El gate mecánico obligatorio: `evidence.verify_locator`

**Un claim entra al ledger solo si `evidence.verify_locator` pasa.** Ésta sola regla responde las tres preguntas:

1. Es **mecánico** (¿la dirección existe? ¿la sección 4 existe? ¿la figura 17 existe? ¿la página 12 existe?): coste cercano a cero ⇒ **se corre en cada claim** ⇒ eso es lo que hace **viable** la granularidad fina de §24.2.
2. **No juzga la semántica** ("¿este pasaje respalda esta afirmación?"): eso queda para el `verifier` adversarial y para el humano. Juzga solo que **la evidencia citada existe donde se la cita**.
3. **Falla ruidosamente**: un claim cuyo locator no resuelve queda en `claims/draft/`, no en el ledger. La contaminación aguas arriba se corta en la puerta.

#### Corrección medida (M0 · ADR-0003)

El gate **no** puede ser una coincidencia textual verbatim, y esto está medido, no supuesto.
Sobre el paper del spike (a dos columnas): `pdftotext` **no recupera orden de lectura en
ninguno de sus cuatro modos** (`-layout`, default, `-raw`, `-bbox-layout`), y el fragmento
contiguo más largo de una oración de 22 palabras fue de **4 palabras**. Un gate verbatim
rechazó **3 de 4 claims verdaderos** — 75% de falsos rechazos sobre un paper normal.

Y el rechazo falso es el error caro (§24.3): un claim de más se retracta con un evento, uno
de menos **excluye conocimiento válido en silencio**, que es precisamente el modo de falla
que este diseño existe para prevenir.

Por eso los dos conceptos se separan:

| Concepto | Qué es | Cómo se verifica |
|---|---|---|
| **Locator** | Una **dirección estructural** `{page, section, figure, table, span}` | El gate verifica que **resuelva**. Barato, robusto, determinista |
| **Evidence payload** | El span citado que un humano lee | Señal **secundaria y tolerante** (solapamiento de tokens normalizado con cota inferior). **Nunca** criterio de entrada |

Consecuencia para el diseño: `doc.parse_pdf` debe resolver direcciones estructurales y
necesita **geometría de bloques** para ordenar lectura (§10.3) — es una capability
sustancial, no un wrapper fino sobre un volcado de texto.

```text
extract_claims   →   claims/draft/          barato, ruidoso, no vinculante
                        |
                        v   evidence.verify_locator      MECÁNICO · obligatorio · barato
                     claims/                  EL LEDGER
                        |
                        v   verifier adversarial          INFERENCIAL · opcional · caro
                     status = verified | supported | contested
```

**Tres capas de confianza, cada una más cara que la anterior.** Ése es el mecanismo que permite ser granular sin explotar en coste: la capa que se corre siempre es la barata, y la cara se reserva para lo que importa.

Nótese que esto es **el mismo admission gate del predecesor** (*"admission refuses any value whose kind is not `measured`"*), aplicado a evidencia en vez de a valores numéricos. La idea ya estaba validada por la práctica; acá se generaliza.

### 24.5 Las tres juntas

```
Relevancia argumentativa   ⇒   cuántos claims (30–80 por argumento, no 400)
Escritura automática       ⇒   el agente no pide permiso para agregar conocimiento
expose gate                ⇒   el humano decide qué se publica
verify_locator mecánico    ⇒   el piso de confianza es barato y no negociable
verificador inferencial    ⇒   el techo de confianza es caro y selectivo
```

### 24.6 Estado del resto de OQ1–OQ12

| OQ | Tema | Estado |
|---|---|---|
| **OQ1** | Reconciliación Markdown vs eventos | **Contenida pero temprana.** Se decide con uso real de `research check`; conviene revisitarla en la primera semana de implementación, no antes |
| **OQ4** | Vector index / graph DB | **Diferida por diseño (P2).** Aceleradores opcionales; nunca la verdad |
| **OQ5** | Colaboración multi-investigador | Diferible. El diseño filesystem-first lo hace posible |
| **OQ6** | ¿El chain sugiere o conduce? | Diferible. Se resuelve con el primer chain real |
| **OQ7** | Nivel de promesa de reproducibilidad | **Debería declararse por investigación** al inicio de cada una. Barato de agregar como campo de `research.toml` |
| **OQ8** | Resultados negativos | Diferible. Inclinación: `Claim` con `stance=inconclusive` |
| **OQ9** | Ejecución durable de jobs largos | **Tocando el core.** Es el estado `queued/running/done` del `Run` y toca el replanteo asíncrono de `gentle_review` — conviene resolverlo junto con el primer `compute.execute` real |
| **OQ10** | Datos con licencia restringida | **Resuelto en parte por §22.3**: la política de `share` por library es el lugar natural |
| **OQ11** | Idioma de artefactos generados | Decisión de producto, no técnica |

**Conclusión y estado final: ver §20.1**, donde OQ1–OQ12 quedan cerradas o diferidas con default explícito y trigger declarado.

---

## Apéndice A — Trazabilidad de la evidencia usada en este documento

| Afirmación | Evidencia |
|---|---|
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
| Feynman NO tiene corpus persistente: `~/.feynman/memory/` vacío, sin cache, anotaciones remotas en alpha-hub | inspección del árbol instalado; `extensions/research-tools/alpha.ts:143-158` |
| Feynman NO tiene co-citación, acoplamiento bibliográfico, co-autoría ni análisis bibliométrico | `grep -riE "cocitation|bibliographic coupling|coauthor|vosviewer|bibliometr"` → 0 coincidencias |
| Feynman filtra explícitamente tablas y figuras al parsear JATS | `extensions/research-tools/science-database-pubmed-parsers.ts` (~línea 255) |
| Feynman no descarga ni indexa PDFs: devuelve `openAccessPdf` como metadata | `extensions/research-tools/science-databases.ts:22, 359` |

---

## Apéndice B — Glosario mínimo

| Término | Significado en este documento |
|---|---|
| **Ledger** | El sustrato epistémico: entidades (Markdown) + derivaciones (JSONL) + índice derivado (SQLite) |
| **Derivation / Activity** | Registro inmutable de que una entidad fue producida a partir de otras, por un agente, con un instrumento |
| **EvidenceLink** | Relación tipada Claim↔(Source\|Asset) con locator obligatorio |
| **Capability** | Unidad de extensión con manifest. Puede ser primitive (determinista), method (skill) o chain (composición) |
| **Chain** | Composición declarativa y **opcional** de capabilities con contrato de artefactos entre pasos |
| **Posture** | El rol de verificación de un subagente (scout/worker/verifier/writer/critic) |
| **Oracle** | Verificación determinista: comparar contra un valor esperado, un checksum, un esquema, o una re-ejecución |
| **env_digest** | Hash del entorno de ejecución (imagen por digest + lockfile). Sin él, un Run es `unreproducible` |
| **Gate** | Postcondición declarada por la investigación que exige firma humana para promover un claim a un Artifact publicado |
| **Promotion** | El acto explícito de pasar algo de sesión (efímero) a ledger (durable) |
| **Staleness** | Propiedad derivada: un Claim es `stale` si alguno de sus inputs cambió |
| **Research** | La investigación completa, unidad persistente de meses |
| **Session** | La conversación Pi, unidad de interacción, efímera |
