// Per publisher profile (ADR-0070): which works of a library it matches, and what each of its full-text addresses
// answers today (status, content type, what the bytes are). Prints which profiles would get `verified` today.
// Not part of `pnpm test`: it needs a network. It sends plain requests, with the client's own identity, one at a time
// and spaced by the profile's `minIntervalMs`; it never solves, waits out or goes around a check, a login or a
// paywall: an address that answers one is reported as that, and is not tried again.
//
//   node tests/live/publisher-profiles.mjs <library root> [--project <dir>] [--app-data <dir>] [--per-profile 3]
//
// It edits nothing. To set `verified`, put the printed date in the profile's file by hand.
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const load = (pkg) => import(pathToFileURL(join(repo, "packages", pkg, "dist", "index.js")).href);
const { loadPublisherProfiles, profileFolders } = await load("harness");
const { fullTextAddresses, matchProfile, profileOwnsHost, readLandingPage } = await load("discovery");
const { loadCatalogState } = await load("library");

const args = process.argv.slice(2);
const flag = (name) => {
  const at = args.indexOf(name);
  return at === -1 ? undefined : args[at + 1];
};
const root = args.find((arg, at) => !arg.startsWith("--") && (at === 0 || !args[at - 1].startsWith("--")));
if (root === undefined) {
  console.error("usage: node tests/live/publisher-profiles.mjs <library root> [--project <dir>] [--app-data <dir>] [--per-profile N]");
  process.exit(2);
}
const perProfile = Number(flag("--per-profile") ?? 3);
const projectDir = flag("--project");
const appData = flag("--app-data");

const loaded = loadPublisherProfiles(
  profileFolders({ ...(appData ? { appData: resolve(appData) } : {}), ...(projectDir ? { projectDir: resolve(projectDir) } : {}) }),
);
for (const problem of loaded.problems) console.warn(`ignored ${problem.path}: ${problem.reason}`);

const { state } = loadCatalogState(resolve(root));
const works = state.sources
  .map((source) => ({
    id: source.id,
    title: source.title,
    doi: source.externalIds.find((id) => id.scheme === "doi")?.value,
  }))
  .filter((work) => work.doi !== undefined);

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
const lastAt = new Map();
/** One plain request, spaced by the profile's interval; the first bytes are read, the rest dropped. */
async function ask(profile, url) {
  if (profile.minIntervalMs && profileOwnsHost(profile, new URL(url).host)) {
    const wait = (lastAt.get(profile.id) ?? 0) + profile.minIntervalMs - Date.now();
    if (wait > 0) await sleep(wait);
  }
  lastAt.set(profile.id, Date.now());
  try {
    const response = await fetch(url, {
      redirect: "follow",
      headers: { accept: "application/pdf,application/xml;q=0.9,*/*;q=0.8" },
      signal: AbortSignal.timeout(profile.timeoutMs ?? 30_000),
    });
    const bytes = Buffer.from(await response.arrayBuffer());
    const head = bytes.subarray(0, 8).toString("latin1");
    const text = head.startsWith("%PDF-") ? "" : bytes.subarray(0, 200_000).toString("utf8");
    const check = response.headers.get("cf-mitigated") === "challenge" ? "an anti-bot check (Cloudflare)" : text ? readLandingPage(text, response.url).blocked : undefined;
    const kind = head.startsWith("%PDF-") ? "pdf" : check !== undefined ? "check" : response.status === 401 || response.status === 403 ? "refused" : /^\s*(<\?xml|<article)/i.test(text) ? "jats" : "other";
    return { status: response.status, type: response.headers.get("content-type") ?? "", kind, url: response.url, ...(check ? { check } : {}) };
  } catch (error) {
    return { status: 0, type: "", kind: "error", url, error: String(error.message ?? error) };
  }
}

const today = new Date().toISOString().slice(0, 10);
let anyVerifiable = false;
for (const profile of loaded.profiles) {
  const matched = works.filter((work) => matchProfile([profile], { doi: work.doi }) !== undefined);
  console.log(`\n${profile.id} (${profile.origin}, v${profile.version}, verified ${profile.verified ?? "never"}): ${matched.length} work(s) match`);
  const results = [];
  for (const work of matched.slice(0, perProfile)) {
    // The landing page's final address gives the ids some templates need; the DOI resolver is asked plainly.
    const landing = (await ask(profile, `https://doi.org/${work.doi}`)).url;
    const addresses = fullTextAddresses(profile, { doi: work.doi, landingUrl: landing });
    console.log(`  ${work.doi}  ${work.title ?? ""}\n    landing ${landing}`);
    if ((profile.fullText ?? []).length === 0) console.log("    no fullText template: the page's own citation_pdf_url is used");
    for (const address of addresses) {
      const answer = await ask(profile, address.url);
      results.push({ ...answer, expect: address.expect });
      console.log(`    ${address.url}\n      -> HTTP ${answer.status} ${answer.type} [${answer.kind}${answer.check ? `: ${answer.check}` : ""}${answer.error ? `: ${answer.error}` : ""}]`);
    }
  }
  if (!profile.fullText?.length) {
    console.log("  verdict: nothing to verify (no fullText addresses)");
    continue;
  }
  const answered = results.filter((r) => r.kind === "pdf" || r.kind === "jats");
  const broken = results.filter((r) => r.status === 404 || r.status >= 500 || r.kind === "error" || r.kind === "other");
  const needsPerson = results.filter((r) => r.kind === "check" || r.kind === "refused");
  if (results.length === 0) console.log("  verdict: no work of this library matches; add one, or test it by hand");
  else if (answered.length > 0 && broken.length === 0 && needsPerson.length === 0) {
    anyVerifiable = true;
    console.log(`  verdict: WOULD GET verified today -> set \`verified: "${today}"\` in its file`);
  } else if (needsPerson.length > 0 && broken.length === 0)
    console.log("  verdict: not verifiable by plain requests: the site shows a check or refuses; confirm it in the app after passing the check yourself");
  else console.log("  verdict: NOT verified: some addresses do not answer a full text (404, error or not a PDF); report, do not drop silently");
}
console.log(anyVerifiable ? "\nSome profiles would get `verified` today." : "\nNo profile would get `verified` today.");
