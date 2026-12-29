/**
 * Runs lines on a computer reached by `ssh` (ADR-0108, decision 15). A line goes on with nobody connected; all that is known
 * of it is in a folder of the application there: what it printed, its process and with what it ended.
 */
import { refusal } from "../errors.js";
import { quoted } from "../far-script.js";
import type { RemoteShell } from "../remote-shell.js";
import { answerOf } from "../ssh-asks.js";
import type { BatchQueue, JobThere, LineThere, PlaceRuns, RunSaid } from "./place-runs.js";

/** A path as a person writes it in a line. */
export const word = (text: string): string =>
  /^[\w@%+=:,./-]+$/.test(text) && !text.startsWith("-")
    ? text
    : quoted(text.startsWith("-") ? `./${text}` : text);

const PROGRAMS: readonly (readonly [RegExp, string])[] = [
  [/\.(sh|bash)$/i, "bash"],
  [/\.py$/i, "python3"],
  [/\.r$/i, "Rscript"],
  [/\.jl$/i, "julia"],
];

const MOST_PRINTED = 64 * 1024;
/** What is said of each thing is one line: what a program printed is anything, so it comes in letters that end none. */
export const TELL = `file() { [ -r "$3" ] || { echo "file $1 $2 - $3"; return; }; echo "file $1 $2 $(tail -c ${MOST_PRINTED} "$3" | base64 | tr -d '\\n') $3"; }
born() { sed 's/.*) //; /^Z/d' "/proc/$1/stat" 2>/dev/null | cut -d' ' -f20; }
boot=$(cat /proc/sys/kernel/random/boot_id) here=$(uname -n)
how() {
  how=none; pid=; read -r pid began on where at 2>/dev/null < "$1/process" || return
  if [ -s "$1/ended" ]; then how=ended
  elif [ "$where" != "$here" ]; then how=away
  elif [ "$on" != "$boot" ]; then how=restarted
  elif [ -n "$began" ] && [ "$(born "$pid")" = "$began" ]; then how=alive
  # It writes how it ended before it goes: it may have done both since the first look.
  elif [ -s "$1/ended" ]; then how=ended
  else how=gone; fi
}
line() {
  how "$2"; stop=no; [ -e "$2/stopped" ] && stop=yes; before=no; [ -e "$2/before" ] && before=yes
  echo "line $1 $how $(($(date +%s) - \${at:-0})) $stop $before $(cat "$2/ended" 2>/dev/null)"
  file "$1" out "$2/out"
}
`;

const keepOf = ({ keep }: LineThere): string => {
  if (!/^\/[^\0\n\r]*\/runs\/[\w-]+$/.test(keep)) throw new Error("not the folder of a run");
  return quoted(keep);
};

function readLine(words: readonly string[]): RunSaid {
  const [how, passed = "", stopped, before, code, took] = words;
  const seconds = Math.max(0, Number(passed) || 0);
  switch (how) {
    // On another of the computers that answer to the same name: nothing says that it ended.
    case "alive":
    case "away":
      return { state: "running", seconds };
    case "ended": {
      const exitCode = Number(code);
      const said = { seconds: Number(took) || 0, ...(exitCode === 0 ? {} : { exitCode }) };
      if (stopped === "yes") return { state: "stopped", why: "cancelled", ...said };
      return exitCode === 0
        ? { state: "finished", ...said }
        : { state: "failed", why: before === "yes" ? "before" : "script", ...said };
    }
    case "restarted":
      return { state: "failed", why: "node" };
    case "gone":
      return stopped === "yes" ? { state: "stopped", why: "cancelled" } : { state: "lost" };
    default:
      return {};
  }
}

export function runsBySsh(shell: RemoteShell, queue?: BatchQueue): PlaceRuns {
  async function said(
    name: string,
    script: string,
    lines: readonly LineThere[],
    jobs: readonly JobThere[],
    signal: AbortSignal,
  ): Promise<Map<string, RunSaid>> {
    const parts = await answerOf(shell, name, script, signal);
    const all = parts.get("run") ?? [];
    // With a queue that does not answer, nothing is known: that is not that a job ended.
    if (all.includes("silent")) throw refusal("rejected", "{name} does not answer.", { name });
    const found = new Map<string, RunSaid>(jobs.length > 0 ? queue?.read(jobs, all) : []);
    for (const { id } of [...lines, ...jobs]) {
      const own = all.find((line) => line.startsWith(`line ${id} `));
      let one: RunSaid =
        found.get(id) ?? (own === undefined ? {} : readLine(own.split(" ").slice(2)));
      for (const line of all) {
        const [, of, kind, text = "", path = ""] =
          /^file (\S+) (out|err) (\S*) (.*)$/.exec(line) ?? [];
        if (of !== id) continue;
        const printed = text === "-" ? "" : Buffer.from(text, "base64").toString("utf8");
        one =
          kind === "out"
            ? { ...one, printed, ...(own === undefined ? { out: path } : {}) }
            : { ...one, errors: printed, err: path };
      }
      found.set(id, one);
    }
    return found;
  }
  const begin = "echo @@kinquiria\necho @@run\n";
  return {
    lineOf(path, text) {
      const given = queue?.lineOf(path, text);
      if (given !== undefined) return given;
      const program = PROGRAMS.find(([names]) => names.test(path))?.[1];
      return program === undefined ? undefined : `${program} ${word(path)}`;
    },
    numbersIn: (printed) => queue?.numbersIn(printed) ?? [],
    async start(name, run, signal) {
      const keep = keepOf(run);
      // As in a terminal of there, so that \`module\` and what the person has set up are there.
      const runs = `cd ${quoted(run.folder)} || exit 1
${run.before
  .map(
    (part) =>
      `{\n${part}\n}\ncode=$?\nif [ $code -ne 0 ]; then touch ${keep}/before; exit $code; fi\n`,
  )
  .join("")}${run.line.replaceAll("\r", "")}
`;
      const watch = `cd ${keep} || exit 1
born() { sed 's/.*) //' "/proc/$1/stat" | cut -d' ' -f20; }
from=$(date +%s)
echo "$$ $(born $$) $(cat /proc/sys/kernel/random/boot_id) $(uname -n) $from" > process.new && mv process.new process
bash -l run.sh
code=$?
echo "$code $(($(date +%s) - from))" > ended.new && mv ended.new ended
`;
      // Half a minute for the numbers of a queue: the connection itself is given one minute in all.
      const waits = queue?.takes(run.line) === true ? 150 : 10;
      const script = `${TELL}${begin}mkdir -p ${keep} && printf %s ${quoted(runs)} > ${keep}/run.sh && printf %s ${quoted(watch)} > ${keep}/watch.sh || exit 1
setsid nohup bash ${keep}/watch.sh > ${keep}/out 2>&1 < /dev/null &
tries=0
while [ ! -s ${keep}/ended ] && [ $tries -lt ${waits} ]; do sleep 0.2; tries=$((tries + 1)); done
line ${run.id} ${keep}
`;
      return (await said(name, script, [run], [], signal)).get(run.id) ?? {};
    },
    ask: (name, lines, jobs, signal) =>
      said(
        name,
        `${TELL}${begin}${lines.map((one) => `line ${one.id} ${keepOf(one)}\n`).join("")}${jobs.length > 0 ? (queue?.ask(jobs) ?? "") : ""}\n`,
        lines,
        jobs,
        signal,
      ),
    async stop(name, run, signal) {
      const script =
        "number" in run
          ? (queue?.stop(run) ?? "")
          : `how ${keepOf(run)}
if [ "$how" = alive ]; then
  touch ${keepOf(run)}/stopped
  all() { cat /proc/[0-9]*/stat 2>/dev/null | awk -v s="$pid" '{ id = $1; sub(/.*\\) /, ""); if ($4 == s && $1 != "Z" && id != s) print id }'; }
  kill $(all) 2>/dev/null
  tries=0
  while [ -n "$(all)" ] && [ $tries -lt 25 ]; do sleep 0.2; tries=$((tries + 1)); done
  [ -n "$(all)" ] && kill -9 $(all) 2>/dev/null
  echo stopped
elif [ "$how" = away ]; then echo "away $where"; fi`;
      const answer =
        (await answerOf(shell, name, `${TELL}${begin}${script}\n`, signal)).get("run") ?? [];
      const away = answer.find((line) => line.startsWith("away "))?.slice(5);
      if (away !== undefined)
        throw refusal(
          "rejected",
          "It runs on {node}, and {name} answered from another one: try it again.",
          {
            node: away,
            name,
          },
        );
      return answer.includes("stopped");
    },
  };
}
