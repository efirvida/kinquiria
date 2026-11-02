# Agentic notebooks: qué existe ya (2026-11)

**Pregunta del dueño:** ¿existe algún proyecto que permita extender JupyterLab con agentes en las celdas,
o algo por el estilo, para no reinventar la rueda?

**Respuesta corta:** sí, y bastante maduro. Hay **una docena** de proyectos entre extensiones de JupyterLab,
servidores MCP para notebooks y notebooks reactivos con agentes. Ninguno hace lo que diferencia a kinquiria
(procedencia por celda atada a checks versionados), pero **varios resuelven piezas que estábamos por
inventar**: el protocolo agente↔editor, el vocabulario de herramientas por celda, el permiso por tool call y
el *scratchpad* del agente.

**Fecha del relevamiento:** 2026-11-01. Estrellas y versiones son la foto de ese día, no una medición de
calidad. Ningún proyecto se ejecutó: la evidencia es documentación y README públicos.

---

## 1. El mapa

| Proyecto | Qué es | Licencia | Señas |
| --- | --- | --- | --- |
| [**Jupyter AI v3**](https://github.com/jupyterlab/jupyter-ai) (jupyterlab) | Extensión de JupyterLab con chat nativo para agentes externos vía **ACP** (Agent Client Protocol): Claude Code, Codex, Copilot, Gemini, Goose, Kiro, Mistral Vibe, OpenCode | BSD-3-Clause | ~4.4k ★. Chat con streaming y **diff views**, **permisos por tool call** (aprobación antes de escribir archivos o correr comandos), y `jupyter_server_mcp` para que el agente edite y ejecute celdas |
| [**Jupyter MCP Server**](https://github.com/datalayer/jupyter-mcp-server) (Datalayer) | Servidor MCP para operar notebooks: **22 tools + 1 prompt**, celdas direccionadas por índice tras `use_notebook`, `execute_cell`, y *code sandboxes* de local a nube (Datalayer, Kaggle, Colab, Modal) | BSD-3-Clause | La ejecución ocurre en el servidor, así que **un cómputo largo sigue vivo cuando termina la sesión** |
| [**jupyter-ai-agents**](https://github.com/datalayer/jupyter-ai-agent) | Chat de agentes sobre JupyterLab con tools MCP | BSD-3-Clause | ~155 ★; el frontend de referencia del anterior |
| [**jupyter-ai-tools**](https://github.com/jupyter-ai-contrib/jupyter-ai-tools) | Extensión de servidor que expone notebooks y Git como herramientas para "AI personas" | BSD-3-Clause | El catálogo de tools que usa Jupyter AI |
| [**Notebook Intelligence (NBI)**](https://github.com/plmbr/notebook-intelligence) | Chat, edición inline, autocompletado, Claude Code/Copilot/Ollama/OpenAI, MCP, skills, plugins, agentes de notebook | **GPL-3.0** | ~347 ★. Funcionalmente el más cercano a lo que describimos… y **licencia incompatible** para copiar código |
| [**jupyter-studio**](https://github.com/deepelementlab/jupyter-studio) | "Cursor para notebooks": Cmd+K inline edit, agente multi-paso con **tools por celda (read/edit/run)**, contexto `@cell`/`@file`, ghost text, **arreglo de traceback en un clic** | Apache-2.0 | Proyecto nuevo (2026-05), pocas estrellas: ideas, no dependencia |
| [**jupyterlab-cli**](https://github.com/wenmin-wu/jupyterlab-cli) | CLI + extensión para que un agente maneje notebooks; cada comando es **una sola llamada HTTP, sin estado local** | — | Patrón interesante: superficie mínima y stateless |
| [**marimo pair**](https://github.com/marimo-team/marimo-pair) + [docs](https://docs.marimo.io/guides/generate_with_ai/marimo_pair/) | Conecta agentes CLI (Claude Code, Codex, Cursor…) a un notebook marimo **en ejecución**: leer variables, probar lógica en un **scratchpad**, correr celdas, agregar/quitar celdas, manipular UI | — | Recomendado por marimo por encima de su asistente embebido (experimental) |

Comerciales, para calibrar UX (sin código para reusar): Deepnote AI, Hex Magic, Colab con Gemini,
Databricks Assistant, y el propio Claude Science.

## 2. Qué resuelven que nosotros estábamos por inventar

1. **Un protocolo agente↔editor ya existe: ACP.** Jupyter AI v3 dejó de hablar proveedores uno por uno y
   pasó a **Agent Client Protocol**: el editor hospeda la conversación, el agente externo (Claude Code,
   Codex, OpenCode…) trae sus propias herramientas. Es exactamente el problema de `packages/driver`.
   Consecuencia: no hay que inventar protocolo, hay que **escribir un adaptador ACP** y quedarse con Pi SDK
   como driver por defecto.
2. **El vocabulario de tools por celda está estabilizado** en `use_notebook` / `read` / `edit` / `execute_cell`
   y celdas direccionadas por índice. Alinear nuestros nombres y formas con eso hace que un agente que ya
   sabe manejar notebooks (o un MCP client cualquiera) pueda operar los nuestros sin traducción.
3. **Permiso por tool call, con diff.** Jupyter AI pide aprobación antes de escribir archivos o correr
   comandos y muestra el diff. Nosotros ya tenemos `ConfirmUi` y "el agente escribe propuestas" (ADR-0013):
   falta el **diff en la tarjeta de confirmación**, que es lo que hace la aprobación legible.
4. **Scratchpad del agente.** marimo pair deja al agente **leer variables y probar lógica fuera del
   documento**. Resuelve el problema de los dos planos sin cirugía de kernel: el agente explora en un
   espacio propio y sólo el resultado entra al notebook. Es más barato que un kernel efímero separado y más
   honesto que llenar el documento de celdas del agente.
5. **Ejecución larga del lado del servidor.** jupyter-mcp-server sostiene el cómputo cuando la sesión se
   cierra: valida la lane de Jobs que ya dibujamos en la maqueta y el backend durable de `packages/compute`.
6. **El traceback es una interfaz.** jupyter-studio ofrece arreglo en un clic desde el error; nosotros ya
   especificamos "Go to line" y "Ask the agent ▸ Fix error". La lección es que el error necesita línea y
   acción, no un volcado.

## 3. Qué **no** existe en ninguno (nuestra diferencia)

Ninguno ata un output de celda a **un registro con locator, versión y checks escopeados**. Tienen ejecución,
permisos, chat y sandboxes; no tienen *episteme*. `execution_log` de Claude Science es lo más cercano y no
está atado a versiones. El "Link output to claim" de nuestra maqueta no tiene equivalente en el mercado que
encontré.

## 4. Recomendación

1. **No adoptar JupyterLab como base.** Las extensiones de arriba viven sobre Lumino y `jupyter_server`; para
   nosotros sería reescribir el workbench. Reusamos **protocolos y patrones**, no la plataforma (P11: nada se
   forkea ni se vendorea).
2. **Adaptador ACP en `packages/driver`**, opcional: agentes externos (Claude Code, Codex, OpenCode) pueden
   conducir nuestro workbench, y Pi SDK sigue siendo el default. Es el mayor ahorro de trabajo del relevamiento.
3. **Alinear el vocabulario de tools del notebook** con `use_notebook`/`read`/`edit`/`execute_cell` y celdas
   direccionadas por índice, para interoperar sin traducción y para que nuestro server pueda exponerse como
   MCP sin inventar otra forma.
4. **Scratchpad del agente** en la vista Notebook (o en Agent), separado del documento: es el plano de
   control que ya habíamos identificado, con precedente de producto.
5. **Diff en la tarjeta de confirmación** de las propuestas del agente.
6. **Verificar licencias antes de copiar una idea.** NBI es GPL-3.0: ni una línea. Jupyter AI y los
   servidores de Datalayer son BSD-3, jupyter-studio Apache-2. Aun así, la regla de la casa es no portar
   código: se reimplementa el contrato.

## 5. Lo que esto cambia en el trabajo abierto

- El kernel de Python que está en curso (`odd/tasks/notebook-python-kernel-and-e2e.md`) sigue siendo
  necesario: es el sustrato local, y ninguno de estos proyectos lo reemplaza dentro de Electron.
- Pero su **vocabulario de tools** debe nacer alineado con el de jupyter-mcp-server, no con nombres propios.
- La lane de **Jobs** y el **scratchpad** dejan de ser ideas aisladas: tienen precedente y se pueden
  especificar sin adivinar.
