/** The computers that are reached by the `ssh` of this one: a cluster with Slurm, and one with no queue. */

import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { RemoteSettings } from "../computers-methods.js";
import { MethodError, refusal, toSay } from "../errors.js";
import { quoted } from "../far-script.js";
import { modulesBySsh } from "../places/place-modules.js";
import { queueBySsh } from "../places/place-queue.js";
import { terminalBySsh } from "../places/place-terminal.js";
import { runsBySsh } from "../places/run-lines.js";
import { sftpFiles } from "../places/sftp-files.js";
import { slurmDesk } from "../places/slurm-desk.js";
import { slurmQueue } from "../places/slurm-queue.js";
import { type Connection, sshShell, wrongIn } from "../remote-shell.js";
import { slurmPlace } from "../slurm-place.js";
import { sshPlace } from "../ssh-place.js";
import type { RemoteService } from "./service.js";

const FIELDS = ["host", "port", "user", "key", "through"] as const;
type Field = (typeof FIELDS)[number];

/** What is empty is left to the settings of `ssh`. */
export function connectionOf(settings: RemoteSettings): Connection {
  const said = (field: Field) => settings[field]?.trim() ?? "";
  const port = Number(said("port"));
  return {
    host: said("host"),
    // Something that is no number is said to be wrong as a port.
    ...(said("port") === "" ? {} : { port: Number.isInteger(port) ? port : 0 }),
    ...(said("user") === "" ? {} : { user: said("user") }),
    ...(said("key") === "" ? {} : { key: said("key") }),
    ...(said("through") === "" ? {} : { through: said("through") }),
  };
}

const OPTIONS: Readonly<Record<string, Field>> = {
  "-p": "port",
  "-l": "user",
  "-i": "key",
  "-J": "through",
};
/** `ssh -p 2222 me@host`, `me@host:2222`: what was copied from a terminal, in its fields. */
export function spread(written: RemoteSettings): RemoteSettings {
  const words = (written.host ?? "")
    .trim()
    .replace(/^ssh:\/\//, "")
    .split(/\s+/);
  const found: Partial<Record<Field, string>> = {};
  if (words[0] === "ssh") words.shift();
  while (words.length > 0) {
    const word = words.shift() ?? "";
    const option = Object.hasOwn(OPTIONS, word.slice(0, 2)) ? OPTIONS[word.slice(0, 2)] : undefined;
    if (option !== undefined) found[option] = word.slice(2) || (words.shift() ?? "");
    else if (word.startsWith("-") || found.host !== undefined) return written;
    else {
      const [, user, host = "", port] = /^(?:(.+)@)?([^@:]*)(?::(\d+))?$/.exec(word) ?? [];
      if (host === "") return written;
      found.host = host;
      if (user !== undefined) found.user = user;
      if (port !== undefined) found.port = port;
    }
  }
  return found.host === undefined ? written : { ...written, ...found };
}

const word = (text: string): string => (/^[\w@%+=:,./~-]+$/.test(text) ? text : quoted(text));
/** The line for a terminal that connects in the same way. */
export const sshLine = ({ host, port, user, key, through }: Connection): string =>
  [
    "ssh",
    ...(port === undefined ? [] : ["-p", String(port)]),
    ...(key === undefined ? [] : ["-i", word(key)]),
    ...(through === undefined ? [] : ["-J", word(through)]),
    word(user === undefined ? host : `${user}@${host}`),
  ].join(" ");

/** Says what is wrong in a connection, in the words of its field. */
function checked(settings: RemoteSettings, home: string): RemoteSettings {
  const connection = connectionOf(settings);
  switch (wrongIn(connection)) {
    case "host":
      throw refusal("rejected", "Write the address of the server alone, as login.example.org.");
    case "user":
      throw refusal("rejected", "That is not the name of a user.");
    case "port":
      throw refusal("rejected", "A port is a number from 1 to 65535.");
    case "key":
      throw refusal("rejected", "That is not the path of a file.");
    case "through":
      throw refusal(
        "rejected",
        "Write the server to go through as user@server, or user@server:port.",
      );
  }
  const { key, port, ...rest } = connection;
  const kept = { ...rest, ...(port === undefined ? {} : { port: String(port) }) };
  if (key === undefined) return kept;
  const path = key.startsWith("~/") ? join(home, key.slice(2)) : key;
  if (!isAbsolute(path) || !existsSync(path))
    throw refusal("rejected", "The key {path} is not there.", { path: key });
  if (path.endsWith(".pub"))
    throw refusal(
      "rejected",
      "{path} is the public half of the key. Choose the file with the same name without .pub.",
      { path: key },
    );
  return { ...kept, key: path };
}

export function sshService(options: {
  readonly env: Readonly<Record<string, string>>;
  /** The folder of the person, which `~/` begins with in the path of a key. */
  readonly home: string;
  /** For the tests: another program in the place of `ssh`. */
  readonly program?: string;
}): RemoteService {
  const connections = new Map<string, Connection>();
  const shell = sshShell({
    env: options.env,
    connectionOf: (name) => connections.get(name),
    ...(options.program === undefined ? {} : { ssh: options.program }),
  });
  /** Its connection ends with what asks for it. */
  const files = (name: string) => {
    const over = new AbortController();
    const there = sftpFiles({ start: () => shell.serve(name, "sftp", over.signal) });
    return {
      ...there,
      close() {
        there.close();
        over.abort();
      },
    };
  };
  return {
    offer: {
      id: "ssh",
      name: toSay("A computer by SSH"),
      note: "",
      needs: [],
      fields: [
        { id: "host", label: toSay("Server"), example: "login.example.org", is: "needed" },
        { id: "port", label: toSay("Port"), example: "22", is: "number" },
        { id: "user", label: toSay("User"), example: "", is: "text" },
        {
          id: "key",
          label: toSay("Key file"),
          example: "~/.ssh/id_ed25519",
          is: "file",
          help: toSay(
            "What you leave empty is taken from the ssh settings of this computer. The key is not read or copied here.",
          ),
        },
        {
          id: "through",
          label: toSay("Go through this server first"),
          example: "user@gateway.example.org",
          is: "rare",
          help: toSay("For a computer that is only reached from inside its network."),
        },
      ],
      rare: toSay("through another server"),
    },
    backends: [
      {
        kind: "slurm",
        place: slurmPlace(shell),
        files,
        runs: runsBySsh(shell, slurmQueue),
        queue: queueBySsh(shell, slurmDesk),
        modules: modulesBySsh(shell),
        terminals: terminalBySsh(shell),
        traits: {
          runsOn: "queues",
          program: "Slurm",
          voice: "ssh",
          holder: "",
          takesEnvironment: true,
          about: "",
        },
        guide:
          "A cluster: a job waits in a queue. Choose a queue that allows the time, and ask for no more than the work needs, since a large request waits longer and spends the account's share. Its nodes usually have no internet.",
      },
      {
        kind: "ssh",
        place: sshPlace(shell),
        files,
        runs: runsBySsh(shell),
        modules: modulesBySsh(shell),
        terminals: terminalBySsh(shell),
        traits: {
          runsOn: "machine",
          program: "",
          voice: "ssh",
          holder: "",
          takesEnvironment: true,
          about: "",
        },
        guide:
          "A computer with no queue, such as a workstation: a job starts at once. `busyCores` and `freeMemoryGb` say what is in use there now, by anybody, and nothing shares out the cores: ask for some of the free ones and leave the rest, since other people may work there. memory_gb changes nothing.",
      },
    ],
    spread,
    check: (settings) => checked(settings, options.home),
    settingsOf: (name) => spread({ host: name }),
    use(name, settings) {
      if (settings === undefined) connections.delete(name);
      else connections.set(name, connectionOf(settings));
    },
    line: (settings) => sshLine(connectionOf(settings)),
    explain(error, settings) {
      if (!(error instanceof MethodError) || !error.message.startsWith("ssh says: ")) return error;
      const said = String(error.said?.values?.said ?? "");
      const line = sshLine(connectionOf(settings));
      return /publickey|password|denied/i.test(said)
        ? refusal(
            "rejected",
            "ssh says: {said} It needs a key: nobody can type a password here. Try this in a terminal until it does not ask you anything:",
            { said, line },
          )
        : refusal(
            "rejected",
            "ssh says: {said} Try this in a terminal until it does not ask you anything:",
            { said, line },
          );
    },
  };
}
