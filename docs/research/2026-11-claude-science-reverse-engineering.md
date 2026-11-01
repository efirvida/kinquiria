# Claude Science: ingeniería inversa del binario instalado

**Insumo:** ingeniería inversa estática sobre una instalación real de `claude-science` en esta máquina
(`~/bin/claude-science`, `~/.claude-science/`, 6.4 GiB de runtime y datos). **No** es documentación del
producto, ni una medición de calidad, ni una evaluación comparativa de resultados.

**Fecha de evidencia:** 2026-11-01. **Versiones observadas:** bundle JS `0.1.63` (`build 98087847`,
`2026-10-14T22:41:14Z`), runtime `0.1.60-release`, 128 migraciones Drizzle (`0000`–`0139`).

**Qué reemplaza.** La §5.8 de [`ARCHITECTURE.md`](../../ARCHITECTURE.md) comparó Claude Science con fuentes
públicas y se declaró explícitamente "insumo público, no prueba empírica". Este documento aporta lo que
faltaba: mecanismos leídos en el artefacto, con evidencia `ruta:línea`, y propuestas concretas por paquete.
No cambia ninguna decisión de arquitectura: las propuestas del §7 son candidatas, no compromisos.

**Disciplina de lectura.** Cada afirmación es **[observado]** (leído en el artefacto, con evidencia) o
**[inferido]** (deducido de lo observado). Donde el artefacto no responde, va en §8 como pregunta abierta.
No se ejecuta el producto: todo es análisis estático y lectura de archivos.

---

## 1. Método (REA) y sus límites

| Paso | Herramienta | Resultado |
| --- | --- | --- |
| Identidad del artefacto | `mcp__rea__open_binary` | ELF x86_64, 150 MB, `sha256:8d3e659c…5bf716` **[observado]** |
| Inventario de contenedor | `mcp__rea__inspect_artifact` | `node_count: 1`: REA no ve el `.bun` como archivo compuesto **[observado]** |
| Layout | `readelf -S` | sección `.bun` en `0x568a000`, 59 917 512 bytes **[observado]** |
| Extracción | parseo del grafo de módulos Bun | 6 módulos: entrada, 4 workers, `assets.tar.gz` **[observado]** **[inferido: fronteras de módulo]** |
| Grafo de aplicación | `mcp__rea__analyze_javascript_application` | `parse_failures: 5`, `modules: 0` **[observado]** |
| Análisis dirigido | `grep -a -o` con ventana fija sobre el bundle y los assets | todo el resto |

**Dos límites que este documento hereda, y que importan:**

1. **El parser falló en el 100% de los archivos.** El bundle es una sola línea de 13.2 MB con pragma
   `// @bun` (Bun, no un bundler webpack/rollup estándar), y el analizador semántico de REA no lo acepta;
   `analyze_javascript_application` devolvió 5/5 archivos sin sintaxis y el grafo quedó vacío. Los hallazgos
   de código salen de lectura dirigida con ventanas, no de un grafo de datos.
   Un `recover_javascript_sources` (Wakaru) no está disponible en esta máquina, así que la reconstrucción
   fina de módulos queda pendiente.
2. **No hay frontend en el binario.** Es el *daemon* (CLI + servidor). La UI, los visores de artefactos
   (tablas, Mol\*) y el picker de skills no están acá: `molstar` no aparece en el bundle **[observado:
   0 coincidencias]**. Todo lo visual es **[inferido]** y por eso no se propone nada visual desde este
   documento.

Reproducción exacta en el §9.

---

## 2. Qué es, arquitectónicamente

Un único ejecutable Bun que contiene *toda* la aplicación compilada (un módulo de entrada de 13.2 MB más
cuatro workers: `sqliteWorker`, `orgsImportWorker`, `gitScanWorker`, `stallWatchdog`), un runtime de
assets versionado por carpeta (`runtime/0.1.60-release/`) y **estado por organización** en
`orgs/<org_id>/`, con una sola base SQLite Drizzle por org (`operon-cli.db`) y binarios científicos
provistos por micromamba.

```
~/bin/claude-science                  # Bun executable, 6 módulos embebidos + assets.tar.gz
~/.claude-science/
  runtime/0.1.60-release/             # assets versionados y pinneados por hash
    seccomp/x86_64/apply-seccomp      # + unix-block.bpf, writetrace.so, undumpable.so, SHA256SUMS
    kernels/kernel_worker.py          # kernel Python persistente (protocolo JSON-lines)
    compute/operon_compute_provider/  # helper BYOC remoto (Python, stdlib)
    compute/{run,wrapper}.sh.tmpl     # job wrapper con deadlines y cosecha
    drizzle/sqlite/*.sql              # 128 migraciones = el esquema completo
    micromamba                        # 17 MB, pinneado por sha256 + tamaño
  conda/{bin,envs,_,r-shared-libs}    # envs: python, r, claude-science-mcp
  orgs/<org>/                         # operon-cli.db, artifacts/, tool-results/, skills/,
                                      # workspaces/, staging/, compaction-history/
```

**Lección estructural:** el producto separa "binario + assets versionados por hash" de "estado por
organización". Actualizar la aplicación no toca el estado; migrar el estado es un journal de migraciones,
no un script improvisado **[observado]**.

---

## 3. Entornos de ejecución

### 3.1 Cuatro capas de aislamiento, con una postura explícita

| Capa | Mecanismo | Evidencia |
| --- | --- | --- |
| Namespace y montajes | `bubblewrap` en Linux, `sandbox-exec` (seatbelt) en macOS, `winsbx` en Windows | **[observado]** códigos de razón `linux_bwrap`, `win32_native_winsbx`, `win32_no_mode` |
| syscalls | `apply-seccomp` instala BPF **después** de `no_new_privs` | **[observado]** `strings apply-seccomp` |
| Coherencia de montajes | `apply-seccomp --mount-manifest-fd`: si los montajes reales no coinciden con el plan, **se niega a ejecutar** | **[observado]** *"refusing to run the command: this sandbox's mounts do not match its plan"*, razón `linux_mount_check_refused` |
| Red | proxy de filtrado con allowlist, *fail-closed* | **[observado]** **[inferido: topología del proxy]** |

Tres detalles que valen más que la lista:

1. **Fallo de seccomp no se degrada.** `sandbox.hard_fail=false` no aplica a un fallo de seccomp: se trata
   como posible manipulación **[observado]**. Es la postura correcta y es la que hay que copiar, no la
   inversa.
2. **Los assets del sandbox están pinneados por hash en el código**, no resueltos por nombre:
   `{"apply-seccomp":"246aeba8…f77cce","unix-block.bpf":"2fd35f76…", …}` junto a `SHA256SUMS`
   **[observado]**. Si el asset falta, los comandos sandboxeados **abortan**, no corren sin filtro.
3. **El tracer no es una barrera y el producto lo sabe.** `writetrace.so` (vía `LD_PRELOAD`) registra
   raíces de lectura; es telemetría, no enforcement **[observado por nombre y variables
   `OPERON_TRACE_READ_ROOTS`]** **[inferido: no bloquea]**. Igual con el scrubber de tokens del helper
   remoto: *"Courtesy filter… Not a control on deliberate exfil"* **[observado, en el propio código]**.

Para un ledger que afirma procedencia, esa honestidad es una lección: **declarar qué capa es control y
cuál es observación**, en lugar de presentar un solo "sandbox" homogéneo.

### 3.2 Entornos científicos: micromamba + kernel persistente

- `micromamba` está pinneado por `bin/.micromamba.src.sha256` (hash + tamaño + epoch) **[observado]**.
- Envs presentes: `python` (pandas 2.3.3 / py311), `r`, `claude-science-mcp` (py3.13, mcp 1.27.1)
  **[observado: `conda-meta`, `dist-info`]**.
- **El pin de env está vacío:** `envs/.operon-sandbox-pin` es un archivo de 0 bytes **[observado]**. Es
  decir: el sistema soporta un pin de entorno y, en esta instalación, **no hay pin aplicado y nada falla**.
- El kernel (`kernels/kernel_worker.py`, 2 625 líneas) mantiene **un namespace persistente** entre celdas,
  habla JSON-lines por stdio y responde con `stdout`, `stderr`, `error`, `trace` y
  `usage {wall_s, cpu_s, peak_rss_kb}` **[observado]**.
- Caps reales: 1 MiB por celda con **contador de bytes descartados efectivamente medido**, y 10 MB de
  streaming **[observado]**. Los errores traen `error_lineno`/`error_call`: el traceback se usa como dato,
  no como texto **[observado]**.
- Las celdas llevan `origin ∈ {agent, user}`; en las de usuario, una figura matplotlib nueva se autoguarda
  al workspace **[observado]**.
- Interrupción *in-band*: un frame `{"type":"interrupt"}` dispara SIGINT en el hilo principal
  **[observado]** — no hace falta matar el proceso, que es lo que se pierde cuando el kernel es un
  subprocess por celda.

### 3.3 Dos planos: control vs análisis

El hallazgo más transferible del producto. El modelo tiene dos superficies de ejecución:

| Plano | Herramienta | Reglas |
| --- | --- | --- |
| **Control** | `repl` | `host` preinyectado, **solo stdlib**, sin paquetes de terceros, kernel efímero disponible (`fresh`) para no hacer cola detrás de una celda bloqueante **[observado]** |
| **Análisis** | `python`, `r`, `bash`, `powershell` | **`environment` es obligatorio** (un env conda por llamada), cwd validado, salida acotada **[observado]** |

Y el puente entre los dos está explicitado en el prompt de la herramienta: *"do data prep in the `python`
tool and pass via `./handoff/*.json`"* **[observado]**. El plano de control no contamina su namespace con
datos grandes; el plano de análisis no gana capacidades de control.

**Por qué importa para nosotros:** es la misma separación que ya defendemos entre orquestador y subagente
(ADR-0012), pero aplicada a *ejecución* y con un contrato de handoff explícito por archivo. Nuestro
`packages/harness` hace handoff por archivo entre agentes; no tiene equivalente entre *planos de
ejecución*.

### 3.4 Cómputo remoto: contrato, propiedad y trabajo largo

- Interfaz de provider `ByocProvider`: `create_sandbox`, `exec`, `list_owned`, `read_owner`, `terminate`,
  más `list_dir`/`list_volumes`/`read_file`/`token_info` opcionales; **conjunto cerrado de errores**
  (`BASE_ERROR_KINDS`, todo lo demás → `transient`) **[observado]**.
- **Propiedad verificada por lectura:** `create` escribe un tag con el install-id y lo **lee de vuelta**;
  si no coincide, termina el sandbox y falla con `ownership_mismatch` **[observado]**. Para un ledger esto
  es exactamente la diferencia entre "declaré que es mío" y "lo comprobé".
- Endurecimiento del helper remoto antes de importar cualquier provider: `RLIMIT_CORE=0`,
  `prctl(PR_SET_DUMPABLE,0)`, variables secretas *pop* del entorno, credenciales por **stdin**
  **[observado]**.
- **Jobs largos con tres fases y evidencia en disco** (`wrapper.sh.tmpl`):
  1. watchdog de deadline: TERM en `deadline − margin` (default 600 s), ventana de gracia (default 60 s),
     luego KILL;
  2. centinelas `.deadline_fired`, `.deadline_termed`, `.job_timeout_fired` y un `.phase` con
     `done:rc:wall` o `harvest_failed:rc:wall`;
  3. cosecha `out.tar.gz` escrita con `.tmp` + `mv` (atómica), cap de 10 GiB comprimido y rechazo explícito
     al excederse **[observado]**.
- Defaults: submit 4 h, wrapper 72 h, Modal con `teardownGraceSec: 300` y techo de 24 h
  **[observado]**.
- `probe_many`: un solo spawn del helper sirve N sandboxes por tick de polling **[observado]**.

---

## 4. Datos, artefactos y extracción

### 4.1 Dónde vive qué

| Dato | Ubicación | Evidencia |
| --- | --- | --- |
| Metadatos, sesiones, artefactos, checks | `orgs/<org>/operon-cli.db` (SQLite + Drizzle) | **[observado]** |
| Bytes de artefactos | `artifacts/<projectId>/<artifactId>/v<8hex>_<file>` | **[observado]** |
| Salidas grandes de tools | `tool-results/<rootFrameId>/tool-results/toolu_<id>.txt`, fallback `/tmp/claude-science-tool-results/<rootFrameId>` | **[observado]** |
| Snapshots de contenido | tabla `content_snapshots(hash PK, content, size_bytes)` | **[observado: 0004]** |

### 4.2 Pipeline de artefacto (lo más maduro del producto)

`artifacts` + `artifact_versions` + `content_snapshots` **[observado: 0000/0004/0035/0116/0130]**:

- **Identidad y bytes separados:** el artefacto es una fila; cada versión guarda `checksum` (sha256,
  columna de 64), `storage_path`, `size_bytes`, `version_number`, `parent_version_id` y
  `artifacts.latest_version_id`.
- **Dedup por contenido:** `content_snapshots` está direccionado por hash; las versiones apuntan por hash.
- **Procedencia por columnas, no por prosa:** `producing_cell_id`, `lineage_snapshot_hash`,
  `env_snapshot_hash`, `cell_sources`, `artifact_dependencies` (versión→versión),
  `is_checkpoint`/`is_intermediate`, `priority`, `retention` y un GC que barre `content_snapshots` y
  artefactos huérfanos **[observado]**.
- **Referencia estable en el texto:** el agente escribe `{{artifact:VERSION_ID}}` y el frontend lo resuelve;
  el prompt insiste en que *nunca* se use un nombre de archivo suelto **[observado]**.

**Regla que el producto repite y que nosotros deberíamos adoptar textualmente:** *"nothing persists until
`save_artifacts`"* y *"prior work is found in the artifact store, not by searching the filesystem"*
**[observado]**. Es la misma frontera sesión→ledger que D2, pero aplicada a archivos: el workspace es
efímero, la tienda de artefactos es la autoridad.

### 4.3 Captura de resultados de tools

Umbral → spill a archivo + `<persisted-output>` con ~2 KB de preview + instrucción explícita de llamar
`read_file` antes de usar cualquier valor **[observado]**. Nunca entra el payload completo al contexto.

La debilidad correspondiente está en el propio bundle: si el modelo ignora el aviso, parsea un resultado
parcial. El diseño traslada la garantía al prompt; **no hay verificación de que se leyó completo**.

### 4.4 Skills, MCP y memoria

- **Skill en disco:** `skills/<name>/SKILL.md` con frontmatter `name`/`description`/`license`, donde la
  `description` está escrita como **regla de disparo** ("Use only when…") **[observado]**. El cuerpo es
  procedimiento.
- **Skill en la base:** `custom_skills(name, description, content)` con unicidad `(user, name)`
  **[observado]**. Existe en **dos lugares** a la vez: riesgo de deriva **[inferido]**.
- **Descubrimiento híbrido con RRF y rerank:** claves de configuración `skills.search_rrf_threshold`,
  `skill_search_max`, `skill_search_rerank`, `skill_search_min_words`,
  `skill_discovery_inject_max` **[observado]**. Cuando el usuario nombra el skill, llega como
  `<skill_discovery source="referenced">` y se carga directo, sin búsqueda **[observado]**.
- **Licencias con consentimiento versionado:** `skill_license_assents(decision, notice_version,
  notice_text, resource_key)` **[observado: 0062]** — una licencia nueva vuelve a pedir consentimiento.
  Es el mismo patrón que necesitamos para procesadores y conectores de terceros.
- **Catálogo MCP:** `mcp/directory-cache.json` con `{fetchedAt, accountId, connectors[{id,name,source,
  hidden,authState,transport,backendUrl}]}` **[observado]**.
- **Memoria:** filas con `body`, `origin`, `evidence` (default `'stated'`), `superseded_by`, scope por
  sujeto (project/artifact/version/frame), categorías por usuario con `auto_recall` y `guidance`
  **[observado: 0026/0037/0052]**.

### 4.5 Verificación registrada como tabla, no como prosa

`session_claims` (claim, entidades, fuente, paso) y `verification_checks`
(`verdict ∈ {pass,warn,fail,inconclusive}`, `severity`, `evidence`, `rebuttal`, `reviewer_idx`,
`reviewer_model`, `reviewer_frame_id`, `status ∈ {open,claimed,resolved,unaddressed}`, `reflag_count`)
**[observado: 0029/0107/0115]**.

Es simultáneamente la mejor idea del producto para nosotros y su mayor distancia respecto de ADR-0001: el
veredicto **está tipado y tiene ciclo de vida**, pero no está atado a una versión del objeto verificado ni
a una dimensión de check declarada. Nuestros checks son *scoped y versionados* justamente para que un
`pass` viejo no sobreviva al cambio de evidencia; acá `status` es un estado de flujo, no un binding.

## 4.6 Pipeline de literatura: hay método, no hay base

No es un notebook con IA: hay un pipeline de literatura, pero implementado como **método escrito + conectores + helpers en Python**, no como registro bibliográfico. Evidencia **[observado]**:

- **Skills de literatura** en `orgs/<org>/skills/`: `literature-review` (`SKILL.md` 11.3 KB + `kernel.py` 20.5 KB), `deep-research` (13.1 KB, con `references/researcher.md` y `references/report-writer.md`), `paper-narrative`, `pdf-explore` (272 líneas), `indication-dossier`, `docs`.
- **La verificación es código, no prosa:** `kernel.py` define `verify_dois`, `crossref_lookup`, `search_openalex`, `expand_citations(doi)` (caminata hacia atrás y hacia adelante sobre OpenAlex) y `style_pass` (lint de estilo que se corre una sola vez, no se itera).
- **Cascada de full text:** `fetch_article_fulltext` por DOI intenta primero acceso abierto (Unpaywall, Semantic Scholar, PMC), después APIs de editorial y por último proxy institucional **[observado, descripción de la tool]**.
- **Conectores hosteados** en el catálogo MCP: PubMed, Semantic Scholar, bioRxiv/medRxiv, ClinicalTrials.gov, ChEMBL, con manifiesto de terceros por conector. `openalex` y `literature` son además **tipos de credencial de primera clase**; OpenAlex exige API key (sin `mailto=`) desde 2026-02-13.
- **Método explícito:** retrieval primero; el barrido "de verdad" lleva 15 o más DOIs primarios; caminata de citas en las dos direcciones después del primer barrido; chequeo de retracción por el campo `update-to` de Crossref; nada de referencias numeradas, sí `[Author Year](https://doi.org/…)`; y una regla de copy notable: *no narrar la verificación* ("no escribas 'DOIs verified'"), porque la verificación ocurre en el tool trace.
- **Manifiesto de terceros por skill:** licencia (`Apache-2.0`), servicios usados (Crossref, OpenAlex) con URLs de términos y privacidad y fecha de verificación ("verified 2026-06-30").

**Lo que no tiene, y es exactamente nuestro terreno:** en las 128 migraciones no hay tabla de obras, fuentes ni citas (`notes`, `artifacts`, `memories`, `custom_skills`, `verification_checks` sí; `bibliograph*` y `zotero` no aparecen). La cita vive en el markdown del artefacto y en memoria: sin locator, sin versión, sin chequeo escopeado, sin dedup entre librerías, sin screening sistemático y sin watch de retracciones programado. Es una **liturgia de literatura** bien escrita; nosotros tenemos el **ledger**. La regla de copy "no narres la verificación" vale igual para nosotros: el estado del check se muestra, no se declara.

---

## 5. Agentes y control de proceso

Definiciones en `runtime/<ver>/agents/<rol>/metadata.yaml` **[observado]**:

| Rol | Para qué | Límites observados |
| --- | --- | --- |
| `operon` | agente raíz, "scientific computing" | `enable_subtask_delegation: false` |
| `reviewer` | audita un transcript ajeno, **nunca raíz** | sin `python`/`bash`/`r`/`save_artifacts`/`edit_file`, sin web, sin thinking, `skills_locked` |
| `bookmarker` | anota citas **verbatim** (0–2 por turno) | mismas cerraduras, sin `read_file` ni repl |
| `onboarding` | primera ejecución | sin ninguna tool de ejecución |

Ideas concretas, todas **observadas**:

- **Exclusión de tools por rol, declarada en datos** (`excluded_tools`), no por instrucción en el prompt.
  Un revisor sin manos no puede "arreglar" lo que revisa.
- **El revisor cita output de tools y no puede citar su propia memoria**; su rúbrica le permite negarse a
  condenar un valor que no puede trazar. Su límite es de ventana, no de criterio.
- **Plan como artefacto versionado:** `generate_plan` crea un artefacto y **supersede** el anterior; para
  revisarlo se re-guarda con `version_of` y se vuelve a pedir aprobación **[observado]**. El archivo de
  plan (`{version, task_summary, agents[], phases[{delegations[{steps[]}]}], feasibility{...}}`)**no tiene
  estado de paso**: el estado vive en la base **[observado + inferido]**.
- **Modo plan** obliga a plan antes de `repl` o `host.delegate()` **[observado]**.
- **Watchdog de stall** (`stallWatchdog.js`): muestrea `/proc` del hilo principal cada segundo, escribe
  `stall-report-*.txt`, y ante presión de memoria **descarga el hijo más grande antes de matar el daemon**;
  presupuestos `maxRestartsPerHour`/`maxDiesPerHour`; no actúa en estado `D` **[observado]**.

Nota crítica: `operon` tiene la delegación **desactivada** y su prompt de plan-mode prohíbe
"sub-agents (`host.delegate()`)". El producto publicita delegación pero la configura cerrada en este
build **[observado]**; no se propone copiar esa parte.

---

## 6. Comparación con kinquiria

| Mecanismo de Claude Science | Estado en nuestro árbol | Lectura |
| --- | --- | --- |
| `apply-seccomp` + verificación de mount manifest + assets pinneados por hash + no degradar | `packages/compute/src/local.ts` usa `@anthropic-ai/sandbox-runtime@0.0.81` con paths literales, hashes de inputs y `envDigest` | **Ya estamos cerca.** Falta la postura explícita: un fallo de aislamiento debe bloquear el `Run`, y el `Run` debe registrar qué capa aplicó |
| `envDigest` = platform+node+`/bin/bash` | El comentario del propio código dice *"describes this captured local runtime, not a locked scientific environment"* (`local.ts:79`) | **Brecha real y admitida.** No tenemos pin de entorno científico |
| Kernel persistente con `usage{wall,cpu,peak_rss}` y caps medidos | `RunSpec`/`RunRecord` no tienen namespace ni métricas; `Sandbox.execute` es una llamada que devuelve strings | Brecha: no hay kernel, no hay métricas de recursos por celda |
| Job wrapper con deadline/gracia/centinelas/`.phase`/cosecha atómica | `ComputeBackend.submit/poll/cancel` existe como contrato; el backend local no lo implementa y `wallSeconds ≤ 600` | Brecha: el contrato está, la ejecución durable no |
| Propiedad remota verificada por lectura + errores cerrados | `Grant`/`RunRecord` ya modelan grants, reservas, historial y `blockedReason` | Diseño nuestro es **más estricto** (grants, costo, secretos por nombre); no copiar nada acá |
| `content_snapshots` CAS + `artifact_versions` con lineage/env/producing_cell | `packages/core` no tiene entidad Artifact; hay `workbench-server/src/files.ts` | **Brecha mayor.** Nuestro ledger tiene revisiones; los archivos no son entidades versionadas |
| Tool-result spill + preview 2 KB + `read_file` | retornos de tools entran al contexto tal cual | Brecha acotada y barata de cerrar |
| Skills con descripción-disparo + RRF/rerank + `source="referenced"` | ADR-0007 ya decidió léxico+RRF para retrieval; skills viven en `packages/harness` | Convergente: reusar la misma maquinaria de ranking para el catálogo de skills |
| `verification_checks(verdict, status, reflag_count)` | ADR-0001: checks scopeados y versionados, sin `verified` global | Nuestro diseño es **más estricto en binding**; su ciclo de vida `open→claimed→resolved` es un buen complemento |
| Memoria con `superseded_by` y `evidence:'stated'` | ADR-0024 (Engram por proyecto) | Convergente; el campo `evidence` (stated/inferred) es una idea a tomar |
| Pin de env **declarado y vacío**, dev-hash deshabilitado, scrubber "cortesía" | — | **Antipatrones a evitar**: un pin que puede estar vacío sin que nada falle convierte la procedencia en decoración |

---

## 7. Propuestas para nuestra plataforma

Ordenadas por relación valor/riesgo. Ninguna está autorizada: son candidatas para discutir y, si se
aceptan, merecen ADR propio. **Ninguna requiere forkear ni vendorizar nada** (P11).

### P1 — `envSnapshot` real por `Run`, fail-closed *(packages/compute, ADR nuevo)*

Hoy `localSpec()` hashea el host. Propuesta: que `RunSpec` lleve `envSnapshot: {kind: "conda"|"none",
digest, lockRef, micromambaDigest}` y que el `Run` quede **`blocked`** si el entorno declarado no se puede
describir y verificar. Copia el mecanismo de pin por hash+tamaño de micromamba, **con la corrección del
`.operon-sandbox-pin` vacío**: un pin ausente es un bloqueo, no un default silencioso.
*Riesgo:* toca `Run` (contrato consumido por `harness/compute-tools.ts`). Item 3 de Task Size; verificación
independiente obligatoria.

### P2 — Kernel persistente con métricas *(packages/compute)*

Protocolo JSON-lines + namespace persistente + `usage{wall_s,cpu_s,peak_rss_kb}` + cap por celda con
contador de bytes descartados *medido*. Da tres cosas que hoy no tenemos: costo real por celda, errores con
`error_lineno` como dato, y capacidad de interrumpir sin perder el namespace. El `RunRecord` puede crecer
con `usage` por ejecución sin romper el contrato existente (campo opcional).
*Riesgo:* proceso hijo de larga vida; hay que definir muerte, huérfanos y límites. Item 4 (concurrencia)
posible.

### P3 — Backend local durable con el wrapper de tres fases *(packages/compute)*

`LocalJobBackend` que materializa `RunSpec` en un stage dir, lanza el equivalente a `wrapper.sh` (setsid,
timeout, watchdog de deadline, gracia, `.phase`, sentinelas) y cuya `poll` **lee el `.phase`** para
clasificar `done|failed|timeout`, con cosecha `tar.gz` atómica y cap. Mapea 1:1 a `RunRecord.history` y
convierte nuestro contrato de compute en algo que sobrevive a la sesión, como ya promete su comentario de
cabecera.
*Riesgo:* procesos huérfanos y espacio en disco. Item 4 + validación de inputs (item 1).

### P4 — Postura de aislamiento explícita y registrada *(packages/compute)*

Declarar en el `Run` qué capa aplicó (`bwrap`/`seatbelt`/`none`) y con qué digest de assets, y tratar un
fallo de aislamiento como **bloqueo**, no como degradación. Copiar además la honestidad del producto:
marcar `writetrace`-style como *observación*, jamás como control.
*Riesgo:* puede bloquear trabajo legítimo en plataformas sin bwrap. Necesita decisión de producto sobre el
default por plataforma.

### P5 — Artefactos versionados como entidades del ledger *(packages/core + ledger + workbench-server)*

Entidad `Artifact` con versiones que llevan `checksum`, `parentVersionId`, `producingRunId`,
`lineageSnapshotHash`, `envSnapshotHash`, `retention`, `isCheckpoint`, y un `contentSnapshot` CAS.
Regla dura del producto que adoptamos: **el workspace es efímero; la tienda de artefactos es la
autoridad**, y el texto referencia `{{artifact:VERSION_ID}}` (mismo patrón que los placeholders pineados de
`packages/writing`).
*Riesgo:* esquema nuevo en el ledger; alto impacto de revisión. Item 1 si toca datos existentes.

### P6 — Spill de resultados de tools con preview y lectura obligatoria *(packages/harness)*

Sobre un umbral, escribir el resultado a un archivo auditable y devolver al modelo un preview corto **más**
la ruta y el hash. Mejora contexto y deja rastro. **Lección crítica del defecto ajeno:** no confiar en el
prompt; si el valor se va a usar en el ledger, exigir la lectura completa del artefacto y registrar que se
leyó (nuestro ADR-0014 ya tiene "reads recorded": es el gancho natural).

### P7 — Ranking de skills con RRF y `source="referenced"` *(packages/harness)*

Reusar la maquinaria de ADR-0007 para el catálogo: descripción escrita como regla de disparo, umbral RRF,
rerank opcional, tope de inyección (`discovery_inject_max`), y un camino directo cuando el usuario nombra
el skill. Más `licenseAssent(noticeVersion)` para skills de terceros, que es exactamente el patrón que nos
falta para procesadores y conectores (ADR-0032).

### P8 — Ciclo de vida de los checks, sin perder el binding *(packages/core + ledger, enmienda de ADR-0001)*

Adoptar `status ∈ {open, claimed, resolved, unaddressed}` y `reflagCount` de `verification_checks` como
**estado de flujo** sobre nuestros checks *scoped y versionados*, manteniendo la regla de que un `pass` no
sobrevive al cambio de evidencia. Su tabla no versiona el sujeto; la nuestra sí. Combinar: su ciclo de
vida + nuestro binding.

### P9 — Supervisor con descarga antes del sacrificio *(driver / workbench-server)*

`stallWatchdog` es un buen modelo para nuestro server: muestreo barato, reporte a archivo, presupuestos por
hora, y **descargar el hijo más grande antes de matar el proceso principal**. No copiar el "matar y
resucitar el daemon": el propio código admite que cada muerte rompe un turno persistido.

### Lo que **no** se copia

1. **Dos fuentes de verdad para lo mismo** (`annotations` vs `cell_sources`; `custom_skills` en DB vs
   `SKILL.md` en disco).
2. **Columnas JSON-como-texto y nullables** para datos que después hay que consultar.
3. **Secretos en columnas de texto** (`encrypted_*`) con la clave en un lugar no verificado.
4. **Reparación manual de migraciones** (borrar filas de `__drizzle_migrations` a mano).
5. **Prompt de estilo gigante** por agente (consume contexto en cada turno).
6. **Pins que pueden estar vacíos**, ramas de verificación deshabilitadas (`c=!1`) y fallbacks que ignoran
   la gracia configurada: cualquier mecanismo de procedencia que pueda quedar inerte sin fallar.
7. **Scrubber de secretos presentado como control**: si no es control, se documenta como observación.

---

## 8. Preguntas abiertas

1. La lista exacta de binds y flags de `unshare` que arma el sandbox Linux: no está en las ventanas
   leídas del bundle (candidatos: buscar `ro-bind`, `--unshare`; el hallazgo fue la *prosa* del mensaje, no
   el constructor de argumentos).
2. Umbral numérico del spill de tool-results (el valor se pasa como parámetro; el preview es 2 000).
3. Cómo se puntúa la relevancia de skills antes del RRF y qué modelo hace el rerank.
4. Dónde vive la clave de cifrado de `encrypted_*`.
5. Si `unix-block-gpu.bpf` se aplica efectivamente a sandboxes con GPU.
6. Contenido real de `environment_snapshot` por versión de artefacto (la columna existe; el JSON no se
   inspeccionó).
7. Cómo renderiza el frontend tablas, CSV y estructuras (no está en este binario).

---

## 9. Reproducción

```bash
# 1. Identidad y layout (REA)
#    mcp__rea__open_binary {path:"/home/<user>/bin/claude-science"}
#    mcp__rea__inspect_artifact {detail:"summary"}
readelf -S -W ~/bin/claude-science | grep -E '\.bun|\.rodata'

# 2. Extraer los módulos embebidos del grafo Bun (sección .bun, fuente en texto plano)
python3 - <<'PY'
import re
d=open('/home/<user>/bin/claude-science','rb'); d.seek(0x568a000); blob=d.read(0x39244c8)
starts=[m.start() for m in re.finditer(rb'(#!/usr/bin/env bun\n)?// @bun\n', blob)]
for i,s in enumerate(starts):
    end = starts[i+1] if i+1<len(starts) else blob.find(b'\x1f\x8b\x08', s)
    open(f'/tmp/cs-re/src/mod{i}.js','wb').write(blob[s:end])
PY

# 3. Grafo de aplicación (esperado: 5/5 parse_failures, ver §1)
#    mcp__rea__analyze_javascript_application {input_path:"/tmp/cs-re/src", detail:"summary"}

# 4. Lectura dirigida de los assets del runtime (Python, SQL, shell, seccomp)
grep -a -o '.\{250\}apply-seccomp.\{250\}' /tmp/cs-re/src/main.js
strings ~/.claude-science/runtime/0.1.60-release/seccomp/x86_64/apply-seccomp | grep -i mount
sed -n '1,80p' ~/.claude-science/runtime/0.1.60-release/compute/wrapper.sh.tmpl
ls ~/.claude-science/runtime/0.1.60-release/drizzle/sqlite | head -40
```

**Nota de higiene:** la instalación contiene material privado (`identity/`, `_netrc`,
`.oauth-tokens/`, `encryption.key`, `*/licenses/`). Este relevamiento no leyó ni copió ninguno de esos
archivos.
