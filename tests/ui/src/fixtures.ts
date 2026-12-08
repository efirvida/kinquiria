import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fixturePath, sha256 } from "./checks.ts";

export const root = fileURLToPath(new URL("../../../", import.meta.url));
export const fixtureDir = new URL("../fixtures/", import.meta.url);
export interface Fixture { url: string; file: string; sha256: string; type: string }
export async function manifest(): Promise<Fixture[]> {
  return JSON.parse(await readFile(new URL("manifest.json", fixtureDir), "utf8"));
}
export async function verifyFixtures(): Promise<Fixture[]> {
  const entries = await manifest();
  assert.ok(entries.length > 0, "fixture manifest is empty");
  assert.equal(new Set(entries.map((entry) => entry.url)).size, entries.length);
  for (const entry of entries) {
    assert.equal(entry.file, fixturePath(entry.url));
    assert.equal(sha256(await readFile(new URL(entry.file, fixtureDir))), entry.sha256, entry.url);
  }
  return entries;
}

/** One spelling of a URL: Node versions differ on whether they percent-encode `^` in a path. */
export const canonical = (url: string): string => new URL(url).href.replaceAll("^", "%5E");

export function dependencies(text: string, base: string, type: string): string[] {
  const paths = type.includes("css")
    ? [...text.matchAll(/url\(\s*["']?([^\s)'"]+)["']?\s*\)/g)].map((m) => m[1]!)
    : [...text.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\bexport\s*[^;]*?\bfrom\s*)["']([^"']+)["']/g)].map((m) => m[1]!);
  return [...new Set(paths.filter((path) => /^(?:https?:|\/|\.)/.test(path)).map((path) => canonical(new URL(path, base).href)))];
}

export function localize(text: string, entries: Fixture[], base?: string, type = ""): string {
  const paths = new Map(entries.map((entry) => [canonical(entry.url), `/__fixtures/${entry.file}`]));
  if (base) {
    for (const url of dependencies(text, base, type)) assert.ok(paths.has(url), `missing dependency fixture: ${url}`);
    // Normalize URL encoding (esm.sh emits literal ^ in version ranges).
    text = text.replace(/(["'])(\/[^"']+)\1/g, (original, quote: string, specifier: string) => {
      const target = paths.get(canonical(new URL(specifier, base).href));
      return target ? `${quote}${target}${quote}` : original;
    });
  }
  for (const [url, path] of [...paths].sort((a, b) => b[0].length - a[0].length)) {
    text = text.replaceAll(url, path).replaceAll(url.replaceAll("&", "&amp;"), path);
  }
  return text;
}

async function download() {
  const entries = await manifest();
  for (const entry of entries) {
    const response = await fetch(entry.url, { headers: { "User-Agent": "KinquiriaUIFixtures/1.0" } });
    assert.ok(response.ok, `${entry.url}: ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    assert.equal(sha256(bytes), entry.sha256, `upstream changed: ${entry.url}`);
    await writeFile(new URL(entry.file, fixtureDir), bytes);
  }
  await verifyFixtures();
  console.log(`Verified ${entries.length} fixtures`);
}

// Initial capture is intentionally separate from re-download: checksum changes require review.
async function capture() {
  const mockups = `${root}docs/design/mockups/`;
  const urls = new Set<string>();
  for (const name of await readdir(mockups)) {
    if (!/\.(html|js)$/.test(name)) continue;
    const text = await readFile(`${mockups}${name}`, "utf8");
    for (const m of text.matchAll(/https:\/\/(?:esm\.sh|cdn\.jsdelivr\.net|fonts\.googleapis\.com)[^"'<>\s]+/g)) urls.add(m[0].replaceAll("&amp;", "&"));
  }
  const entries: Fixture[] = [];
  for (const url of urls) {
    const response = await fetch(url, { headers: { "User-Agent": "KinquiriaUIFixtures/1.0" } });
    assert.ok(response.ok, `${url}: ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    const type = response.headers.get("content-type") ?? "application/octet-stream";
    const file = fixturePath(url);
    entries.push({ url, file, sha256: sha256(bytes), type });
    await writeFile(new URL(file, fixtureDir), bytes);
    if (/javascript|css/.test(type)) {
      for (const dependency of dependencies(new TextDecoder().decode(bytes), url, type)) urls.add(dependency);
    }
  }
  entries.sort((a, b) => a.url.localeCompare(b.url));
  await writeFile(new URL("manifest.json", fixtureDir), `${JSON.stringify(entries, null, 2)}\n`);
  console.log(`Captured ${entries.length} fixtures`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--capture")) await capture();
  else if (process.argv.includes("--download")) await download();
  else console.log(`Verified ${(await verifyFixtures()).length} fixtures`);
}

/** A project folder as ADR-0067 d.2 defines it: the descriptor sits in the application's hidden folder. */
export function makeProjectFolder(path: string, title: string = basename(path)): string {
  mkdirSync(join(path, ".kinquiria"), { recursive: true });
  writeFileSync(
    join(path, ".kinquiria", "project.yaml"),
    `schema: kinquiria.project/1\nproject:\n  id: ${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-0001\n  title: ${title}\n`,
  );
  return path;
}
