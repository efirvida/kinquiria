// A stand-in cluster with Slurm: an `ssh` that runs here what it is asked, in a home of its own, where `sbatch`, `squeue`,
// `srun`, `scontrol`, `sacct`, `sinfo`, `sacctmgr` and `scancel` keep their jobs in files. The jobs really run. Two of them are not ours.
// `<home>/hold` keeps what is sent waiting; `<home>/down` makes it not answer; every `scancel` leaves a line in
// `<home>/cancelled`. A script that ends with 137 ran out of memory, with 124 out of time. The host `nokey` refuses.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PROGRAMS = {
  ssh: `
while [ $# -gt 2 ]; do shift; done
[ "$1" = nokey ] && { echo "me@nokey: Permission denied (publickey)." >&2; exit 255; }
[ -e "$CL/down" ] && { echo "ssh: connect to host $1 port 22: Connection timed out" >&2; exit 255; }
[ "$1" = plain ] || PATH="$CL/bin:$PATH"
export PATH HOME="$CL/home" SCRATCH="$CL/scratch"
if [ "$2" = sftp ]; then cd "$HOME"; for s in /usr/libexec/openssh /usr/lib/openssh /usr/lib/ssh /usr/libexec; do [ -x "$s/sftp-server" ] && exec "$s/sftp-server"; done; exit 127; fi
echo "Welcome to the campus cluster"
exec sh -c "$2"`,
  sinfo: `
[ "$1" = --version ] && { echo "slurm 23.11.1"; exit; }
case "$*" in *first*) echo "first|short"; echo "first|cpu*"; exit;; *cards*) echo "cards|cpu|(null)"; echo "cards|gpu|gpu:v100:4(S:0-1)"; echo "cards|closed|gpu:a100:8"; exit;; esac
echo "short|up|20:00|(null)|40/9/1/50|48|192000"
echo "cpu|up|infinite|(null)|210/12/2/224|48|384000"
echo "long|up|infinite|(null)|210/12/2/224|48|384000"
echo "gpu|up|infinite|gpu:v100:4|40/5/0/45|48|384000"
echo "closed|up|infinite|(null)|0/3/0/3|48|384000"
echo "old|inactive|infinite|(null)|0/3/0/3|48|384000"`,
  sacctmgr: `
case "$*" in *format=account*) echo blades; echo blades; exit;; esac
echo "short|1|1|"; echo "cpu|4|24|4-00:00:00"; echo "long|3|18|31-00:00:00"; echo "gpu|4|24|4-00:00:00"`,
  squeue: `
only=; format=
while [ $# -gt 0 ]; do case "$1" in -j) only=$2; shift;; -o) format=$2; shift;; esac; shift; done
now=$(date +%s)
for d in "$CL"/jobs/*/; do
  n=$(basename "$d"); [ -e "$d/ended" ] && continue
  [ -n "$only" ] && [ "$only" != "$n" ] && continue
  name=$(cat "$d/name"); [ "$format" = %j ] && { echo "$name"; continue; }
  at=$(date -d @$(cat "$d/sent") +%Y-%m-%dT%H:%M:%S)
  [ "$format" = "%i|%V|%j" ] && { echo "$n|$at|$name"; continue; }
  [ "$format" = "%V|%j" ] && { echo "$at|$name"; continue; }
  case "$format" in "queue|"*) if [ -e "$d/started" ]; then echo "queue|$n|RUNNING|0:0$(($(date +%s) - $(cat "$d/started")))|None|$at|$name"; else echo "queue|$n|PENDING|0:00|Priority|$at|$name"; fi; continue;; esac
  [ "$format" = "%j %T %r" ] && { if [ -e "$d/started" ]; then echo "$name RUNNING None"; else echo "$name PENDING Priority"; fi; continue; }
  q=$(cat "$d/queue"); most=$(cat "$d/most"); sent=$(cat "$d/sent")
  if [ -e "$d/started" ]; then
    s=$((now - $(cat "$d/started"))); used=$((s / 86400))-$(printf '%02d:%02d:%02d' $((s % 86400 / 3600)) $((s % 3600 / 60)) $((s % 60)))
    echo "$n|RUNNING|$q|$used|$most|None|N/A|n6085|$at|$n|$name"
  else echo "$n|PENDING|$q|0:00|$most|$([ -e "$d/held" ] && echo JobHeldUser || echo Priority)|N/A||$at|$n|$name"; fi
done`,
  sacct: `
nums=; names=; short=; past=; one=
for a in "$@"; do case "$a" in --format=JobID,State,ExitCode,ElapsedRaw,Partition,End,JobName) past=1;; --format=WorkDir|--format=SubmitLine|--format=JobName|--format=NNodes,*) one=\${a#--format=};; esac; done
if [ -n "$past" ]; then
  for d in "$CL"/jobs/*/; do [ -e "$d/ended" ] || continue; read -r state code took < "$d/ended"; echo "$(basename "$d")@|@$state@|@$code:0@|@$took@|@$(cat "$d/queue")@|@$(date -r "$d/ended" +%Y-%m-%dT%H:%M:%S)@|@$(cat "$d/name")"; done; exit
fi
if [ -n "$one" ]; then
  while [ "$1" != -j ]; do shift; done; d="$CL/jobs/$2"
  case "$one" in WorkDir) cat "$d/folder";; SubmitLine) cat "$d/line";; JobName) cat "$d/name";; *) echo "1|2|billing=2,cpu=2,mem=4G,node=1|n6085";; esac 2>/dev/null; exit
fi
for one in "$@"; do case "$one" in --format=JobID%*) short=1;; esac; done
while [ $# -gt 0 ]; do case "$1" in -j) nums=$2; shift;; --name=*) names=\${1#--name=};; esac; shift; done
for d in "$CL"/jobs/*/; do
  n=$(basename "$d"); name=$(cat "$d/name")
  case ",$nums," in *",$n,"*) ;; *) case ",$names," in *",$name,"*) ;; *) continue;; esac;; esac
  if [ -e "$d/ended" ]; then
    read -r state code took < "$d/ended"
    [ -n "$short" ] && { echo "$n|$state|$code:0|$took"; continue; }
    echo "$n|$state|$code:0|$took|00:01.5||$(date +%Y-%m-%dT%H:%M:%S)|$(date +%Y-%m-%dT%H:%M:%S)|n6085|$name"
    echo "$n.batch|$state|$code:0|$took|00:01.5|3145728K|||n6085|batch"
  elif [ -n "$short" ]; then echo "$n|RUNNING|0:0|1"
  else echo "$n|RUNNING|0:0|1|00:00|||Unknown|n6085|$name"; fi
done`,
  sbatch: `
only=; q=; most=; name=; out=; line="sbatch $*"
while [ $# -gt 1 ]; do case "$1" in --parsable) only=1;; -p) q=$2; shift;; -J) name=$2; shift;; --time=*) most=\${1#--time=};; *) break;; esac; shift; done
[ -r "$1" ] || { echo "sbatch: error: Unable to open file $1" >&2; exit 1; }
said() { sed -n "s/^#SBATCH *\\($1\\)[ =]*//p" "$2" | head -n 1; }
[ -n "$q" ] || q=$(said '--partition\\|-p' "$1"); [ -n "$most" ] || most=$(said '--time\\|-t' "$1"); [ -n "$name" ] || name=$(said '--job-name\\|-J' "$1")
[ -n "$name" ] || name=$(basename "$1"); out=$(said '--output\\|-o' "$1")
[ "$q" = closed ] && { echo "sbatch: error: Batch job submission failed: Invalid account or account/partition combination specified" >&2; exit 1; }
n=$(($(cat "$CL/next") + 1)); echo $n > "$CL/next"; d="$CL/jobs/$n"; mkdir -p "$d"
echo "$q" > "$d/queue"; date +%s > "$d/sent"; pwd > "$d/folder"; echo "$line" > "$d/line"; (cd "$(dirname "$1")" && echo "$PWD/$(basename "$1")") > "$d/script"
echo "$most" > "$d/most"; echo "$name" > "$d/name"
out=$(echo "\${out:-slurm-%j.out}" | sed "s/%j/$n/g; s/%x/$name/g"); case "$out" in /*) ;; *) out="$PWD/$out";; esac; echo "$out" > "$d/out"
setsid nohup sh "$CL/bin/kq-run" "$n" "$@" > /dev/null 2>&1 < /dev/null &
if [ -n "$only" ]; then echo "$n"; else echo "Submitted batch job $n"; fi`,
  scontrol: `
case "$1" in
  hold) echo "$*" >> "$CL/managed"; [ -d "$CL/jobs/$2" ] || { echo "Invalid job id specified" >&2; exit 1; }; [ -e "$CL/jobs/$2/started" ] && { echo "Job is not pending execution for job $2" >&2; exit 1; }; touch "$CL/jobs/$2/held"; exit;;
  release) echo "$*" >> "$CL/managed"; rm -f "$CL/jobs/$2/held"; exit;;
  update) echo "$*" >> "$CL/managed"; d="$CL/jobs/\${2#JobId=}"; for a in "$@"; do case "$a" in Partition=closed) echo "Invalid partition name specified for job \${2#JobId=}" >&2; exit 1;; Partition=*) echo "\${a#Partition=}" > "$d/queue";; TimeLimit=*) echo "\${a#TimeLimit=}" > "$d/most";; esac; done; exit;;
esac
[ "$1 $2" = "show job" ] && [ ! -e "$CL/forgotten" ] && [ -e "$CL/jobs/$3/out" ] && { echo "JobId=$3"; echo "   NumNodes=1 NumCPUs=2 NumTasks=1"; echo "   ReqTRES=cpu=2,mem=4G,node=1"; echo "   Command=$(cat "$CL/jobs/$3/script")"; echo "   WorkDir=$(cat "$CL/jobs/$3/folder")"; [ -e "$CL/jobs/$3/started" ] && echo "   NodeList=n6085"; echo "   StdErr=$(cat "$CL/jobs/$3/out")"; echo "   StdOut=$(cat "$CL/jobs/$3/out")"; }`,
  "kq-run": `
n=$1; shift; d="$CL/jobs/$n"
while [ -e "$CL/hold" ] || [ -e "$d/held" ]; do sleep 0.05; [ -e "$d/ended" ] && exit; done
start=$(date +%s); echo $start > "$d/started"
echo $$ > "$d/pid"
SLURM_CPUS_PER_TASK=1 SLURM_JOB_ID="$n" bash "$@" > "$(cat "$d/out")" 2>&1; code=$?
[ -e "$d/ended" ] && exit
case $code in 0) state=COMPLETED;; 137) state=OUT_OF_MEMORY;; 124) state=TIMEOUT;; *) state=FAILED;; esac
echo "$state $code $(($(date +%s) - start))" > "$d/ended"`,
  srun: `
while [ "\${1#--}" != "$1" ]; do shift; done
exec "$@"`,
  scancel: `
echo "$*" >> "$CL/cancelled"
d="$CL/jobs/$1"; [ -d "$d" ] || exit 1
echo "CANCELLED 0 1" > "$d/ended"
[ -e "$d/pid" ] && kill -- -"$(cat "$d/pid")" 2>/dev/null; exit 0`,
};

export function installFakeCluster(home) {
  for (const folder of ["bin", "home", "scratch", "jobs"]) mkdirSync(join(home, folder), { recursive: true });
  const quoted = `'${home.replaceAll("'", "'\\''")}'`;
  for (const [name, text] of Object.entries(PROGRAMS)) {
    const file = join(home, "bin", name);
    writeFileSync(file, `#!/bin/sh\nCL=${quoted}; PATH="$PATH:/usr/bin:/bin"; export CL PATH${text}\n`);
    chmodSync(file, 0o755);
  }
  // `module` is a function of the login shell, as there; "broken/1.0" needs one that is not there.
  writeFileSync(
    join(home, "home", ".bash_profile"),
    `module() {
  [ "$1" = -t ] && shift
  case "$1" in
    avail) printf '%s\\n' /apps/modules: gcc/ gcc/12.2.0 'gcc/9.4.0(default)' openmpi/ openmpi/4.1.4 openmpi/4.10.0 openfoam/v2312 python/3.12 broken/1.0 >&2;;
    load) shift; for one in "$@"; do case "$one" in
      broken/1.0) echo 'Lmod has detected the following error: The following module(s) are unknown: "hdf5/1.8"' >&2; return 1;;
      gcc/12.2.0|gcc/9.4.0|openmpi/4.*|openfoam/v2312|python/3.12) [ "$one" = openfoam/v2312 ] && LOADED="$LOADED openmpi/4.1.4"; export LOADED="$LOADED $one";;
      *) echo "Lmod has detected the following error: The following module(s) are unknown: \\"$one\\"" >&2; return 1;; esac; done;;
    list) for one in $LOADED; do echo "$one" >&2; done;;
  esac
}
export -f module
`,
  );
  writeFileSync(join(home, "next"), "11482900");
  const now = Math.floor(Date.now() / 1000);
  const others = [
    ["11400001", "wake_fine_03", "long", "10-00:00:00", now - 273_600, now - 273_600],
    ["11400002", "wake_fine_04", "long", "10-00:00:00", now - 172_800, undefined],
  ];
  for (const [number, name, queue, most, sent, started] of others) {
    const folder = join(home, "jobs", number);
    mkdirSync(folder, { recursive: true });
    for (const [file, text] of Object.entries({ name, queue, most, sent, started }))
      if (text !== undefined) writeFileSync(join(folder, file), `${text}\n`);
  }
  return join(home, "bin", "ssh");
}
