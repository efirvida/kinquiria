import type { Methods } from "@kinquiria/workbench-server/protocol";

export type About = Methods["computers.read"]["result"];
export type Computer = About["computer"];
export type Queue = About["queues"][number];
/** The only name that Google Colab has: there is one account. */
export const COLAB = "Google Colab";
export type FarJob = Methods["computers.job"]["result"]["job"];
