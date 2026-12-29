# ADR-0105 — The window stays in Electron

**Date:** 2026-12-28
**Status:** Accepted. The maintainer asked on 2026-12-28 whether Tauri would make the application faster, if it were only the container and the gain were real.
**Implementation:** nothing to build. It confirms the choice of shell of [ADR-0013](0013-desktop-workbench.md), now with numbers.

## Context

Tauri draws the window with the engine of each system (WebKitGTK on Linux, WKWebView on macOS, WebView2 on Windows) and has a small program in Rust where Electron brings Chromium and Node. ADR-0013 left it aside for doubts about WebKitGTK that nobody had measured.

The interface knows nothing of its shell, so the same build was opened in WebKitGTK 2.54 and in Electron 45, with the same project and the same server, three times each. The numbers are in [the measurements](../reference/measurements.md).

## Decision

1. **Electron stays.** On Linux, WebKitGTK was slower in most of what was measured, and the memory it saves is small.
2. **The part that weighs is not the container.** The server, the agent and the readers of documents are written for Node, so Tauri would carry Node beside it. That process, and the page itself, use the same with either.
3. **The interface goes on knowing nothing of its shell**, so that this can be measured again and changed without writing it again.
4. **It is looked at again** when Tauri's own Chromium runtime is stable (it is an alpha of Tauri 3 today, and brings Chromium as Electron does), or if the size of the download becomes what stops people.

## What it costs

- The download is larger than it could be. How much was not measured: with Node, the models' runtime and the document readers inside, the difference is less than what is told of small applications.
- Windows and macOS were not measured. Their engines are others, and WebView2 is Chromium.

## Alternatives

- **Tauri with Node beside it.** Three engines to test the editor, the PDF and the maps on, a second language, and the isolation, the port and the dialogs of the window written again, for no gain in speed.
- **To write the server in Rust.** It is another application.
