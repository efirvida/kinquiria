import { Icon } from "../../ui/Icon";
import { Unavailable, unavailableBecause } from "../../ui/Unavailable";

/**
 * The dock's Agent tab of the vocabulary views (keywords.html and keyword-review.html draw the same panel):
 * present and honestly unavailable, since agent sessions have no server method. The two views differ only
 * in the words of the composer's hint, so one component serves both.
 */
export function VocabularyAgentDock({
  idPrefix,
  mentions,
}: {
  idPrefix: string;
  mentions: string;
}) {
  return (
    <>
      <div className="dock-head">
        <h2>Vocabulary</h2>
        <span className="chip">Unavailable</span>
        <button
          className="btn btn-ghost btn-icon btn-sm"
          type="button"
          aria-label="Session options"
          aria-disabled="true"
          disabled
          title={unavailableBecause("Agent session options have no server method.")}
        >
          <Icon name="more" />
        </button>
      </div>
      <div className="dock-scroll">
        <Unavailable title="Vocabulary agent">
          Agent sessions have no server method that streams a conversation.
        </Unavailable>
      </div>
      <div className="composer">
        <div className="composer-box">
          <label className="sr-only" htmlFor={`${idPrefix}-prompt`}>
            Message the agent
          </label>
          <textarea
            className="textarea"
            id={`${idPrefix}-prompt`}
            rows={2}
            placeholder={`Message the agent. Type @ to mention a ${mentions}.`}
            disabled
          />
          <div className="composer-bar">
            <label className="sr-only" htmlFor={`${idPrefix}-model`}>
              Model
            </label>
            <select className="select" id={`${idPrefix}-model`} disabled>
              <option>Model unavailable</option>
            </select>
            <button
              className="btn btn-sm btn-primary btn-icon send"
              type="button"
              aria-label="Send message"
              aria-disabled="true"
              disabled
              title={unavailableBecause("Agent messages cannot be sent without an agent service.")}
            >
              <Icon name="arrow-up" />
            </button>
          </div>
        </div>
        <p className="composer-hint">Agent messaging is not yet available.</p>
      </div>
    </>
  );
}
