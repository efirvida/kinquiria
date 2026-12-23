import type { Methods } from "@kinquiria/workbench-server/protocol";

export type Environment = Methods["environments.status"]["result"]["environments"][number];
