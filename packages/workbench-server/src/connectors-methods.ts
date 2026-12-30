/** Programs whose tools the agent can use (ADR-0116): the schemas of the protocol. Browser-safe: no Node import. */
import { empty } from "./common-schemas.js";
import { array, bool, type Infer, nonEmpty, object, oneOf, str } from "./schema.js";

const connector = object(
  {
    id: nonEmpty(),
    name: nonEmpty(),
    /** The command that starts it on this computer, or its address. */
    target: nonEmpty(),
    where: oneOf(["here", "web"]),
    /** The names of its tools, the last time that it answered. */
    tools: array(nonEmpty()),
    /** It has a key or an account, which never leave the server. */
    hasKey: bool(),
  },
  /** Why it did not answer the last time, in words. */
  { problem: nonEmpty() },
);
export type ConnectorRow = Infer<typeof connector>;
/** It answered; or a page has to be opened where the person signs in, and it is added when they do. */
const tried = object({ state: oneOf(["ready", "sign-in"]) }, { url: nonEmpty(), connector });

export const CONNECTORS_METHODS = {
  "connectors.list": { params: empty, result: object({ connectors: array(connector) }) },
  "connectors.add": {
    params: object(
      { name: nonEmpty(), target: nonEmpty() },
      /** `key` goes to an address; `variables`, one `NAME=value` in each line, to a program of this computer. */
      { key: str(), variables: str() },
    ),
    result: tried,
  },
  /** Asks it again for its tools, and to sign in when it needs that. */
  "connectors.test": { params: object({ id: nonEmpty() }), result: tried },
  /** The person left the page where they sign in. */
  "connectors.cancel": { params: empty, result: empty },
  "connectors.remove": { params: object({ id: nonEmpty() }), result: object({ removed: bool() }) },
} as const;

export const CONNECTORS_EVENTS = {
  /** `signedIn`: the page where the person signs in was finished, well or with a `problem`. */
  "connectors.changed": object({}, { signedIn: bool(), problem: nonEmpty() }),
} as const;
