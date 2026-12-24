import { useLingui } from "@lingui/react/macro";
import { useRef, useState } from "react";
import { Asking } from "../../../ui/Asking";
import { type Model, useModels } from "../useModels";
import type { Reviewer } from "./review-model";

/** A speciality of the panel: a written profile, not a new kind of agent (ADR-0079 decision 3). */
export function ReviewerDialog({
  reviewer,
  models,
  onSave,
  onCancel,
}: {
  reviewer: Reviewer | undefined;
  /** The models Settings gives to reviewing. */
  models: readonly Model[];
  onSave(next: Omit<Reviewer, "id">): Promise<void>;
  onCancel(): void;
}) {
  const { t } = useLingui();
  const { nameOf } = useModels({});
  const own = reviewer?.by.kind === "model" ? reviewer.by.model : undefined;
  const key = (model: Model) => `${model.provider}/${model.id}`;
  const offered = [
    ...(own === undefined || models.some((one) => key(one) === key(own)) ? [] : [own]),
    ...models,
  ];
  const [name, setName] = useState(reviewer?.name ?? "");
  const [knows, setKnows] = useState(reviewer?.knows ?? "");
  const [asks, setAsks] = useState(reviewer?.asks.join("\n") ?? "");
  const [model, setModel] = useState(() => {
    const first = own ?? offered[0];
    return first === undefined ? "" : key(first);
  });
  const box = useRef<HTMLInputElement>(null);
  return (
    <Asking
      title={reviewer === undefined ? t`Add a speciality` : t`Edit ${reviewer.name}`}
      go={reviewer === undefined ? t`Add` : t`Save`}
      onCancel={onCancel}
      onGo={async () => {
        const played = offered.find((one) => key(one) === model);
        if (name.trim() === "" || played === undefined) {
          box.current?.focus();
          return;
        }
        await onSave({
          name: name.trim(),
          knows: knows.trim(),
          asks: asks
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line !== ""),
          reads: reviewer?.reads ?? [],
          by: { kind: "model", model: played },
        });
      }}
    >
      <div className="dialog-field">
        <label className="field-label" htmlFor="rv-name">
          {t`Speciality`}
        </label>
        <input
          className="input"
          id="rv-name"
          ref={box}
          data-autofocus
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor="rv-knows">
          {t`What it knows`}
        </label>
        <textarea
          className="textarea"
          id="rv-knows"
          rows={2}
          value={knows}
          onChange={(event) => setKnows(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor="rv-asks">
          {t`What it always asks, one question on each line`}
        </label>
        <textarea
          className="textarea"
          id="rv-asks"
          rows={3}
          value={asks}
          onChange={(event) => setAsks(event.target.value)}
        />
      </div>
      <div className="dialog-field">
        <label className="field-label" htmlFor="rv-model">
          {t`Model`}
        </label>
        <select
          className="select"
          id="rv-model"
          value={model}
          onChange={(event) => setModel(event.target.value)}
        >
          {offered.map((one) => (
            <option key={key(one)} value={key(one)}>
              {nameOf(one.id)}
            </option>
          ))}
        </select>
      </div>
    </Asking>
  );
}
