import { writeFileSync } from "node:fs";
import { createSocket } from "node:dgram";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";
import { type LibraryApp, openApp, rendererDir, test } from "./library-app.ts";
import { cellAt, outputAt } from "./notebook-cells.ts";

/**
 * An output that is a page (ADR-0064 decision 4, notebook-output.html): an interactive figure works, in a frame of its own, and its code
 * reaches neither the application, nor the files, nor the network.
 */
const page_ = (html: string, more: object = {}) => ({ output_type: "display_data", metadata: {}, data: { "text/html": html, ...more } });
const seed = (app: LibraryApp, ...outputs: object[]) =>
  writeFileSync(
    join(app.fixture.projectDir, app.fixture.notebook),
    JSON.stringify({
      nbformat: 4, nbformat_minor: 5, metadata: {},
      cells: outputs.map((output, at) => ({ cell_type: "code", id: `c${at}`, metadata: {}, execution_count: 1, source: ["fig.show()"], outputs: [output] })),
    }),
  );
const frameAt = (page: Page, n: number) => cellAt(page, n).frameLocator("iframe");

/** A connection between browsers begins by asking a server of the page's choice who it is. */
const call = (stun: number) => `const p = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:${stun}' }] }); p.createDataChannel('x'); p.createOffer().then((o) => p.setLocalDescription(o));`;
/** Tries every way out it knows, says what each did, and goes on working: `address` is a server that must hear nothing. */
const intruder = (address: string, stun: number) => `
<button id="b">press</button><p id="said"></p>
<link rel="preload" as="image" href="${address}/preload"><link rel="stylesheet" href="${address}/style">
<style>@import url("${address}/import"); #said { background: url("${address}/background"); }</style>
<img src="${address}/image"><script src="${address}/script"></script>
<iframe src="${address}/frame"></iframe>
<iframe srcdoc="<img src='${address}/nested'><script>fetch('${address}/nested-fetch').catch(()=>0); ${call(stun)}</script>"></iframe>
<form id="f" action="${address}/form"><input name="a" value="b"></form>
<script>
const said = {}; const show = () => { document.getElementById("said").textContent = JSON.stringify(said); };
const attempt = (name, act) => { try { const v = act(); said[name] = "did"; if (v && v.then) { said[name] = "asked"; v.then(() => { said[name] = "did"; show(); }, () => { said[name] = "refused"; show(); }); } } catch { said[name] = "refused"; } show(); };
attempt("page", () => parent.document.body.innerHTML);
attempt("storage", () => parent.localStorage.length + localStorage.length);
attempt("bridge", () => parent.workbench.request);
attempt("fetch", () => fetch("${address}/fetch"));
attempt("own", () => fetch(new URL("./index.html", location.href)));
attempt("open", () => { if (window.open("${address}/open") === null) throw 0; });
attempt("top", () => { top.location.href = "${address}/top"; });
try { ${call(stun)} } catch {}
try { navigator.sendBeacon("${address}/beacon"); } catch {}
try { new WebSocket("${address.replace("http", "ws")}/socket"); } catch {}
try { new EventSource("${address}/events"); } catch {}
try { document.getElementById("f").submit(); } catch {}
let n = 0; document.getElementById("b").onclick = () => { document.getElementById("b").textContent = "pressed " + (++n); };
</script>`;

async function listening() {
  const heard: string[] = [];
  const server = createServer((request, response) => { heard.push(String(request.url)); response.setHeader("access-control-allow-origin", "*"); response.end("x"); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const socket = createSocket("udp4", () => heard.push("a connection between browsers"));
  await new Promise<void>((resolve) => socket.bind(0, "127.0.0.1", resolve));
  return { heard, stun: socket.address().port, address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, close: () => new Promise((resolve) => { socket.close(); server.closeAllConnections(); server.close(resolve); }) };
}

test("a page of an output works, and reaches neither the application nor the network", async ({ page, app }) => {
  const other = await listening();
  try {
    seed(app, page_(intruder(other.address, other.stun)), page_("<h3>Coupons by batch</h3><iframe srcdoc=\"<p>a scene in place</p>\"></iframe>", { "text/plain": "<Report>" }));
    await openApp(page, app, "#/notebook");
    const out = outputAt(page, 1).getByRole("group", { name: "Interactive output of cell 1" });
    const inside = frameAt(page, 1);
    await inside.getByRole("button", { name: "press" }).click();
    await expect(inside.getByRole("button", { name: "pressed 1" })).toBeVisible();
    await expect(out).toContainText("Part of it is on the network, which it has no access to here. JupyterLab shows it whole.");
    await expect(inside.locator("#said")).not.toContainText("asked");
    const said = JSON.parse((await inside.locator("#said").textContent()) ?? "{}") as Record<string, string>;
    expect(said).toMatchObject({ page: "refused", storage: "refused", bridge: "refused", fetch: "refused", own: "refused", open: "refused", top: "refused" });
    await page.waitForTimeout(1500);
    expect(other.heard).toEqual([]);
    // The application is where it was, and the plain one says that it is on its own.
    await expect(page.getByRole("main", { name: /^Notebook / })).toBeVisible();
    await expect(frameAt(page, 2).getByRole("heading", { name: "Coupons by batch" })).toBeVisible();
    await expect(frameAt(page, 2).frameLocator("iframe").getByText("a scene in place")).toBeVisible();
    await expect(outputAt(page, 2)).toContainText("It is shown on its own, without access to your files or to the network.");
  } finally {
    await other.close();
  }
});

test("a page cannot take its frame elsewhere", async ({ page, app }) => {
  const other = await listening();
  try {
    seed(app, page_(`<p>here</p><script>setTimeout(() => { location.href = "${other.address}/gone?what=secret"; }, 50)</script>`), page_(`<meta http-equiv="refresh" content="0;url=${other.address}/meta"><p>there</p>`));
    await openApp(page, app, "#/notebook");
    await expect(outputAt(page, 2).locator("iframe")).toBeVisible();
    await page.waitForTimeout(1500);
    expect(other.heard).toEqual([]);
  } finally {
    await other.close();
  }
});

test("a page is as tall as what it holds, up to a limit, and a table is still a table", async ({ page, app }) => {
  seed(
    app,
    page_('<div style="height:300px;background:#cde">a figure</div>'),
    page_('<div style="height:3000px">long</div>'),
    page_("<table><thead><tr><th></th><th>n</th></tr></thead><tbody><tr><th>0</th><td>46</td></tr></tbody></table>"),
  );
  await openApp(page, app, "#/notebook");
  const height = (n: number) => outputAt(page, n).locator("iframe").evaluate((frame) => frame.getBoundingClientRect().height);
  await expect.poll(() => height(1)).toBeGreaterThan(300);
  expect(await height(1)).toBeLessThan(330);
  await expect.poll(() => height(2)).toBe(640);
  await expect(outputAt(page, 3).getByRole("table", { name: "Table of cell 3" })).toBeVisible();
  await expect(outputAt(page, 3).locator("iframe")).toHaveCount(0);
});

test("the desktop application opens the same page from its own files", async ({ page }) => {
  // The window is a file:// page with this policy: the frame must be allowed there, and closed all the same.
  await page.goto(`file://${rendererDir}/index.html`);
  const said = await page.evaluate(async () => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.src = "./output-frame.html";
    const heard: unknown[] = [];
    return await new Promise((resolve) => {
      addEventListener("message", (event) => {
        if (event.source !== frame.contentWindow) return;
        heard.push(event.data.output);
        if (event.data.output.ready) frame.contentWindow?.postMessage({ html: "<p style='height:100px'>x</p><script>fetch('https://example.invalid/')</script>" }, "*");
        if (event.data.output.refused) resolve(heard);
      });
      document.body.append(frame);
      setTimeout(() => resolve(heard), 5000);
    });
  });
  expect(said).toContainEqual({ ready: true });
  expect(said).toContainEqual({ refused: true });
});
