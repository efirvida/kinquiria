// Live run of Get full texts in the real Electron app, over a copy made by tests/live/live-copy.mjs (see tests/live/README.md).
// It records every window the app opens (address, title, a screenshot), how many are open at once, and the
// task's states. It never interacts with a robot check: a check window is left open for a while to be seen,
// then closed, as a person skipping the site would.
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { _electron as electron } from "../ui/node_modules/@playwright/test/index.mjs";

const dir = process.argv[2] ?? "/tmp/gs-live-e";
const keepOpenMs = Number(process.argv[3] ?? 25_000);
const runForMs = Number(process.argv[4] ?? 240_000);
const appDir = fileURLToPath(new URL("../../packages/workbench-app", import.meta.url));
const executablePath = createRequire(`${appDir}/package.json`)("electron");
const t0 = Date.now();
const log = [];
const note = (what, data = {}) => {
  const entry = { t: Math.round((Date.now() - t0) / 1000), what, ...data };
  log.push(entry);
  console.log(JSON.stringify(entry));
};

// Never against the person's own library: every registered library must live inside the copy.
const { readFileSync } = await import("node:fs");
const registry = JSON.parse(readFileSync(`${dir}/user-data/libraries.json`, "utf8"));
const outside = registry.libraries.filter((l) => !l.root.startsWith(`${dir}/`));
if (outside.length > 0) {
  console.error(`refusing to run: libraries outside ${dir}: ${outside.map((l) => l.root).join(", ")}`);
  process.exit(2);
}

const app = await electron.launch({
  executablePath,
  // KINQUIRIA_LIVE_VISIBLE=1 shows the windows on the desktop: a check page sees a real browser window, as a person's.
  args: [appDir, "--project", `${dir}/project`, ...(process.env.KINQUIRIA_LIVE_VISIBLE === "1" ? [] : ["--ozone-platform=headless"])],
  env: { ...process.env, WORKBENCH_TEST: "1", KINQUIRIA_HOME: `${dir}/user-data`, ELECTRON_DISABLE_SECURITY_WARNINGS: "1" },
  timeout: 60_000,
});
const main = await app.firstWindow();
await main.setViewportSize?.({ width: 1440, height: 900 }).catch(() => undefined);
await main.getByRole("status").filter({ hasText: /^Connected/ }).waitFor({ timeout: 60_000 });
note("connected");

let windowCount = 0;
app.on("window", async (page) => {
  const n = ++windowCount;
  const opened = Date.now();
  // Hidden windows are the browser's own page loads; only a visible one is a check shown to the person.
  let visible = false;
  try {
    const handle = await app.browserWindow(page);
    visible = await handle.evaluate((w) => w.isVisible());
  } catch {}
  const visibleNow = async () => {
    const all = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length);
    return all - 0;
  };
  note("window opened", { n, visible, visibleOpen: await visibleNow().catch(() => -1) });
  page.on("framenavigated", async (frame) => {
    if (frame !== page.mainFrame()) return;
    note("window navigated", { n, visible, url: frame.url().slice(0, 100), title: await page.title().catch(() => "") });
  });
  page.on("close", () => note("window closed", { n, visible, after: Math.round((Date.now() - opened) / 1000) }));
  if (!visible) return;
  await new Promise((r) => setTimeout(r, 4000));
  if (!page.isClosed()) {
    note("visible window 4s", { n, url: page.url().slice(0, 100), title: await page.title().catch(() => "") });
    await page.screenshot({ path: `${dir}/shots/window-${n}-4s.png`, timeout: 5000 }).catch(() => undefined);
  }
  await new Promise((r) => setTimeout(r, keepOpenMs - 4000));
  if (!page.isClosed()) {
    note("closing visible window, as a person skipping the site", { n, url: page.url().slice(0, 100), title: await page.title().catch(() => "") });
    await page.close().catch(() => undefined);
  }
});

await main.goto(main.url().replace(/#.*$/, "") + "#/library").catch(() => undefined);
await main.getByRole("grid", { name: /^References in/ }).waitFor({ timeout: 30_000 });
// Measured inside the page: from the click event to the dialog in the document.
await main.evaluate(() => {
  window.__lag = {};
  document.addEventListener("click", () => { window.__lag.click = performance.now(); }, { capture: true, once: true });
  new MutationObserver((_m, observer) => {
    if (document.querySelector('[role="dialog"]')) { window.__lag.dialog = performance.now(); observer.disconnect(); }
  }).observe(document.body, { childList: true, subtree: true });
});
await main.getByRole("button", { name: "Get full texts…" }).click();
await main.getByRole("dialog", { name: /^Get full texts for / }).waitFor();
note("dialog visible", { inPageMs: await main.evaluate(() => Math.round(window.__lag.dialog - window.__lag.click)) });
await main.screenshot({ path: `${dir}/shots/dialog-start.png` });

let last = "";
for (;;) {
  const task = await main.evaluate(async () => {
    const { tasks } = await window.workbench.request("tasks.list", {});
    return tasks.filter((t) => t.kind === "full_texts").at(-1);
  });
  const summary = JSON.stringify({ state: task?.state, progress: task?.progress && { done: task.progress.done, total: task.progress.total, counts: task.progress.counts, current: task.progress.current.length }, waiting: task?.waiting, yours: task?.yours?.length, error: task?.error });
  if (summary !== last) {
    note("task", JSON.parse(summary));
    last = summary;
  }
  if (task && !["queued", "running"].includes(task.state)) break;
  if (Date.now() - t0 > runForMs) {
    note("time is up; cancelling");
    await main.evaluate(async (id) => window.workbench.request("library.fullTexts.cancel", { taskId: id }), task?.id);
    break;
  }
  await new Promise((r) => setTimeout(r, 1500));
}
// The end of the run is recorded even when the window is slow to answer (run 4 ended in a TimeoutError here).
await main.screenshot({ path: `${dir}/shots/dialog-end.png`, timeout: 15_000 }).catch((error) => note("end screenshot failed", { error: String(error).slice(0, 120) }));
const yours = await main
  .evaluate(async () => {
    const { tasks } = await window.workbench.request("tasks.list", {});
    return tasks.filter((t) => t.kind === "full_texts").at(-1)?.yours ?? [];
  })
  .catch((error) => {
    note("reading the final list failed", { error: String(error).slice(0, 120) });
    return [];
  });
note("open these yourself", { yours: yours.map((y) => `${y.qualifiedRef} ${new URL(y.url).host} ${y.reason}`) });
writeFileSync(`${dir}/shots/log.json`, JSON.stringify(log, null, 2));
await app.close().catch(() => undefined);
