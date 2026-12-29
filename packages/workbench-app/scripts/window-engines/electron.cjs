// Opens the address in a bare window of Electron and prints what bench.js measured.
const { app, BrowserWindow } = require("electron");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, readFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");

app.setPath("userData", mkdtempSync(join(tmpdir(), "window-engines-")));
app.whenReady().then(() => {
  const window = new BrowserWindow({ width: 1440, height: 900 });
  const page = window.webContents;
  page.on("dom-ready", () =>
    page.executeJavaScript(readFileSync(join(__dirname, "bench.js"), "utf8")),
  );
  page.on("page-title-updated", (_event, title) => {
    if (!title.startsWith("BENCH")) return;
    console.log(title.slice(5));
    setTimeout(() => {
      const memory = [join(__dirname, "memory.py"), String(process.pid)];
      console.log(execFileSync("python3", memory, { encoding: "utf8" }).trim());
      app.exit(0);
    }, 2000);
  });
  window.loadURL(process.argv.at(-1));
  setTimeout(() => app.exit(1), 110_000);
});
