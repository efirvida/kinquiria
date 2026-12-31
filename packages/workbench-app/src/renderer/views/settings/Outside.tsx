import { dashed } from "@kinquiria/core/dashed";
import type { Methods } from "@kinquiria/workbench-server/protocol";
import { Trans, useLingui } from "@lingui/react/macro";
import { type ReactNode, useId, useState } from "react";
import { useBridge, useEvent, useRequest } from "../../bridge/bridge";
import { PRODUCT_NAME } from "../../product";
import { Command } from "../../ui/Command";
import { relativeTime } from "../../ui/relativeTime";
import { Block, Row, Say } from "./page";
import { useSettings } from "./shared";
import { useWork } from "./useWork";

type Access = Methods["agent.outside.get"]["result"];
type Does = NonNullable<Access["does"]>;
type Program = "claude" | "codex" | "opencode" | "other";

const NAME = PRODUCT_NAME.toLowerCase();
/** A word of a command line, as a terminal has to read it. */
const word = (text: string): string => (/^[\w@%+=:,./\\-]+$/.test(text) ? text : `"${text}"`);

/** The line that connects each program; the ones not named here are given what starts the server. */
function lineOf(program: Program, command: readonly string[], project: string): string {
  const starts = command.map(word).join(" ");
  const own = dashed(project, "", 20);
  switch (program) {
    case "claude":
      return `claude mcp add ${NAME} -- ${starts}`;
    case "codex":
      // Codex keeps its list for every folder, so each project has a name of its own there.
      return `codex mcp add ${[NAME, own].filter(Boolean).join("-")} -- ${starts}`;
    case "opencode":
      return `opencode mcp add ${NAME} -- ${starts}`;
    case "other":
      return starts;
  }
}

/** Settings › Agent and models: the agents of other programs that may work with this project (ADR-0083). */
export function Outside() {
  const { t } = useLingui();
  const bridge = useBridge();
  const { scope, closed } = useSettings();
  const access = useRequest("agent.outside.get", closed ? null : {});
  useEvent("agent.outside.changed", access.reload);
  const { problem, run } = useWork();
  const [program, setProgram] = useState<Program>("claude");
  const id = useId();
  const mine = access.data;
  const libraries = mine?.libraries ?? [];

  const save = (does: Does | undefined, shown: readonly string[]) =>
    void run(async () => {
      const hidden = libraries.filter((one) => !shown.includes(one.id)).map((one) => one.id);
      await bridge.request("agent.outside.set", {
        ...(does === undefined ? {} : { does }),
        hidden,
      });
      access.reload();
    });
  const shown = libraries.filter((one) => one.shown).map((one) => one.id);
  const means: Record<Does | "", string> = {
    "": t`Nothing in this project is given to another program.`,
    reads: t`They search your library, and read your notes, claims, manuscript and analyses. They change nothing.`,
    suggests: t`They read, and leave notes and changes as suggestions, which wait for you here.`,
    works: t`They read, suggest, change notebooks and scripts, and run them. Each change and each run asks you here first, so keep the project open.`,
  };
  const how: Record<Program, ReactNode> = {
    claude: <Trans>Paste this in a terminal, in the folder where you work with Claude Code.</Trans>,
    codex: <Trans>Paste this in a terminal. Codex will have it in every folder.</Trans>,
    opencode: <Trans>Paste this in a terminal, in the folder where you work with OpenCode.</Trans>,
    other: <Trans>Add an MCP server to it that is started with this command.</Trans>,
  };
  const ago = mine?.last === undefined ? "" : relativeTime(mine.last.at);
  const last = mine?.last?.name ?? "";

  // With no project open there is nothing to let them into.
  if (closed) return null;
  return (
    <Block
      id="outside"
      title={t`Work from another program`}
      note={
        <Trans>
          Claude Code, Codex, OpenCode and others can work with this project from their own window.
          What they read here goes to the service that each one uses.
        </Trans>
      }
    >
      <Say bad>{problem ?? access.error}</Say>
      {scope !== "project" ? (
        <p className="meta">
          <Trans>
            Each project is opened to other programs by itself. Choose <em>This project</em> to do
            it.
          </Trans>
        </p>
      ) : (
        mine !== undefined && (
          <div className="card rows">
            <Row label={t`What they may do`} labelFor={`${id}-does`} note={means[mine.does ?? ""]}>
              <select
                className="select"
                id={`${id}-does`}
                value={mine.does ?? ""}
                onChange={({ target }) =>
                  save(target.value === "" ? undefined : (target.value as Does), shown)
                }
              >
                <option value="">{t`Nothing`}</option>
                <option value="reads">{t({ message: "Read", context: "to do" })}</option>
                <option value="suggests">{t`Read and suggest`}</option>
                <option value="works">{t`Read, suggest and run analyses`}</option>
              </select>
            </Row>
            {mine.does !== undefined && mine.command !== undefined && (
              <div className="set-row is-text">
                <div>
                  <p className="row-title">
                    <label htmlFor={`${id}-program`}>
                      <Trans>How to connect it</Trans>
                    </label>
                  </p>
                  <p className="meta">{how[program]}</p>
                </div>
                <div className="ctl">
                  <select
                    className="select"
                    id={`${id}-program`}
                    value={program}
                    onChange={({ target }) => setProgram(target.value as Program)}
                  >
                    <option value="claude">Claude Code</option>
                    <option value="codex">Codex</option>
                    <option value="opencode">OpenCode</option>
                    <option value="other">{t`Another program`}</option>
                  </select>
                </div>
                <Command
                  key={program}
                  line={lineOf(
                    program,
                    mine.command,
                    mine.command.at(-1)?.split(/[\\/]/).at(-1) ?? "",
                  )}
                />
              </div>
            )}
            {mine.does !== undefined && libraries.length > 0 && (
              // biome-ignore lint/a11y/useSemanticElements: the mockup draws the row as a div with role="group"
              <div className="set-row is-text" role="group" aria-labelledby={`${id}-libraries`}>
                <div>
                  <p className="row-title" id={`${id}-libraries`}>
                    <Trans>Libraries they see</Trans>
                  </p>
                </div>
                <div className="outside-libs">
                  {libraries.map((library) => (
                    <label className="check-line" key={library.id}>
                      <input
                        type="checkbox"
                        checked={library.shown}
                        onChange={({ target }) =>
                          save(
                            mine.does,
                            target.checked
                              ? [...shown, library.id]
                              : shown.filter((one) => one !== library.id),
                          )
                        }
                      />
                      {library.name}
                    </label>
                  ))}
                </div>
              </div>
            )}
            {mine.does !== undefined && (
              <div className="set-row">
                <p className="meta">
                  {mine.last === undefined ? (
                    <Trans>
                      Not used yet. Start the other program and ask it about this project, with the
                      project open here.
                    </Trans>
                  ) : (
                    <Trans>
                      {last} used it {ago}. What it does is in the page Agent, in a conversation
                      with its name.
                    </Trans>
                  )}
                </p>
              </div>
            )}
          </div>
        )
      )}
    </Block>
  );
}
