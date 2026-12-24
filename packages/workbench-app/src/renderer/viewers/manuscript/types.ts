import type { Methods } from "@kinquiria/workbench-server/protocol";

export type OutlineItem = Methods["manuscript.read"]["result"]["outline"][number];
export type Proposal = Methods["manuscript.proposals"]["result"]["proposals"][number];
export type Decision = Methods["manuscript.decide"]["params"]["decision"];
export type Comment = Methods["manuscript.comments"]["result"]["comments"][number];
