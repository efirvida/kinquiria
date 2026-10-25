# Handoff: estado al cierre de la sesión del 2026-10-23/24

Repo `/home/efirvida/Desktop/dev/gentle-science`, `main` en `77384f0`, igual que `origin/main`. No hay PRs abiertos. El único archivo sin seguimiento es `odd/handoff-system-ready.md` (el prompt de la sesión anterior). Este archivo tampoco se commiteó.

## Hecho (PRs #74 a #92, todos mezclados con rebase y CI verde)

| PR | Qué | Issue |
| --- | --- | --- |
| #74 | M5 cerrado como "no activado"; #35 con `status:deferred` | #35 |
| #75 | `recoverInterrupted` registra un evento `conflict:<txId>`; se elimina el tipo `event-without-entity` | cierra #23 |
| #76 | Lock exclusivo de escritor `ledger/writer.lock`; test de `append` inválido | cierra #20 |
| #77 | ADR-0009, named libraries con path de resolución | cierra #16 |
| #78 | `indexSnapshot()`, `updatedAt` determinista, arreglo de reconciliación con log permutado | cierra #21 |
| #79 | `validateCapability` más `enum` de namespaces en el schema | cierra #15 |
| #81, #84 | `research check` muestra el diff de drift; el handoff dice a qué ítem del juez corresponde cada check y qué limita un `limits` | hallazgos R1 |
| #82 | Test FIFO del harness con cota de 10 s | cierra #80 |
| #85 | `retractSource()` y `stale()` transitivo | cierra #26 |
| #86, #87 | M6 segundo paper (Jost 2018): congelado antes de los jueces, gate PASS, paquete humano de #60 | #60 sigue abierto |
| #88 | Un README en `prompts/` se cargaba como prompt de Pi | #13 sigue abierto |
| #89, #90, #92 (y #91, reemplazado) | Contenedor de desarrollo: un contenedor, Tectonic, GROBID dentro | pedido del dueño |

La verificación está en los comentarios de cada issue (rutas `path:line` y nombres de test) y en los documentos `odd/tasks/` (`ledger-gaps.md`, `m4-r1-findings.md`, `m6-second-paper.md`, `m6-human-review.md`, `capability-manifest-validator.md`, `adr-0009-library-scoping.md`).

## Pendiente, por quién

**Un humano (el dueño)**
- **#58**: prueba humana de reutilización de M4 (el paquete `experiments/m4/private/human-H/` ya existe).
- **#60**: revisión humana de M6. El paquete está en `experiments/m6-human/private/packet` (gitignored, `packet.sha256` = `6d34969f…378f`). Hacerlo **después de #58**, en la misma sesión. Puntuar con `node experiments/m6-human/score_human.mjs <caso-1.json> <caso-2.json>`.

**Decisiones del dueño**
- **#27 y #31**: N2/N3 frente a ADR-0006. Siguen bloqueados.
- **#33**: el repositorio predecesor. No tocar sin su orden.
- Confirmar la decisión D1b de #79: el schema de capacidades ahora tiene un `enum` con los 16 namespaces de ARCHITECTURE §10.3, y §10.4 solo lista 11.
- Decisión tomada en esta sesión: en el caso 1 de #60 el `claim_faithful` de referencia es el consenso de los jueces LLM.
- Idea diferida: servir esto como servidor con una UI externa. Pi RPC no tiene puerto de red (es JSON por stdin/stdout). Ver la memoria `server-and-external-ui`. Al retomarla, preguntar primero qué cliente va primero.
- Sin responder: si migrar el contenedor a `docker compose`. Hoy es un solo contenedor, así que no hacía falta.

**Trabajo que puedo hacer yo**
- **#28** (registro de capacidades con exposición perezosa) y **#32** (posturas `scout` y `verifier`): sus criterios dependen del host Pi. Propuesta: empezar por #28 dentro del contenedor con Pi 1.4.0. Sin modelo ni credenciales no se pueden ejercitar las herramientas de `evidence.js`.
- **#13**: faltan las herramientas registradas por `extensions/evidence.js` y si `skills/` y `agents/` se cargan. `get_commands` por RPC no las lista.
- **#83**: carrera intermitente en el test del harness (`AbortError` en vez de `timeout`). No se reprodujo con carga de CPU; hay un diagnóstico en el issue. Candidato: si la señal combinada está abortada, relanzar `signal.reason`.

**Red o demanda (no hacer sin autorización)**: #29, la parte de descarga de #30, y #35, #36, #37, #38 (diferidos).

## Entorno

**Contenedor de desarrollo** (`docker/README.md`):
```text
docker/devcontainer.sh build | init | test | shell | pi | grobid | reset
GROBID=1 docker/devcontainer.sh shell     # GROBID 0.9.1 dentro, en 127.0.0.1:8070
```
- Imagen `gentle-science-dev` (2,67 GB) sobre la imagen de GROBID fijada por digest. Node 22, pnpm 11.1.1, pandoc 3.1.3, **Tectonic** como motor de PDF, Pi 1.4.0 (solo dentro de la imagen; nada de `~/.pi` ni gentle-shell montado).
- El árbol de trabajo es un clon en el volumen `gs-work`. Si cambias de rama en el anfitrión: `git fetch /src <rama> && git checkout FETCH_HEAD` dentro.
- Sobran imágenes locales: `gentle-science-dev:companion` y `:xelatex`, y la de GROBID sin etiqueta. `reset` borra volúmenes y red, no imágenes.
- Tu shell puede no tener el grupo `docker`; el script se relanza con `sg docker`.

**Trampas aprendidas**
- Detrás de la VPN (`tun0`, MTU 1412), `docker0` pierde descargas grandes. El script ya construye con `--network host` y ejecuta en la red `gs-net` con MTU 1400. No cambiar el daemon.
- Tectonic: la primera compilación de PDF descarga paquetes (146 s medidos) y necesita red. No es más rápido que XeTeX (2,6 s contra 2,4 s).
- Los scripts congelados de M6 piden `xelatex`: su paso de PDF falla en el contenedor. Son registros, no se editan.
- El guard de seguridad bloquea algunos comandos de shell por su contenido (por ejemplo `rm -rf` o `git reset` dentro de heredocs). Escribir archivos con la herramienta de escritura y dejar el shell para comandos simples. No usar `--amend` sobre commits ya publicados: el force-push no está autorizado.
- Los tests del harness pueden fallar bajo carga (#83). Si solo falla ese, repetir el paquete solo.

## Reglas del dueño que siguen vigentes

- Un push al final del trabajo, no una confirmación por PR (memoria `batch-pushes`). Los PRs se mezclan con rebase cuando el CI está en verde.
- Conventional commits sin `Co-Authored-By`. Un PR por unidad de trabajo, con la plantilla de `.github/PULL_REQUEST_TEMPLATE.md`. Antes de cada PR: `pnpm test`, `pnpm typecheck`, `pnpm lint` (línea base: 4 warnings y 2 infos).
- No instalar paquetes ni binarios nuevos en el anfitrión ni dependencias npm/pip nuevas. No force-push, no borrar ramas remotas, ninguna acción sobre el predecesor (#33).
- Cada frente con RED observado antes de GREEN, y un documento `odd/tasks/<frente>.md`.
- Nunca editar archivos congelados (M4, `experiments/m6/`, `experiments/m6-case2/protocol.md` y sus hashes). Un nuevo intento es una nueva ronda.
