import components from "virtual:components";
import { Trans, useLingui } from "@lingui/react/macro";
import { useState } from "react";
import { PRODUCT_NAME } from "../../product";
import { saveFile } from "../../ui/chart-export";
import { Fold } from "../../ui/Fold";
import { Icon } from "../../ui/Icon";
import { componentsWith, noticesOf } from "./components";
import { SetDialog } from "./page";

/** The licences of what the application carries inside (settings-about.html #dlg-notices). */
export default function ComponentLicences({ onClose }: { onClose(): void }) {
  const { t } = useLingui();
  const [words, setWords] = useState("");
  const { all, texts } = components;
  const shown = componentsWith(all, words);
  return (
    <SetDialog id="dlg-notices" title={t`Licences of the components`} onClose={onClose}>
      <div className="field result-line">
        <Icon name="search" />
        <input
          className="input"
          type="search"
          aria-label={t`Search components`}
          placeholder={t`Search ${all.length} components`}
          value={words}
          onChange={(event) => setWords(event.target.value)}
          data-autofocus=""
        />
      </div>
      <div className="result-line notices">
        {shown.map(({ name, version, licence, text }) => (
          <Fold
            key={`${name} ${version}`}
            label={name}
            end={<span className="meta">{licence}</span>}
          >
            <pre>
              {text === undefined
                ? t`This component brings no text of its licence.`
                : `${version}\n\n${texts[text]}`}
            </pre>
          </Fold>
        ))}
        {shown.length === 0 && (
          <p className="meta">
            <Trans>No component has those words.</Trans>
          </p>
        )}
      </div>
      <div className="dialog-actions">
        <button
          className="btn"
          type="button"
          onClick={() => saveFile(`${PRODUCT_NAME}-licences.txt`, noticesOf(components))}
        >
          <Trans>Save as a file…</Trans>
        </button>
        <button className="btn" type="button" onClick={onClose}>
          <Trans>Done</Trans>
        </button>
      </div>
    </SetDialog>
  );
}
