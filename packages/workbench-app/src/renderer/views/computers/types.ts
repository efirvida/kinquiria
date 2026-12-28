import type { Methods } from "@kinquiria/workbench-server/protocol";

export type About = Methods["computers.read"]["result"];
export type Computer = About["computer"];
export type Queue = About["queues"][number];
export type FarJob = Methods["computers.job"]["result"]["job"];
