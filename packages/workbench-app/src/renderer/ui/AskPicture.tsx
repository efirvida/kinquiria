import { useLingui } from "@lingui/react/macro";
import { type ReactNode, useState } from "react";
import { messageOf, useEvent, useRequest } from "../bridge/bridge";
import { MODEL_NOT_CHOSEN } from "../bridge/refusal";
import { Reason, useAgentModel, useHasModel } from "./AgentModel";
import { Ask } from "./Ask";
import { Icon } from "./Icon";
import { useOnline } from "./useOnline";

/** The longer side of a picture that is sent: models look at no more than this. */
const LONGEST = 1568;

/** A picture as it is sent, a PNG as a data URL. */
export function pngOf(whole: HTMLCanvasElement): string {
  const scale = Math.min(1, LONGEST / Math.max(whole.width, whole.height));
  if (scale === 1) return whole.toDataURL("image/png");
  const small = document.createElement("canvas");
  small.width = Math.round(whole.width * scale);
  small.height = Math.round(whole.height * scale);
  small.getContext("2d")?.drawImage(whole, 0, 0, small.width, small.height);
  return small.toDataURL("image/png");
}

/**
 * Asks the agent about one picture, after showing what is sent and to whom (chart-data.html #permission, #offline; reader.html
 * #extract-permission). With no model it is not there; with one that cannot be used now the button says why.
 */
export function AskPicture({
  label,
  note,
  refused,
  draw,
  send,
  className,
  children,
}: {
  /** The words of the button. */
  label: string;
  /** What the agent does with the picture, and what it does not. */
  note: string;
  /** The heading when it could not. */
  refused: string;
  /** The picture, a PNG as a data URL: what is shown is what is sent. */
  draw(): string | Promise<string>;
  send(picture: string): Promise<void>;
  className: string;
  /** How the reason that it cannot be asked is said. */
  children(why: ReactNode): ReactNode;
}) {
  const { t } = useLingui();
  const { data: looker, reload } = useRequest("pictures.looker", {});
  useEvent("providers.changed", reload);
  const online = useOnline();
  const model = useAgentModel();
  const [picture, setPicture] = useState<string>();
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState<string>();
  const why: ReactNode =
    !online && looker?.local !== true ? (
      t`The agent needs a model, and there is no network. Everything else works.`
    ) : model.state === "blocked" ? (
      t`${model.why} Everything else works.`
    ) : looker?.reason !== undefined ? (
      <Reason text={MODEL_NOT_CHOSEN} />
    ) : undefined;
  const drawn = useHasModel();
  const provider = looker?.provider ?? "";
  const ready = why === undefined && looker !== undefined;
  const close = () => {
    setPicture(undefined);
    setFailure(undefined);
  };
  const run = async (sent: string) => {
    setWorking(true);
    setFailure(undefined);
    try {
      await send(sent);
      close();
    } catch (error) {
      setFailure(messageOf(error));
    } finally {
      setWorking(false);
    }
  };
  if (!drawn) return null;
  return (
    <>
      <div className={className}>
        <button
          className="btn btn-sm btn-ask"
          type="button"
          aria-disabled={!ready || undefined}
          onClick={() => {
            if (ready) void Promise.resolve(draw()).then(setPicture);
          }}
        >
          <Icon name="sparkle" />
          {label}
        </button>
      </div>
      {why !== undefined && children(why)}
      {picture !== undefined && (
        <Ask
          title={t`Send this picture to ${provider}?`}
          note={note}
          wide
          error={failure === undefined ? undefined : [refused, failure]}
          actions={[
            { label: t`Don’t send`, focus: true, run: close },
            {
              label: working ? t`Reading…` : t`Send the picture`,
              look: "primary",
              busy: working,
              run: () => void run(picture),
            },
          ]}
          onCancel={close}
        >
          <div className="ask-shot" role="img" aria-label={t`The picture that would be sent`}>
            <img src={picture} alt="" />
          </div>
        </Ask>
      )}
    </>
  );
}
