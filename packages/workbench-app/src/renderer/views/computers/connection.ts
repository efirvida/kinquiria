import type { Computer } from "./types";

export type Connection = NonNullable<Computer["connection"]>;

/** A connection as it is written in its fields. */
export interface Written {
  readonly host: string;
  readonly port: string;
  readonly user: string;
  readonly key: string;
  readonly through: string;
}
export const EMPTY: Written = { host: "", port: "", user: "", key: "", through: "" };

export const writtenOf = ({ host, port, user, key, through }: Connection): Written => ({
  host,
  port: port === undefined ? "" : String(port),
  user: user ?? "",
  key: key ?? "",
  through: through ?? "",
});

/** What the fields say. What is empty is left to the settings of `ssh`. */
export function connectionOf(written: Written): Connection {
  const { host, port, user, key, through } = written;
  const said = (text: string) => text.trim();
  return {
    host: said(host),
    // Something that is no number is said to be wrong by who receives it.
    ...(said(port) === "" ? {} : { port: Number.isInteger(Number(port)) ? Number(port) : 0 }),
    ...(said(user) === "" ? {} : { user: said(user) }),
    ...(said(key) === "" ? {} : { key: said(key) }),
    ...(said(through) === "" ? {} : { through: said(through) }),
  };
}

const OPTIONS: Readonly<Record<string, keyof Written>> = {
  "-p": "port",
  "-l": "user",
  "-i": "key",
  "-J": "through",
};

/** Puts in their fields what was written, or copied from a terminal, in the one of the server: `ssh -p 2222 me@host`, `me@host:2222`. */
export function spread(written: Written): Written {
  const words = written.host
    .trim()
    .replace(/^ssh:\/\//, "")
    .split(/\s+/);
  const found: { -readonly [K in keyof Written]?: Written[K] } = {};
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

const word = (text: string): string =>
  /^[\w@%+=:,./~-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;

/** The line for a terminal that connects in the same way. */
export const sshLine = ({ host, port, user, key, through }: Connection): string =>
  [
    "ssh",
    ...(port === undefined ? [] : ["-p", String(port)]),
    ...(key === undefined ? [] : ["-i", word(key)]),
    ...(through === undefined ? [] : ["-J", word(through)]),
    word(user === undefined ? host : `${user}@${host}`),
  ].join(" ");

/** How a computer of the list is reached; one of before connections were kept has its address for a name. */
export const reachedBy = ({ name, connection }: Computer): Connection =>
  connection ?? connectionOf(spread({ ...EMPTY, host: name }));
