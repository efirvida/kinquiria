import { filterApplicationFolderResult, guardApplicationFolderCall } from "../dist/application-folder-guard.js";

/**
 * The agent's file tools (Pi's read, write, edit, grep, find, ls) do not reach the application's hidden folder
 * (ADR-0067 d.7): a call aimed at it is refused, and a search or listing of the whole project does not report it.
 * The session's folder is the project.
 */
export default function applicationFolder(pi) {
  pi.on("tool_call", (event, ctx) => guardApplicationFolderCall(ctx.cwd, event.toolName, event.input ?? {}));
  pi.on("tool_result", (event, ctx) => {
    const content = filterApplicationFolderResult(ctx.cwd, event.toolName, event.input ?? {}, event.content ?? []);
    return content === undefined ? undefined : { content };
  });
}
