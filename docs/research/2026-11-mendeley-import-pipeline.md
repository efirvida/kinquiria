# Mendeley Reference Manager: cómo importa un PDF y completa sus metadatos

Pedido del dueño (2026-11-02): analizar con REA el importador de Mendeley, porque "importa PDF y completa sus
metadatos en una sola pasada". Este documento separa lo **[observado]** en el artefacto de lo **[inferido]**.

## 1. Método y límites

| Paso | Herramienta | Resultado |
| --- | --- | --- |
| Identidad | `readelf -S`, `sha256sum` | ELF x86_64 de 168 MB, `sha256:492bcbd8…`, secciones `.digest_md5`, `.upd_info`, `.sha256_sig`: **AppImage tipo 2** **[observado]** |
| Extracción | `tail -c` desde el fin de la cabecera ELF (188 392 B) + `7z x` del squashfs | 105 archivos; `resources/app.asar` **[observado]** |
| Asar | parseo propio de la cabecera JSON del asar | 214 archivos, 22 MB de JS/JSON legibles **[observado]** |
| Grafo de aplicación | `mcp__rea__analyze_javascript_application` | **agotó los 60 s** del cliente MCP sobre el asar completo; sin grafo **[observado]** |
| Análisis dirigido | ventanas fijas sobre `dist/main.js` (1,9 MB) y `dist/renderer.js` (7 MB) | todo el resto |

Límites: (1) el binario es solo el **cliente**; la extracción de metadatos corre en un servicio de Elsevier que no
está en el artefacto, así que su algoritmo es **[inferido]**, no visto. (2) No se ejecutó nada del flujo real: no hay
sesión ni red. (3) Un primer intento de `--version` arrancó la app completa (Chromium); se cerró y no se tocó
`~/.config/Mendeley Reference Manager`.

## 2. Lo que hace el cliente [observado]

1. **Un solo POST por archivo.** `documents.createFromFile(file, onProgress)` = `POST /documents` con el PDF como
   cuerpo (`requestWithFileFun`, `Accept: application/vnd.mendeley-document.1+json`). La respuesta **es el documento
   ya creado con sus metadatos** (título, autores, año, identificadores). No hay un paso "subir" y otro "buscar".
2. **Después del POST**, el cliente solo hace tres cosas: `files.list(document.id)` (el archivo adjunto),
   `createDocumentImport(document, {source, collectionId})` (estado local y carpeta activa) y, si el documento trae
   `identifiers.doi`, comprobación de **retractación** del DOI.
3. **Concurrencia acotada:** `uploader` con cola; como máximo **4 procesos** a la vez, con contador por lote
   (`batchFiles`) que dispara `onComplete` cuando el lote termina.
4. **Progreso por archivo** (`loaded/total`), con `onError` que retira la fila y registra en consola; el archivo que
   falla no detiene el lote.
5. **Duplicados:** adjuntar un archivo a una referencia que ya lo tiene devuelve 400 y el cliente lo muestra
   ("This file already exists for this reference"). La deduplicación de contenido es del servidor.
6. **Rutas hermanas del mismo servicio:**
   - `POST /metadata/action/extract` (archivo) y `/metadata/action/extract_from_ticket`: extraer metadatos **sin
     crear** documento (autocompletar el formulario manual).
   - `GET /metadata/{identifier}`: búsqueda por identificador (DOI, PMID, arXiv…), con vista "lookup" y vista plana.
   - `GET /ids/{id}`: conversión entre identificadores.
   - `GET /catalog/{id}`: el catálogo común de documentos.
7. **Bibliografías: tarea asíncrona.** `POST /documents/v1/tasks/library_import` (BibTeX, RIS, EndNote, Scopus,
   ORCID) devuelve `Location` de una tarea; el cliente la **sondea cada 2 s** hasta que `status` deja de ser
   `in_progress`/`cancelling`, y se cancela con `PATCH {status:"cancelled"}`.

## 3. Lo que hace el servicio [inferido]

El cliente nunca envía título, DOI ni texto: envía **bytes**. Por tanto la "sola pasada" es una canalización del lado
servidor: extraer cabecera del PDF → intentar identificador → resolver contra el catálogo → devolver el registro
consolidado. El orden exacto y los umbrales no se ven. Lo único comprobable es el **contrato**: *bytes entran,
documento completo sale, en una llamada, con el archivo ya adjunto*.

## 4. Comparación con Kinquiria

| Mendeley | Kinquiria hoy | Brecha |
| --- | --- | --- |
| Un PDF produce un registro con metadatos en una llamada | `import.folder.*` y `library.importFile` leen cabecera/DOI localmente; la resolución en línea es opcional (`lookupOnline`) y un PDF sin resolver queda con el nombre del archivo | Sin red o sin DOI, el registro nace pobre; no hay segundo intento por título |
| Servicio de catálogo detrás de un identificador | `lookupCrossrefWork` existe en el harness, pero solo con DOI y con tope de 300 por carpeta | No hay búsqueda bibliográfica por título/autor/año con verificación |
| Concurrencia 4 + progreso por archivo + un fallo no detiene el lote | Procesamiento secuencial con evento entre archivos | Velocidad; el aislamiento de fallos ya existe |
| Bibliografías como tarea con sondeo y cancelación | `.bib` se importa y se retiene en la bandeja (`imports.*`) | Equivalente en espíritu; falta la escalera DOI→ISSN→ISBN→URL→título (T44) |
| Retractación comprobada al importar | no existe (ADR-0047 la pide como check fechado del ledger) | Pendiente |

## 5. Propuestas

- **M1 — Un solo paso por PDF.** Una función `ingestPdf(bytes)` que haga, en este orden y sin intervención:
  texto/cabecera local → DOI/arXiv del texto → resolución (Crossref/OpenAlex) → **si no hay identificador, búsqueda
  bibliográfica por título + primer autor + año, aceptada solo si el título resuelto coincide por similitud sobre
  umbral** → registro consolidado con el PDF adjunto y la procedencia de cada campo (`from the file / from the record
  / typed by you`, ya dibujada en `imports-inbox.html`). Lo que no se pueda resolver va a la bandeja (S14), nunca se
  descarta. Cubre T46/T47.
- **M2 — Procedencia por campo.** El registro dice qué campo vino del PDF y cuál del catálogo (la maqueta ya lo
  prevé); evita que un título deducido pase por verificado.
- **M3 — Concurrencia 4 con aislamiento de fallos** en `import.folder.start`, manteniendo el evento por archivo y la
  cancelación entre archivos.
- **M4 — Retractación** del DOI al ingresar, como check fechado (ADR-0047), no como frase.
- **No adoptar:** enviar el PDF a un servicio externo. Mendeley lo hace; nosotros no, por la decisión de que lo no
  agéntico funcione sin red y sin modelo (ADR-0013 decisión 20): la cadena local debe ser completa por sí misma y la red
  solo mejora la resolución.

## 6. Reproducción

```sh
tail -c +188393 ~/bin/mendeley > img.squashfs   # 188 392 = e_shoff + e_shnum*e_shentsize
7z x -osq img.squashfs                          # → resources/app.asar
# parseo del asar (cabecera JSON) y lectura con ventanas sobre dist/main.js y dist/renderer.js
```

## 7. Estado: aparcado (2026-11-02)

El dueño descartó Mendeley por ahora y pidió conservar este análisis para cuando se añada la importación desde
servicios en línea. Puntos a recordar entonces:

- **Autenticación.** La API es `api.mendeley.com` con OAuth2 propio (token `Bearer`, `client_id`/`client_secret`,
  `refresh_token`); **no** es la llave de Elsevier (`x-els-apikey`) de Scopus o ScienceDirect. Hay que registrar una
  aplicación en dev.mendeley.com **[observado en el cliente; confirmado en la documentación pública]**.
- **Qué da cada credencial.** Solo credenciales de la aplicación (`client_credentials`): catálogo de solo lectura,
  con `/catalog?filehash=<SHA1>` y `/metadata/{identifier}`, sin subir el PDF. Subir el PDF con extracción
  (`POST /documents`) exige el login del usuario y **crea el documento en su nube**.
- **Palabras clave.** El catálogo no las devuelve: tras identificar, una segunda etapa por identificador debe
  completar solo los campos vacíos con nuestros proveedores, con procedencia por campo.
- **Sin verificar:** cobertura del catálogo para PDF sin DOI; si hoy se aceptan aplicaciones nuevas (avisos de 2021
  sobre cambios en la API).
