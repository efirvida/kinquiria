import type { Methods } from "@kinquiria/workbench-server/protocol";

type Result<M extends keyof Methods> = Methods[M]["result"];
export type Provider = Result<"discover.providers">["providers"][number];
export type Parsed = Result<"discover.parse">;
export type Search = Result<"discover.search">;
export type RunResult = Result<"discover.run">;
export type Run = RunResult["run"];
export type Found = RunResult["results"][number];
export type Hidden = RunResult["hidden"][number];
export type Expansion = Result<"discover.expansions">["expansions"][number];
export type CitationsView = Result<"discover.citations">;
export type Session = Result<"agent.sessions">["sessions"][number];
export type Saved = Result<"discover.saved.list">["saved"][number];
