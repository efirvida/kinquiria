# Feature: execution-environment-provenance

Origen: pedido del dueño de aplicar a la plataforma lo aprendido de la ingeniería inversa de
Claude Science (`docs/research/2026-11-claude-science-reverse-engineering.md`, propuestas P1, P2 y P4).
El problema de fondo: nuestro `Run` declara `envDigest` hasheando el *host* (platform, arch, node,
`/bin/bash`) y el propio código admite en `packages/compute/src/local.ts` que eso "describe this captured
local runtime, not a locked scientific environment". Un artefacto producido así no puede afirmar qué
entorno científico lo produjo, y nada bloquea cuando esa descripción no se puede verificar.

## Specs

- **S1 (identidad de entorno, fail-closed).** Un `Run` declara un *environment descriptor* y lleva un
  *environment snapshot* verificado. Si el descriptor pide un entorno científico y no se puede describir
  (lock vacío/ausente), la ejecución **se rechaza**; nunca se asume un default silencioso. Cita del
  informe: "un pin que puede estar vacío sin que nada falle convierte la procedencia en decoración".
- **S2 (descriptor explícito "none").** Un `Run` sin entorno científico declara `kind: "none"` de forma
  explícita y su snapshot lo registra. "Host toolchain only" es un hecho registrado, no una ausencia.
- **S3 (verificación, no declaración).** `ComputeService.submit` compara el snapshot declarado contra el
  descriptor y bloquea el `Run` (`blockedReason`) cuando no coinciden. Bloquear es un resultado registrado,
  no una excepción.
- **S4 (postura de aislamiento registrada).** El `Run` registra qué capas de aislamiento se aplicaron
  (`bwrap`, `seatbelt`, `winsbx`, `none`), el estado (`enforced`/`unavailable`) y los digests de los assets
  del sandbox. Un resultado de ejecución cuyo aislamiento no está `enforced` **falla**; nunca se degrada.
  Cita del informe: "un fallo de aislamiento se trata como posible manipulación; no se degrada".
- **S5 (contratos existentes intactos).** El comportamiento no mencionado sigue igual: `RunStore`, grants,
  reservas, `refresh`, `cancel`, `toRunEntity`, la semántica de `envDigest` (runtime del host) y
  `reproduction: undefined` (un Run no es un check de reproducción). La suite completa de
  `@kinquiria/compute` y el test de `packages/harness` siguen pasando.
- **S6 (honestidad documental).** El ADR no declara implementado P2 (kernel persistente con métricas): queda
  como trabajo siguiente con su diseño, porque exige una API de streaming en `Sandbox` (cambio de contrato)
  y corre código de usuario fuera de la ejecución de un comando único.

## Tasks

| ID | Specs | Route | Qué |
| --- | --- | --- | --- |
| T1 | S1-S4 | worker | ADR-0042 (intent, alternativas, costos) + fila en `docs/decisions/README.md` |
| T2 | S1, S2, S3 | worker | `environment.ts`: descriptor, snapshot, describe/verify; `RunSpec`/`RunRecord`/`RemoteStatus` y `ComputeService.submit` |
| T3 | S4 | worker | `isolation.ts` + `SandboxResult.isolation` + `RuntimeSandbox` + `LocalBackend` fail-closed + registro en el Run |
| T4 | S5 | worker | Tests: nuevos (RED→GREEN) y actualización de los existentes; `packages/harness/src/compute-tools.ts` declara `{kind:"none"}` |
| T5 | S5, S6 | parent | Verificar diff, correr suites, commits por work unit |

## Log

- **L1 (pedido original, verbatim).** "quiero que utilicez REA para hacerle ingenieria inversa a
  claude-science ya instalado para aprender como implementa sus entornos de desarrollo extraccion de datos
  etc etc etc y ver como mejorar nuestra plataforma basado en lo que aprendemos de el"
- **L2 (decisión del dueño, verbatim de la selección).** "Entornos: ADR + P1/P2/P4"
- **L3 (evidencia, 2026-11-01).** El informe `docs/research/2026-11-claude-science-reverse-engineering.md`
  documenta los mecanismos con evidencia `ruta:línea`: `apply-seccomp` con verificación de mount manifest y
  fallo no degradable, assets pinneados por hash, `envs/.operon-sandbox-pin` vacío sin fallo
  (antipatrón), `env_snapshot_hash` por versión de artefacto, y separación control/análisis.
- **L4 (decisión de alcance).** P2 se documenta en el ADR y no se implementa en este work unit: exige
  `Sandbox.open()` (streaming) y una decisión de seguridad sobre ejecución persistente; merece su propio
  slice revisable. Decidido por el orquestador por tamaño de revisión, no por falta de autorización.
- **L5 (fronteras de slices).** Slice 1: el informe de ingeniería inversa + el puntero de §5.8
  (documentación, 439 líneas). Slice 2: ADR-0042 con su fila de índice, el feature doc y su Log
  (109 líneas). Slice 3: el contrato y su consumo (`environment.ts`, `isolation.ts`, `compute.ts`,
  `local.ts`, `index.ts`, tests y `compute-tools.ts`). El fixture `packages/harness/extensions/compute.test.mjs`
  viaja con el contrato porque un `SandboxResult` sin postura ya no compila la suite: separarlo dejaría un
  commit que no construye. La postura ahora **descubre** los helpers del layout que el paquete trae
  (`vendor/seccomp/<arch>/apply-seccomp`) en lugar de una lista fija que resolvía a vacío: un pin vacío era
  exactamente el antipatrón que el ADR rechaza, y una postura `bwrap` sin helper identificable pasa a
  `unavailable` y falla el Run.
