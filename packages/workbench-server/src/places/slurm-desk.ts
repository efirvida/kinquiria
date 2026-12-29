/** The jobs of an account in Slurm, for the person (ADR-0108, decisions 18 and 19). Nothing here names more than one job. */

import { timeOf } from "../batch-time.js";
import { quoted } from "../far-script.js";
import { whyOf } from "../slurm.js";
import type { JobAct, NamedJob, QueueDesk } from "./place-queue.js";
import { slurmQueue } from "./slurm-queue.js";
import { slurmWords } from "./slurm-words.js";

/** `123`, one task of a list `123_4`, or those of it that wait `123_[5-9]`. */
const ID = /^\d+(_(\d+|\[[\d,-]+\]))?$/;
const numberOf = (id: string): string => {
  if (!ID.test(id)) throw new Error("a job is named by its number");
  return id.split("_")[0] as string;
};
const does = (id: string, act: JobAct): string => {
  switch (act.does) {
    case "stop":
      return `scancel '${id}'`;
    case "hold":
    case "release":
      return `scontrol ${act.does} '${id}'`;
    case "change": {
      if (act.queue !== undefined && !/^[\w.-]+$/.test(act.queue)) throw new Error("not a queue");
      const asks = [
        ...(act.queue === undefined ? [] : [`Partition=${act.queue}`]),
        ...(act.maxSeconds === undefined ? [] : [`TimeLimit=${timeOf(act.maxSeconds)}`]),
      ];
      if (asks.length === 0) throw new Error("nothing to change");
      return `scontrol update JobId='${id}' ${asks.join(" ")}`;
    }
  }
};
const SEEN = "@|@";

export const slurmDesk: QueueDesk = {
  words: slurmWords,
  isId: (id) => ID.test(id),
  // The number of a list is the same for all its tasks, so the whole line of this one is looked for.
  act: ({ id, mark }: NamedJob, act) => `export SLURM_BITSTR_LEN=0
if squeue -h -j ${numberOf(id)} -o '%i|%V|%j' 2>/dev/null | sed '1,$s/%[0-9]*]|/]|/' | grep -Fxq -- ${quoted(`${id}|${mark}`)}; then
  if said=$(${does(id, act)} 2>&1); then echo done; else echo "said $said"; fi
else echo other; fi`,
  past: `sacct -nPX -S now-7days --delimiter='${SEEN}' --format=JobID,State,ExitCode,ElapsedRaw,Partition,End,JobName 2>/dev/null | tail -n 400`,
  readPast: (lines, stamp) =>
    lines
      .flatMap((line) => {
        const [id = "", state = "", exit = "", took = "", queue = "", end = "", name = ""] =
          line.split(SEEN);
        const word = state.split(" ")[0] ?? "";
        if (
          !/^\d+(_\d+)?$/.test(id) ||
          /^(PENDING|RUNNING|SUSPENDED|REQUEUED|RESIZING|COMPLETING|CONFIGURING)$/.test(word)
        )
          return [];
        const why = whyOf(word);
        const code = Number(exit.split(":")[0]);
        const at = stamp(end);
        return [
          {
            id,
            name,
            queue: queue.split(",")[0] || "?",
            seconds: Number(took) || 0,
            state:
              why === undefined
                ? ("finished" as const)
                : why === "cancelled"
                  ? ("stopped" as const)
                  : ("failed" as const),
            ...(why === undefined || why === "cancelled" ? {} : { why }),
            ...(why === "script" && Number.isInteger(code) && code !== 0 ? { exitCode: code } : {}),
            ...(at === undefined ? {} : { at }),
          },
        ];
      })
      // It says them from the first; of two that ended in the same second, the last one goes before.
      .reverse()
      .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""))
      .slice(0, 50),
  look(id) {
    numberOf(id);
    // The queue forgets one some minutes after its end; its accounts keep where it was sent from, but not where it printed.
    return `id='${id}'; said=$(scontrol show job "$id" 2>/dev/null)
of() { printf '%s\\n' "$said" | sed -n "s/^ *$1=//p" | head -n 1; }
out=; err=; folder=; script=; line=$(sacct -nPX -j "$id" --format=SubmitLine 2>/dev/null | head -n 1)
if [ -n "$said" ]; then
  out=$(of StdOut) err=$(of StdErr) folder=$(of WorkDir) script=$(of Command)
  printf '%s\\n' "$said" | grep -oE '(NumNodes|NumCPUs|ReqTRES|NodeList)=[^ ]*' | sed 's/^/has /'
else
  folder=$(sacct -nPX -j "$id" --format=WorkDir 2>/dev/null | head -n 1)
  sacct -nPX -j "$id" --format=NNodes,NCPUS,ReqTRES,NodeList 2>/dev/null | head -n 1 | awk -F'|' '{ print "has NumNodes=" $1; print "has NumCPUs=" $2; print "has ReqTRES=" $3; print "has NodeList=" $4 }'
  name=$(sacct -nPX -j "$id" --format=JobName 2>/dev/null | head -n 1)
  for one in $line; do case "$one" in -*|*=*) ;; *) f=$one; case "$f" in /*) ;; *) f="$folder/$f";; esac; [ -f "$f" ] && script=$f && break;; esac; done
  given() { [ -r "$script" ] && sed -n "s/^#SBATCH *\\($1\\)[ =]*\\([^ ]*\\).*/\\2/p" "$script" | head -n 1; }
  named() { f=$(printf '%s' "$1" | sed "s|%x|$name|g; s|%[0-9]*j|$id|g; s|%[0-9]*A|\${id%%_*}|g; s|%[0-9]*a|\${id#*_}|g"); case "$f" in ""|/*) ;; *) f="$folder/$f";; esac; printf '%s' "$f"; }
  out=$(given '--output\\|-o'); err=$(given '--error\\|-e')
  [ -n "$out" ] || case "$id" in *_*) out=slurm-%A_%a.out;; *) out=slurm-%j.out;; esac
  out=$(named "$out") err=$(named "$err")
fi
echo "folder $folder"; echo "script $script"; echo "line $line"; echo "out $out"; echo "err $err"`;
  },
  readLook(_id, lines) {
    const of = (kind: string): string | undefined => {
      const found = lines.find((line) => line.startsWith(`${kind} `))?.slice(kind.length + 1);
      return found === undefined || /^\s*$|^\(null\)$|^None/.test(found) ? undefined : found.trim();
    };
    const has = (what: string): string | undefined => {
      const found = lines.find((line) => line.startsWith(`has ${what}=`))?.slice(what.length + 5);
      return found === undefined || /^$|^\(null\)$|^None|^N\/A$/.test(found) ? undefined : found;
    };
    const asked = has("ReqTRES") ?? "";
    const whole = (text: string | undefined) => {
      const value = Number.parseInt(text ?? "", 10);
      return Number.isInteger(value) && value > 0 ? value : undefined;
    };
    return Object.fromEntries(
      Object.entries({
        folder: of("folder"),
        script: of("script"),
        line: of("line"),
        out: of("out"),
        err: of("err"),
        nodes: whole(has("NumNodes")),
        cores: whole(has("NumCPUs")),
        memory: /(?:^|,)mem=([\d.]+[KMGTP]?)/.exec(asked)?.[1],
        gpus: whole(/(?:^|,)gres\/gpu(?::[^=,]+)?=(\d+)/.exec(asked)?.[1]),
        node: has("NodeList"),
      }).filter(([, value]) => value !== undefined),
    );
  },
  numbersIn: slurmQueue.numbersIn,
};
