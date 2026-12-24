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
import type { GrammarStore } from "./grammar-store.js";
import { type LspClient, LspClosed, startLsp } from "./lsp.js";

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
  const out: Record<string, string> = {};
  for (const key of keep) {
    const value = env[key];
    if (value !== undefined) out[key] = value;
  }
  out.LANG ??= "C.UTF-8";
  // Headless Java in UTF-8; the proxies of the desktop are not used.
  out.JAVA_OPTS =
    "-Djava.awt.headless=true -Dfile.encoding=UTF-8 -Djava.net.useSystemProxies=false";
  return out;
}

interface Position {
  readonly line: number;
  readonly character: number;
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
}

/** The offset of each line's start, by the three line endings of the protocol. */
export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let at = 0; at < text.length; at++) {
    const c = text.charCodeAt(at);
    if (c === 13 && text.charCodeAt(at + 1) === 10) at++;
    if (c === 10 || c === 13) starts.push(at + 1);
  }
  return starts;
}

export const offsetOf = (text: string, starts: readonly number[], at: Position): number => {
  const start = starts[Math.min(at.line, starts.length - 1)] ?? 0;
  const next = starts[at.line + 1] ?? text.length + 1;
  return Math.min(start + at.character, Math.max(start, next - 1), text.length);
};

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
  for (const action of actions) {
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
    findings.push({
      from,
      to,
      message: diagnostic.message,
      rule,
      kind,
      replacements: suggestions.get(keyOf(diagnostic)) ?? [],
      ...(kind === "spelling" ? { word: text.slice(from, to) } : {}),
    });
  }
  return findings;
}

interface Session {
  readonly client: LspClient;
  readonly ready: Promise<void>;
  readonly documents: Map<string, { version: number; text: string }>;
  /** The diagnostics lists published for the file being checked, since its check began. */
  collecting: { uri: string; lists: Diagnostic[][] } | undefined;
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
  const idleMs = options.idleMs ?? LTEX_IDLE_MINUTES * 60_000;
  const maxRestarts = options.maxRestarts ?? LTEX_MAX_RESTARTS;
  const startTimeoutMs = options.startTimeoutMs ?? 120_000;
  const checkTimeoutMs = options.checkTimeoutMs ?? 120_000;
  const platform = options.platform ?? process.platform;
  const log = options.log ?? (() => undefined);
  let session: Session | undefined;
  let starting: Promise<Session | { failed: string }> | undefined;
  /** The process of a start that is not ready yet, so that `close` can end it. */
  let booting: LspClient | undefined;
  let crashes = 0;
  let closed = false;
  let idleTimer: NodeJS.Timeout | undefined;
  let chain: Promise<void> = Promise.resolve();
  const jobs = new Map<string, Job>();

  const configuration = () => {
    const language = options.language();
    const { words, rules } = options.store.forLanguage(language);
    return {
      enabled: ["latex"],
      language,
      dictionary: { [language]: [...words] },
      disabledRules: { [language]: [...rules] },
      latex: { commands: { ...GRAMMAR_COMMANDS }, environments: { ...GRAMMAR_ENVIRONMENTS } },
      // Checked when asked, never on its own: one check per request, and the answer is the one the caller waits for.
      checkFrequency: "manual",
      additionalRules: { enablePickyRules: false },
      // No LanguageTool server and no account: the checker runs inside the process.
      languageToolHttpServerUri: "",
      languageToolOrg: { username: "", apiKey: "" },
    };
  };
  const pushConfiguration = () => {
    session?.client.notify("workspace/didChangeConfiguration", {
      settings: { ltex: configuration() },
    });
  };

  const stopSession = async (): Promise<void> => {
    const current = session;
    session = undefined;
    starting = undefined;
    if (current) await current.client.close().catch(() => undefined);
  };

  const armIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    if (closed) return;
    idleTimer = setTimeout(() => {
      idleTimer = undefined;
      // Never while a check is queued or running: the next touch re-arms it.
      if (jobs.size > 0) return armIdle();
      log("ltex: idle, stopping");
      void stopSession();
    }, idleMs);
    idleTimer.unref();
  };

  async function start(): Promise<Session | { failed: string }> {
    const found = await options.launch();
    if (found === undefined) return { failed: "not_installed" };
    if (platform === "win32" && /\.(bat|cmd)$/i.test(found.command))
      return { failed: "LTeX+ is not started on Windows yet: its launcher is a batch file." };
    const documents = new Map<string, { version: number; text: string }>();
    let created: Session | undefined;
    const client = startLsp({
      command: found.command,
      args: found.args,
      env: checkerEnvironment(options.env ?? process.env, platform),
      cwd: tmpdir(),
      onNotification(method, params) {
        if (method !== "textDocument/publishDiagnostics" || !created?.collecting) return;
        const p = params as { uri?: string; diagnostics?: Diagnostic[] };
        if (p.uri === created.collecting.uri && Array.isArray(p.diagnostics))
          created.collecting.lists.push(p.diagnostics);
      },
      onStderr: (line) => log(`ltex: ${line}`),
      onServerRequest(method, params) {
        if (method === "workspace/configuration") {
          const items = (params as { items?: { section?: string }[] }).items ?? [];
          return items.map((item) => (item.section === "ltex" ? configuration() : null));
        }
        return null;
      },
      onExit({ code, signal, asked }) {
        if (created && session === created) session = undefined;
        if (!asked && !closed) {
          crashes++;
          log(`ltex: ended by itself (${signal ?? code}), crash ${crashes} of ${maxRestarts}`);
        }
      },
    });
    const ready = (async () => {
      const timeout = new Promise<never>((_, reject) => {
        const timer = setTimeout(
          () => reject(new Error("LTeX+ did not start in time.")),
          startTimeoutMs,
        );
        timer.unref();
        void client.exited.then(() => clearTimeout(timer));
      });
      await Promise.race([
        (async () => {
          await client.request("initialize", {
            processId: process.pid,
            // No workspace: LTeX+ looks through a workspace folder it is given (a project holds libraries, PDFs and kernels, and the
            // start took 45 s over one), and everything it needs is pushed as configuration.
            rootUri: null,
            capabilities: {
              workspace: { configuration: true, didChangeConfiguration: {} },
              textDocument: {
                publishDiagnostics: {},
                codeAction: {
                  codeActionLiteralSupport: { codeActionKind: { valueSet: ["quickfix"] } },
                },
              },
            },
            workspaceFolders: null,
          });
          client.notify("initialized", {});
          client.notify("workspace/didChangeConfiguration", {
            settings: { ltex: configuration() },
          });
        })(),
        timeout,
      ]);
    })();
    created = { client, ready, documents, collecting: undefined };
    booting = client;
    try {
      await ready;
      booting = undefined;
    } catch (error) {
      booting = undefined;
      client.kill();
      await client.exited;
      // An end by itself already counted; a start that only timed out or was refused counts here.
      if (!(error instanceof LspClosed)) crashes++;
      return {
        failed: error instanceof Error ? error.message : "LTeX+ could not start.",
      };
    }
    session = created;
    log(`ltex: started, pid ${client.pid}`);
    return created;
  }

  async function ensure(): Promise<Session | { failed: string }> {
    if (session) return session;
    if (crashes > maxRestarts)
      return {
        failed: `LTeX+ ended unexpectedly ${crashes} times in a row.`,
      };
    starting ??= start().finally(() => {
      starting = undefined;
    });
    return starting;
  }

  /** Gives the server the text of `uri` (opened at the first, changed after) and closes the least recently used when too many are open. */
  function sync(current: Session, uri: string, text: string): void {
    const known = current.documents.get(uri);
    if (known?.text === text) {
      // Most recently used goes last.
      current.documents.delete(uri);
      current.documents.set(uri, known);
      return;
    }
    if (known === undefined) {
      current.documents.set(uri, { version: 1, text });
      current.client.notify("textDocument/didOpen", {
        textDocument: { uri, languageId: "latex", version: 1, text },
      });
      while (current.documents.size > LTEX_MAX_OPEN_DOCUMENTS) {
        const oldest = current.documents.keys().next().value as string;
        current.documents.delete(oldest);
        current.client.notify("textDocument/didClose", { textDocument: { uri: oldest } });
      }
      return;
    }
    const version = known.version + 1;
    current.documents.delete(uri);
    current.documents.set(uri, { version, text });
    current.client.notify("textDocument/didChange", {
      textDocument: { uri, version },
      contentChanges: [{ text }],
    });
  }

  async function run(job: Job): Promise<CheckResult> {
    const base = { revision: job.revision };
    for (;;) {
      const got = await ensure();
      if ("failed" in got)
        return got.failed === "not_installed"
          ? { state: "not_installed", ...base }
          : { state: "unavailable", reason: got.failed, ...base };
      const uri = pathToFileURL(join(options.projectDir, job.path)).href;
      try {
        sync(got, uri, job.text);
        const collecting = { uri, lists: [] as Diagnostic[][] };
        got.collecting = collecting;
        try {
          await got.client.request(
            "workspace/executeCommand",
            {
              command: "_ltex.checkDocument",
              arguments: [{ uri, codeLanguageId: "latex", text: job.text }],
            },
            { timeoutMs: checkTimeoutMs },
          );
        } finally {
          got.collecting = undefined;
        }
        const diagnostics = collecting.lists.at(-1) ?? [];
        // LTeX+ offers the replacements of a diagnostic when it is asked about that diagnostic's own range: one request
        // over the whole text answers only for the first sentences. Sixteen at a time, within a time budget; a finding
        // that is not reached has no replacements, and is still a finding.
        const actions: CodeAction[] = [];
        const budgetEnd = Date.now() + SUGGESTION_BUDGET_MS;
        for (let at = 0; at < diagnostics.length && Date.now() < budgetEnd; at += 16) {
          const batch = diagnostics.slice(at, at + 16);
          const answers = await Promise.all(
            batch.map((diagnostic) =>
              got.client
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
          for (const answer of answers) actions.push(...(answer ?? []));
        }
        crashes = 0;
        return {
          state: "checked",
          ...base,
          language: options.language(),
          findings: findingsOf(job.text, diagnostics, actions),
        };
      } catch (error) {
        if (error instanceof LspClosed && !closed && crashes <= maxRestarts) continue;
        await stopSession();
        if (!(error instanceof LspClosed)) crashes++;
        const reason =
          error instanceof LspClosed
            ? `LTeX+ ended unexpectedly ${crashes} times in a row.`
            : "LTeX+ did not answer in time and was stopped.";
        return { state: "unavailable", reason, ...base };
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
      if (input.restart === true) crashes = 0;
      if (closed)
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
      armIdle();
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
          armIdle();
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

    /** The language changed or the files of the project's grammar did: the server is told. */
    configurationChanged: pushConfiguration,

    /** Stops the process now (LTeX+ is being removed); the next check starts it again if it is still installed. */
    async stop(): Promise<void> {
      await stopSession();
    },

    status(): CheckerStatus {
      return {
        running: session !== undefined || starting !== undefined,
        crashes,
        pid: session?.client.pid,
      };
    },

    /** Stops the process and waits for it to be gone; checks that are waiting are answered. */
    async close(): Promise<void> {
      closed = true;
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = undefined;
      for (const job of jobs.values())
        job.done({
          state: "unavailable",
          revision: job.revision,
          reason: "The project is closed.",
        });
      jobs.clear();
      // A start in flight ends too.
      booting?.kill();
      const pending = starting;
      if (pending) await pending.catch(() => undefined);
      await stopSession();
      await chain.catch(() => undefined);
    },
  };
}
export type LtexChecker = ReturnType<typeof createLtexChecker>;
