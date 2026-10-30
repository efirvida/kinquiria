import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "../ui/node_modules/@playwright/test/index.mjs";
export async function start(dir = "/tmp/gs-live") {
  const repo = fileURLToPath(new URL("../..", import.meta.url)).replace(/\/$/, "");
  const child = spawn("node", [`${repo}/packages/workbench-server/dist/http-entry.js`, "--project", `${dir}/project`, "--registry", `${dir}/user-data/libraries.json`, "--static", `${repo}/packages/workbench-app/dist/renderer`], { cwd: `${dir}/project`, stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, KINQUIRIA_HOME: `${dir}/user-data` } });
  const { origin, token } = await new Promise((res) => child.stdout.once("data", (d) => res(JSON.parse(String(d).split("\n")[0]))));
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const problems = [];
  page.on("console", (m) => { if (["error", "warning"].includes(m.type())) problems.push(`${m.type()}: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message.slice(0, 200)}`));
  await page.addInitScript((v) => sessionStorage.setItem("workbench.token", v), token);
  const shot = (n) => page.screenshot({ path: `/tmp/gs-live/shots/${n}.png` });
  const open = async (route) => { await page.goto(`${origin}/index.html${route}`, { waitUntil: "load" }); await page.getByRole("status").filter({ hasText: /^Connected/ }).waitFor(); };
  const stop = async () => { console.log("console problems:", JSON.stringify([...new Set(problems)].slice(0, 12))); await browser.close(); child.kill("SIGINT"); };
  return { page, shot, open, stop, origin };
}
