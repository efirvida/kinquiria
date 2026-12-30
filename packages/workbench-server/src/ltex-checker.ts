/**
 * The grammar and spelling checker of the manuscript editor (M8b): one LTeX+ process per project server, run offline over
 * stdio, asked to check the text a manuscript has now (saved or not).
 *
 * Lifecycle
 * - Lazy. Nothing is started at project open (LTeX+ holds about 900 MB resident). The first `check` starts it, and only when
 *   LTeX+ is installed; with none, a check answers `not_installed` and starts nothing.
 * - Idle. It stops when no manuscript has asked for `LTEX_IDLE_MINUTES`, and at `close()` (project and server close). The
 *   process is the launcher's `exec`ed Java, so killing the child ends the Java; `close()` waits for it to be gone.
 * - Crash. A process that ends by itself is reported (`unavailable`, with the reason) and started again by the next check, at
 *   most `LTEX_MAX_RESTARTS` times in a row; a check that succeeds resets the count. A start that fails or takes longer than
 *   `startTimeoutMs` counts as a crash.
 * - No shell, and an environment of its own (`checkerEnvironment`): the paths it needs and none of the server's secrets or
 *   proxies. LTeX+ needs no network (the models and dictionaries are in its release), so it is given none to ask for:
 *   `languageToolHttpServerUri` is empty.
 *
 * Protocol (`lsp.ts`): `initialize`, then the configuration (language, project dictionary, ignored rules, the LaTeX commands
 * of this application) which LTeX+ pulls with `workspace/configuration` and is also pushed with `didChangeConfiguration`.
 * `checkFrequency` is `manual`, so a document is checked only when asked: `didOpen` / `didChange` give it the text,
 * `_ltex.checkDocument` checks it, and the diagnostics the server publishes before that command answers are the answer.
 * The replacements come from `codeAction` requests, one per finding. Nothing is applied on the server.
 *
 * Checks run one at a time (one server process). A newer check of the same file supersedes an older one: the older caller
 * is answered `superseded` at once, and its work is not waited for by the newer caller's answer beyond the server finishing it.
 */
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { GRAMMAR_COMMANDS, GRAMMAR_ENVIRONMENTS } from "@kinquiria/formats";
import { onlyOf } from "./environment-of.js";
import { type GrammarStore, ignoredHere } from "./grammar-store.js";
import { createLanguageSession } from "./language-session.js";
import { LspClosed } from "./lsp.js";
import { lineStarts, offsetOf, type Position } from "./text-places.js";

/** Minutes without a check after which the process is stopped. */
export const LTEX_IDLE_MINUTES = 10;
/** Restarts after a crash, in a row; a check that succeeds starts the count again. */
export const LTEX_MAX_RESTARTS = 3;
/** The documents the server keeps open at once; the least recently checked is closed. */
export const LTEX_MAX_OPEN_DOCUMENTS = 8;
/** The time one check spends asking for replacements after the findings are in, in milliseconds. */
export const SUGGESTION_BUDGET_MS = 8000;
/** The longest text one check takes, in characters: LTeX+ spends about a second per few thousand, and the editor opens files up to 2 MB. */
export const LTEX_MAX_CHARS = 400_000;
/** The most findings one check returns. */
export const LTEX_MAX_FINDINGS = 1000;

export interface Finding {
  /** UTF-16 offsets into the text that was checked. */
  readonly from: number;
  readonly to: number;
  readonly message: string;
  /** The LanguageTool rule id. */
  readonly rule: string;
  readonly kind: "spelling" | "grammar";
  /** What the checker suggests in place of `from`..`to`, best first. */
  readonly replacements: readonly string[];
  /** For a spelling finding: the word. */
  readonly word?: string;
  /** The line of LTeX+ that hides this rule in this sentence, whatever its formulas and citations are. */
  readonly here?: string;
}

export type CheckResult =
  | {
      readonly state: "checked";
      readonly revision: string;
      readonly language: string;
      readonly findings: readonly Finding[];
    }
  /** LTeX+ is not installed: nothing was started. */
  | { readonly state: "not_installed"; readonly revision: string }
  /** It could not run: it ended or did not start too many times in a row, or this computer cannot start it. */
  | { readonly state: "unavailable"; readonly revision: string; readonly reason: string }
  /** A newer check of the same file replaced this one. */
  | { readonly state: "superseded"; readonly revision: string };

export interface CheckerStatus {
  /** Whether the process is running (or starting) now. */
  readonly running: boolean;
  /** Crashes since the last successful check. */
  readonly crashes: number;
  readonly pid: number | undefined;
}

export interface LtexCheckerOptions {
  readonly projectDir: string;
  readonly store: GrammarStore;
  /** What starts the server: the launcher and its arguments, or `undefined` when LTeX+ is not installed. */
  readonly launch: () => Promise<{ command: string; args: readonly string[] } | undefined>;
  /** The language of the project's manuscripts (a LanguageTool code), read at every check. */
  readonly language: () => string;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly platform?: NodeJS.Platform;
  readonly idleMs?: number;
  readonly maxRestarts?: number;
  readonly startTimeoutMs?: number;
  readonly checkTimeoutMs?: number;
  readonly log?: (line: string) => void;
}

/** What LTeX+ is run with: the paths it needs and nothing else (no tokens, no proxies, no `JAVA_TOOL_OPTIONS` of ours). */
export function checkerEnvironment(
  env: Readonly<Record<string, string | undefined>>,
  platform: NodeJS.Platform = process.platform,
): Record<string, string> {
  const keep =
    platform === "win32"
      ? ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "USERPROFILE", "TEMP", "TMP", "ComSpec"]
      : ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL"];
  const out = onlyOf(env, keep);
  out.LANG ??= "C.UTF-8";
  // Headless Java in UTF-8; the proxies of the desktop are not used.
  out.JAVA_OPTS =
    "-Djava.awt.headless=true -Dfile.encoding=UTF-8 -Djava.net.useSystemProxies=false";
  return out;
}

interface Diagnostic {
  readonly range: { readonly start: Position; readonly end: Position };
  readonly message: string;
  readonly code?: string | number;
}
interface CodeAction {
  readonly title: string;
  readonly kind?: string;
  readonly diagnostics?: readonly Diagnostic[];
  readonly edit?: {
    readonly documentChanges?: readonly {
      readonly edits?: readonly { readonly newText: string }[];
    }[];
    readonly changes?: Record<string, readonly { readonly newText: string }[]>;
  };
  /** What hides the finding: language code -> the lines LTeX+ keeps for it. */
  readonly command?: {
    readonly arguments?: readonly { readonly falsePositives?: Record<string, readonly string[]> }[];
  };
}

const SPELLING = /(MORFOLOGIK|HUNSPELL|SPELLER|SPELLING|_SPELL)/i;
const keyOf = (d: Diagnostic) =>
  `${String(d.code)}:${d.range.start.line}:${d.range.start.character}:${d.range.end.line}:${d.range.end.character}`;

/** The findings of a published diagnostics list, with the replacements the code actions offered for each. */
export function findingsOf(
  text: string,
  diagnostics: readonly Diagnostic[],
  actions: readonly CodeAction[],
): Finding[] {
  const starts = lineStarts(text);
  const suggestions = new Map<string, string[]>();
  const hides = new Map<string, string>();
  for (const action of actions) {
    const lines = action.command?.arguments?.[0]?.falsePositives;
    if (lines !== undefined) {
      // It is about the diagnostic it names, or about the only one it was asked for.
      const of = action.diagnostics?.[0];
      const line = Object.values(lines)[0]?.[0];
      if (of !== undefined && line !== undefined) hides.set(keyOf(of), line);
      continue;
    }
    if (!action.kind?.includes("acceptSuggestions")) continue;
    const diagnostic = action.diagnostics?.[0];
    const replacement =
      action.edit?.documentChanges?.[0]?.edits?.[0]?.newText ??
      Object.values(action.edit?.changes ?? {})[0]?.[0]?.newText;
    if (diagnostic === undefined || replacement === undefined) continue;
    const list = suggestions.get(keyOf(diagnostic)) ?? [];
    if (!list.includes(replacement) && list.length < 8) list.push(replacement);
    suggestions.set(keyOf(diagnostic), list);
  }
  const findings: Finding[] = [];
  for (const diagnostic of diagnostics.slice(0, LTEX_MAX_FINDINGS)) {
    const from = offsetOf(text, starts, diagnostic.range.start);
    const to = Math.max(from, offsetOf(text, starts, diagnostic.range.end));
    const rule = String(diagnostic.code ?? "");
    const kind = SPELLING.test(rule) ? "spelling" : "grammar";
    const here = hides.get(keyOf(diagnostic));
    findings.push({
      from,
      to,
      message: diagnostic.message,
      rule,
      kind,
      replacements: suggestions.get(keyOf(diagnostic)) ?? [],
      ...(kind === "spelling" ? { word: text.slice(from, to) } : {}),
      ...(here === undefined ? {} : { here }),
    });
  }
  return findings;
}

interface Job {
  readonly path: string;
  readonly text: string;
  readonly revision: string;
  state: "queued" | "running" | "done";
  /** Answers the caller, once. */
  done(result: CheckResult): void;
}

export function createLtexChecker(options: LtexCheckerOptions) {
  const checkTimeoutMs = options.checkTimeoutMs ?? 120_000;
  const platform = options.platform ?? process.platform;
  let chain: Promise<void> = Promise.resolve();
  const jobs = new Map<string, Job>();

  const configuration = () => {
    const language = options.language();
    const { words, rules, here } = options.store.forLanguage(language);
    return {
      enabled: ["latex"],
      language,
      dictionary: { [language]: [...words] },
      disabledRules: { [language]: [...rules] },
      hiddenFalsePositives: { [language]: [...here] },
      latex: { commands: { ...GRAMMAR_COMMANDS }, environments: { ...GRAMMAR_ENVIRONMENTS } },
      // Checked when asked, never on its own: one check per request, and the answer is the one the caller waits for.
      checkFrequency: "manual",
      additionalRules: { enablePickyRules: false },
      // No LanguageTool server and no account: the checker runs inside the process.
      languageToolHttpServerUri: "",
      languageToolOrg: { username: "", apiKey: "" },
    };
  };
  /** The diagnostics lists published for the file being checked, since its check began. */
  let collecting: { uri: string; lists: Diagnostic[][] } | undefined;
  const session = createLanguageSession({
    label: "LTeX+",
    id: "ltex",
    languageId: "latex",
    async launch() {
      const found = await options.launch();
      if (found === undefined) return undefined;
      if (platform === "win32" && /\.(bat|cmd)$/i.test(found.command))
        return { refused: "LTeX+ is not started on Windows yet: its launcher is a batch file." };
      return {
        ...found,
        env: checkerEnvironment(options.env ?? process.env, platform),
        cwd: tmpdir(),
      };
    },
    capabilities: {
      workspace: { configuration: true, didChangeConfiguration: {} },
      textDocument: {
        publishDiagnostics: {},
        codeAction: {
          codeActionLiteralSupport: { codeActionKind: { valueSet: ["quickfix"] } },
        },
      },
    },
    started: () => pushConfiguration(),
    onNotification(method, params) {
      if (method !== "textDocument/publishDiagnostics" || collecting === undefined) return;
      const p = params as { uri?: string; diagnostics?: Diagnostic[] };
      if (p.uri === collecting.uri && Array.isArray(p.diagnostics))
        collecting.lists.push(p.diagnostics);
    },
    onServerRequest(method, params) {
      if (method !== "workspace/configuration") return null;
      const items = (params as { items?: { section?: string }[] }).items ?? [];
      return items.map((item) => (item.section === "ltex" ? configuration() : null));
    },
    busy: () => jobs.size > 0,
    maxOpen: LTEX_MAX_OPEN_DOCUMENTS,
    idleMs: options.idleMs ?? LTEX_IDLE_MINUTES * 60_000,
    maxRestarts: options.maxRestarts ?? LTEX_MAX_RESTARTS,
    startTimeoutMs: options.startTimeoutMs ?? 120_000,
    ...(options.log === undefined ? {} : { log: options.log }),
  });
  const pushConfiguration = () =>
    session.notify("workspace/didChangeConfiguration", { settings: { ltex: configuration() } });

  async function run(job: Job): Promise<CheckResult> {
    const base = { revision: job.revision };
    for (;;) {
      const client = await session.ensure();
      if ("state" in client) return { ...client, ...base };
      const uri = pathToFileURL(join(options.projectDir, job.path)).href;
      try {
        session.sync(uri, job.text);
        const lists: Diagnostic[][] = [];
        collecting = { uri, lists };
        try {
          await client.request(
            "workspace/executeCommand",
            {
              command: "_ltex.checkDocument",
              arguments: [{ uri, codeLanguageId: "latex", text: job.text }],
            },
            { timeoutMs: checkTimeoutMs },
          );
        } finally {
          collecting = undefined;
        }
        const diagnostics = lists.at(-1) ?? [];
        // LTeX+ offers the replacements of a diagnostic when it is asked about that diagnostic's own range: one request
        // over the whole text answers only for the first sentences. Sixteen at a time, within a time budget; a finding
        // that is not reached has no replacements, and is still a finding.
        const actions: CodeAction[] = [];
        const budgetEnd = Date.now() + SUGGESTION_BUDGET_MS;
        for (let at = 0; at < diagnostics.length && Date.now() < budgetEnd; at += 16) {
          const batch = diagnostics.slice(at, at + 16);
          const answers = await Promise.all(
            batch.map((diagnostic) =>
              client
                .request<CodeAction[] | null>(
                  "textDocument/codeAction",
                  {
                    textDocument: { uri },
                    range: diagnostic.range,
                    context: { diagnostics: [diagnostic], only: ["quickfix"] },
                  },
                  { timeoutMs: 15_000 },
                )
                .catch((error: unknown) => {
                  if (error instanceof LspClosed) throw error;
                  return null;
                }),
            ),
          );
          // An answer about one finding does not always name it.
          for (const [n, answer] of answers.entries())
            for (const action of answer ?? [])
              actions.push({ ...action, diagnostics: action.diagnostics ?? batch.slice(n, n + 1) });
        }
        session.worked();
        return {
          state: "checked",
          ...base,
          language: options.language(),
          findings: findingsOf(job.text, diagnostics, actions),
        };
      } catch (error) {
        const again = await session.failed(error);
        if (again !== true) return { ...again, ...base };
      }
    }
  }

  return {
    /**
     * Checks the text of a manuscript. A newer call for the same `path` answers this one `superseded` (at once if it was
     * still waiting its turn). Never throws: what went wrong is a state of the answer.
     */
    check(input: {
      path: string;
      text: string;
      revision: string;
      /** The person asked for it to be started again after it stopped: the count of crashes begins anew. */
      restart?: boolean;
    }): Promise<CheckResult> {
      if (input.restart === true) session.forgive();
      if (session.isClosed())
        return Promise.resolve({
          state: "unavailable",
          revision: input.revision,
          reason: "The project is closed.",
        });
      if (input.text.length > LTEX_MAX_CHARS)
        return Promise.resolve({
          state: "unavailable",
          revision: input.revision,
          reason: `this text is longer than ${LTEX_MAX_CHARS.toLocaleString("en-US")} characters, which is more than it checks.`,
        });
      session.touch();
      return new Promise<CheckResult>((resolve) => {
        const job: Job = {
          ...input,
          state: "queued",
          done(result) {
            if (job.state === "done") return;
            job.state = "done";
            if (jobs.get(job.path) === job) jobs.delete(job.path);
            resolve(result);
          },
        };
        const earlier = jobs.get(input.path);
        earlier?.done({ state: "superseded", revision: earlier.revision });
        jobs.set(input.path, job);
        chain = chain.then(async () => {
          // Superseded (or closed) while it waited: it never starts.
          if (job.state === "done") return;
          job.state = "running";
          const result = await run(job).catch(
            (): CheckResult => ({
              state: "unavailable",
              revision: job.revision,
              reason: "LTeX+ could not check this text.",
            }),
          );
          job.done(result);
          session.touch();
        });
      });
    },

    /** Adds a word to the project's dictionary and tells the running server. */
    addWord(word: string): { added: boolean; language: string } {
      const language = options.language();
      const { added } = options.store.addWord(language, word);
      pushConfiguration();
      return { added, language };
    },

    words(): { language: string; words: readonly string[] } {
      const language = options.language();
      return { language, words: options.store.forLanguage(language).words };
    },

    /** Takes a word out of the project's dictionary and tells the running server. */
    removeWord(word: string): { removed: boolean; language: string } {
      const language = options.language();
      const { removed } = options.store.removeWord(language, word);
      pushConfiguration();
      return { removed, language };
    },

    /** Stops reporting a rule in this project and tells the running server. */
    ignoreRule(rule: string): { added: boolean; language: string } {
      const language = options.language();
      const { added } = options.store.ignoreRule(language, rule);
      pushConfiguration();
      return { added, language };
    },

    /** Stops reporting a rule in one sentence and tells the running server. */
    ignoreHere(here: string): { added: boolean; language: string } {
      const language = options.language();
      const { added } = options.store.ignoreHere(language, here);
      pushConfiguration();
      return { added, language };
    },

    ignored() {
      const language = options.language();
      const { rules, here } = options.store.forLanguage(language);
      return {
        language,
        rules,
        here: here.flatMap((id) => {
          const read = ignoredHere(id);
          return read === undefined ? [] : [{ id, ...read }];
        }),
      };
    },

    /** Reports again a rule, or the finding of one sentence, and tells the running server. */
    markAgain(ignored: string): { removed: boolean; language: string } {
      const language = options.language();
      const { removed } = options.store.markAgain(language, ignored);
      pushConfiguration();
      return { removed, language };
    },

    /** The language changed or the files of the project's grammar did: the server is told. */
    configurationChanged: pushConfiguration,

    /** Stops the process now (LTeX+ is being removed); the next check starts it again if it is still installed. */
    async stop(): Promise<void> {
      await session.stop();
    },

    status(): CheckerStatus {
      return session.status();
    },

    /** Stops the process and waits for it to be gone; checks that are waiting are answered. */
    async close(): Promise<void> {
      const ended = session.close();
      for (const job of jobs.values())
        job.done({
          state: "unavailable",
          revision: job.revision,
          reason: "The project is closed.",
        });
      jobs.clear();
      await ended;
      await chain.catch(() => undefined);
    },
  };
}
export type LtexChecker = ReturnType<typeof createLtexChecker>;
