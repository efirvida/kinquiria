// A stand-in for `colab`, Google's program: its machines are folders of `home`, and what is sent to them really runs, also
// after the program that began it is ended. `<home>/out` makes that nobody is signed in, until the code `4/right` is given;
// with `<home>/locked` the keyring keeps nothing; `<home>/gone` ends a machine by itself, as Google does. One machine of the account is not ours. Only `CPU` and `T4` are given.
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PROGRAM = `
[ "$1" = --config ] && { LIST=$2; shift 2; }
what=$1; shift
[ "$what" = version ] && { echo "Version: 0.8.1"; exit; }
[ -e "$CL/out" ] && {
  printf '\nTo authorize colab-cli, visit this URL in any browser:\n\n  https://accounts.google.com/o/oauth2/auth?client_id=x&token_usage=remote\n\nAfter approving, Google will display an authorization code.\n' >&2
  printf 'Enter the authorization code: '; read -r code || { echo Aborted. >&2; exit 1; }
  [ "$code" = 4/right ] || { echo "InvalidGrantError: (invalid_grant) Malformed auth code." >&2; exit 1; }
  rm "$CL/out"; [ -e "$CL/locked" ] && echo "Warning: Could not save the OAuth token to the OS keyring (locked)." >&2
}
say() { echo "[colab] $*"; }
name= gpu= file= rest=
while [ $# -gt 0 ]; do case "$1" in
  --session|-s) name=$2; shift;; --gpu) gpu=$2; shift;; --file) file=$2; shift;; --timeout) shift;;
  *) rest="$rest $1";; esac; shift; done
M="$CL/machines/$name"
[ -e "$CL/gone" ] && { for d in "$CL"/machines/kq-*; do pkill -s "$(cat "$d/pid")" 2>/dev/null; rm -rf "$d"; done; rm "$CL/gone"; }
here() { [ -n "$name" ] && [ -d "$M" ] && grep -qx "$name" "$LIST.names" 2>/dev/null || { say "Session '$name' not found."; exit 1; }; }
set -- $rest
case $what in
  sessions)
    n=0
    for d in "$CL"/machines/*/; do [ -d "$d" ] || continue; n=1; s=$(basename "$d")
      grep -qx "$s" "$LIST.names" 2>/dev/null && l=$s || l='?'
      echo "[$l] m-$s | Hardware: $(cat "$d/hardware") | Shape: Standard | Variant: DEFAULT"; done
    [ $n = 0 ] && say "No active sessions found on server."; exit 0;;
  new)
    say "Creating session '$name'..."
    case "$gpu" in ''|T4) ;; *) say "Backend rejected accelerator '$gpu'. You may not have quota or entitlement for this accelerator on your account."; exit 1;; esac
    mkdir -p "$M/content" "$M/root"; echo "\${gpu:-CPU}" > "$M/hardware"; echo "$name" >> "$LIST.names"; say "Session READY.";;
  upload)
    here; [ -d "$(dirname "$M$2")" ] || { say "Upload failed: 500 Server Error: Internal Server Error for url: https://example.org/api/contents$2?token=SECRET"; exit 1; }
    cp "$1" "$M$2"; say "Uploaded";;
  download) here; [ -f "$M$1" ] || { say "Download failed: File or directory not found: $1"; exit 1; }; cp "$M$1" "$2"; say "Downloaded";;
  exec)
    here; sed "s#/content/#$M/content/#g" "$file" > "$M/code.py"; : > "$M/said"
    (setsid nohup sh -c 'echo $$ > "$1/pid"; python3 "$1/code.py" > "$1/said" 2>&1; echo $? > "$1/over"' sh "$M" > /dev/null 2>&1 < /dev/null &)
    while ! grep -q @@begun "$M/said"; do [ -e "$M/over" ] && { cat "$M/said" >&2; exit 1; }; sleep 0.05; done
    cat "$M/said"; while [ ! -e "$M/over" ] && [ -d "$M" ]; do sleep 0.1; done;;
  ssh) grep -qx "$name" "$LIST.names" 2>/dev/null && [ -d "$M" ] && { echo "$M"; exit; }; echo "[colab] session '$name' not found." >&2; exit 2;;
  stop) here; echo "$name" >> "$CL/stopped"; [ -e "$M/pid" ] && pkill -s "$(cat "$M/pid")" 2>/dev/null; rm -rf "$M"; say "Session terminated.";;
  *) exit 2;;
esac
exit 0
`;

// A stand-in for the `ssh` that goes through that program. The one that is kept open makes the file that others look for, for as
// long as its machine is alive; the others do in the folder of the machine what they are asked.
const SSH = `
PATH="$PATH:/usr/bin:/bin"; export PATH; hold= path= proxy= sub=
while [ $# -gt 0 ]; do case "$1" in
  -M) hold=1;; -N|-T|-tt|-t) ;; -s) sub=1;;
  -o) case "$2" in ControlPath=*) path=$(echo "\${2#*=}" | tr -d '"');; ProxyCommand=*) proxy=\${2#*=};; esac; shift;;
  -F|-i|-l|-p) shift;; -*) ;; *) break;; esac; shift; done
shift
M=$(sh -c "$proxy") || exit 255
if [ -n "$hold" ]; then
  echo "$M" > "$path"; trap 'rm -f "$path"; exit' TERM INT
  while [ -d "$M" ] && [ -e "$path" ]; do sleep 0.1; done; rm -f "$path"; exit 255
fi
[ -e "$path" ] || { echo "nothing is kept open" >&2; exit 255; }
HOME="$M/root"; export HOME; cd "$HOME" || exit 255
[ -z "$sub" ] && exec sh -c "$*"
for d in /usr/libexec/openssh /usr/lib/openssh /usr/lib/ssh /usr/libexec; do [ -x "$d/sftp-server" ] || continue
  # It ends with its machine, as a connection does.
  exec 3<&0; "$d/sftp-server" <&3 & its=$!; exec 3<&- <&-
  while kill -0 $its 2>/dev/null && [ -d "$M" ]; do sleep 0.1; done; kill $its 2>/dev/null; exit 255
done
exit 255
`;

export function installFakeColab(home) {
  mkdirSync(join(home, "machines", "mine", "content"), { recursive: true });
  writeFileSync(join(home, "machines", "mine", "hardware"), "CPU\n");
  const file = join(home, "colab");
  const quoted = `'${home.replaceAll("'", "'\\''")}'`;
  writeFileSync(file, `#!/bin/sh\nCL=${quoted}; PATH="$PATH:/usr/bin:/bin"; export CL PATH${PROGRAM}`);
  chmodSync(file, 0o755);
  writeFileSync(`${file}-ssh`, `#!/bin/sh\n${SSH}`);
  chmodSync(`${file}-ssh`, 0o755);
  return file;
}
