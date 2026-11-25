import { Icon } from "../../ui/Icon";
import { unavailable } from "../../ui/Unavailable";

const NO_PROPOSALS = "Agent proposals on data files are not available yet";

/**
 * The Agent tab of the Files dock, drawn as the mockup draws it: the session's heading, the
 * proposal card with its three decisions, and the message box. The server has no session or
 * proposal bound to a file yet, so every control is present and says so (CLAUDE.md rule 1).
 */
export function DockAgent({
  file,
  idle = false,
}: {
  file: string | undefined;
  /** The viewer's own dock (the manuscript's) draws the Agent tab as files-manuscript.html does: no session and no proposal yet. */
  idle?: boolean;
}) {
  return (
    <div className="dock-body" role="tabpanel" id="panel-dock-agent" aria-label="Agent">
      <div className="dock-head">
        <h2>{file === undefined || idle ? "Agent" : `Check ${file}`}</h2>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Session options"
          {...unavailable("Session options")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll">
        {!idle && (
          <article className="proposal" aria-label="Agent proposal">
            <div className="proposal-head">
              <Icon name="sparkle" className="ico-agent" />
              <span className="label">Agent proposes</span>
            </div>
            <p className="proposal-text">{NO_PROPOSALS}.</p>
            <div className="card-actions">
              <button
                className="btn btn-sm btn-primary"
                type="button"
                {...unavailable("Accept a proposal on a data file")}
              >
                <Icon name="check" />
                Accept
              </button>
              <button
                className="btn btn-sm"
                type="button"
                {...unavailable("Reject a proposal on a data file")}
              >
                Reject
              </button>
              <button
                className="btn btn-sm btn-ghost"
                type="button"
                {...unavailable("Discuss a proposal on a data file")}
              >
                <Icon name="comment" />
                Discuss
              </button>
            </div>
          </article>
        )}
      </div>
      <div className="composer">
        <div className="composer-box">
          <label className="sr-only" htmlFor="dock-prompt">
            Message the agent
          </label>
          <textarea
            className="textarea"
            id="dock-prompt"
            rows={2}
            placeholder="Message the agent. Type @ to mention a file, claim or reference."
            {...unavailable("Messaging the agent about a file")}
            disabled
          />
          <div className="composer-bar">
            <label className="sr-only" htmlFor="dock-model">
              Model
            </label>
            <select
              className="select"
              id="dock-model"
              {...unavailable("Choosing the model for a file session")}
              disabled
            >
              <option>No session</option>
            </select>
            <label className="sr-only" htmlFor="dock-thinking">
              Thinking level
            </label>
            <select
              className="select"
              id="dock-thinking"
              {...unavailable("Choosing the thinking level for a file session")}
              disabled
            >
              <option>No session</option>
            </select>
            <button
              className="btn btn-sm btn-primary btn-icon send"
              type="button"
              aria-label="Send message"
              {...unavailable("Sending a message about a file")}
              disabled
            >
              <Icon name="arrow-up" />
            </button>
          </div>
        </div>
        <p className="composer-hint">Enter to send · Shift+Enter for a new line</p>
      </div>
    </div>
  );
}
