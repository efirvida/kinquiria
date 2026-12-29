import type { Methods } from "@kinquiria/workbench-server/protocol";

export type About = Methods["computers.read"]["result"];
export type Computer = About["computer"];
export type Queue = About["queues"][number];
export type Traits = Computer["traits"];
export type Offer = Methods["computers.list"]["result"]["services"][number];
export type Need = Offer["needs"][number];
/** What is written in the fields of a service. */
export type Settings = Computer["settings"];
export type FarJob = Methods["computers.job"]["result"]["job"];
