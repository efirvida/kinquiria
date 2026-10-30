// Live experiment of the check window alone (main's browser host), outside the app: give it a page that a
// plain client is refused and see whether the window closes by itself, how long it takes, and whether a
// request through the same session then gets the article. It never interacts with the page.
import { app, BrowserWindow } from "electron";
import { browserHost } from "/home/efirvida/Desktop/dev/gentle-science/packages/workbench-app/dist/main/browser.js";
import { showsCheck } from "/home/efirvida/Desktop/dev/gentle-science/packages/workbench-server/dist/browser.js";

const url = process.argv.at(-1);
await app.whenReady();
const parent = new BrowserWindow({ show: false });
const host = browserHost(parent);
const t0 = Date.now();
const before = await host.fetch(url, false, undefined, new AbortController().signal);
console.log(JSON.stringify({ step: "session fetch before", status: before.status, check: showsCheck(before.body ?? "", before.url), title: /<title>([^<]{0,60})/i.exec(before.body ?? "")?.[1] }));
const timeout = new AbortController();
setTimeout(() => timeout.abort(), 40_000);
const result = await host.challenge(url, timeout.signal);
console.log(JSON.stringify({ step: "window", result, seconds: (Date.now() - t0) / 1000, windowsOpen: BrowserWindow.getAllWindows().length - 1 }));
const after = await host.fetch(url, false, undefined, new AbortController().signal);
console.log(JSON.stringify({ step: "session fetch after", status: after.status, check: showsCheck(after.body ?? "", after.url), title: /<title>([^<]{0,60})/i.exec(after.body ?? "")?.[1] }));
app.quit();
