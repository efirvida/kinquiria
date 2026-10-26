/**
 * Getting the open full text of one library source (ADR-0013 decision 9, ADR-0010). It runs the
 * harness's `acquireForSource`, which tries lawful open locations only and records every attempt.
 * The HTTP client is the one Discover uses, so an offline build says so and sends nothing.
 */
import type { HttpClient } from "@gentle-science/discovery";
import { acquireForSource } from "@gentle-science/harness";
import { domainAsync, MethodError } from "./errors.js";
import type { Methods } from "./methods.js";

type Result = Methods["library.fullText"]["result"];
/** Most requests one acquisition may make (the harness allows 30). */
const REQUEST_BUDGET = 20;
const OFFLINE_MARKERS = ["no network grant", "offline: provider unreachable"];

export function createFullTextService(options: {
  projectDir: string;
  env: Readonly<Record<string, string | undefined>>;
  credentialsPath: string;
  http: HttpClient;
  now: () => Date;
  target(libraryId: string): { root: string; readOnly: boolean };
  changed(libraryId: string): void;
}) {
  return {
    async get(params: Methods["library.fullText"]["params"]): Promise<Result> {
      const target = options.target(params.libraryId);
      if (target.readOnly)
        throw new MethodError("read_only_library", `library ${params.libraryId} is read-only`);
      return domainAsync(async () => {
        // A request the client refuses for want of a network grant ends the attempt: remember that it did.
        let refused = false;
        const note = (error: unknown): never => {
          if (error instanceof Error && OFFLINE_MARKERS.some((m) => error.message.includes(m)))
            refused = true;
          throw error;
        };
        const http: HttpClient = {
          get: (url, init) => options.http.get(url, init).catch(note),
          ...(options.http.getBytes === undefined
            ? {}
            : {
                getBytes: (url, init) =>
                  (options.http.getBytes as NonNullable<HttpClient["getBytes"]>)(url, init).catch(
                    note,
                  ),
              }),
        };
        const run = await acquireForSource(
          {
            workspace: options.projectDir,
            libraryRoot: target.root,
            sourceId: params.sourceId,
            requestBudget: REQUEST_BUDGET,
          },
          {
            env: options.env,
            credentialsPath: options.credentialsPath,
            http,
            now: options.now,
          },
        );
        const attempts = run.attempts.map((attempt) => ({
          source: attempt.source as string,
          outcome: attempt.outcome as string,
          ...(attempt.detail === undefined ? {} : { detail: attempt.detail }),
        }));
        const offline = refused && run.status !== "attached";
        if (run.status === "attached") options.changed(params.libraryId);
        return {
          status: offline ? ("offline" as const) : run.status,
          textStatus: run.text.status,
          attempts,
          problems: [...run.problems],
        };
      });
    },
  };
}
