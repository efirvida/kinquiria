// biome-ignore-all lint/a11y/noNoninteractiveTabindex: a region that scrolls must be reachable by keyboard
import { Trans, useLingui } from "@lingui/react/macro";
import { Fragment, useState } from "react";
import { Icon } from "../../ui/Icon";
import { Modal } from "../../ui/Modal";

/** The keys of a row as the mockup writes them: two spaces between keys, and the word "or" between two ways. */
function Keys({ keys }: { keys: string }) {
  const { t } = useLingui();
  return (
    <dd>
      {keys.split("  ").map((key, at) => (
        <Fragment key={key}>
          {at > 0 && " "}
          {key === "or" ? t`or` : <kbd>{key}</kbd>}
        </Fragment>
      ))}
    </dd>
  );
}

/** Every command of a notebook and its key (notebook.html#keys; Ctrl+Shift+H): JupyterLab's own (ADR-0064). */
export function KeysDialog({ onClose }: { onClose(): void }) {
  const { t } = useLingui();
  const [query, setQuery] = useState("");
  const groups: readonly (readonly [string, readonly (readonly [string, string])[]])[] = [
    [
      t`Run`,
      [
        [t`Run the cell`, "Ctrl+Enter"],
        [t`Run it and go on`, "Shift+Enter"],
        [t`Run it and add one below`, "Alt+Enter"],
        [t`Interrupt`, "I  I"],
        [t`Restart`, "0  0"],
      ],
    ],
    [
      t`Move and select`,
      [
        [t`Cell above, below`, "↑ ↓  or  K J"],
        [t`Select more cells`, "Shift+↑  Shift+↓"],
        [t`Select to the top, the end`, "Shift+Home  Shift+End"],
        [t`Select all cells`, "Ctrl+A"],
        [t`Write in the cell`, "Enter"],
        [t`Leave the cell`, "Esc  or  Ctrl+M"],
      ],
    ],
    [
      t`Add and change`,
      [
        [t`Code above, below`, "A  B"],
        [t`Heading above, below`, "Shift+A  Shift+B"],
        [t`Make it code, text, plain`, "Y  M  R"],
        [t`Make it a heading`, "1 … 6"],
        [t`Split at the cursor`, "Ctrl+Shift+-"],
        [t`Merge the selected cells`, "Shift+M"],
        [t`Merge with the one above`, "Ctrl+Backspace"],
        [t`Merge with the one below`, "Ctrl+Shift+M"],
      ],
    ],
    [
      t`Edit cells`,
      [
        [t`Cut, copy`, "X  C"],
        [t`Paste below, above`, "V  Shift+V"],
        [t`Delete`, "D  D"],
        [t`Undo, redo`, "Z  Shift+Z"],
        [t`Move up, down`, "Ctrl+Shift+↑  ↓"],
      ],
    ],
    [
      t`Show and hide`,
      [
        [t`Output of the cell`, "O"],
        [t`Scroll a long output`, "Shift+O"],
        [t`Line numbers`, "Shift+L"],
        [t`Text beside its source`, "Shift+R"],
        [t`Fold, unfold a heading`, "←  →"],
        [t`Fold, unfold all headings`, "Ctrl+Shift+←  →"],
      ],
    ],
    [
      t`While writing`,
      [
        [t`Complete, or indent`, "Tab"],
        [t`Help on a function, or less indent`, "Shift+Tab"],
        [t`Save the notebook`, "Ctrl+S"],
      ],
    ],
  ];
  const wanted = query.trim().toLowerCase();
  const shown = groups
    .map(
      ([name, rows]) =>
        [
          name,
          rows.filter(([what, keys]) => `${what} ${keys}`.toLowerCase().includes(wanted)),
        ] as const,
    )
    .filter(([, rows]) => rows.length > 0);
  return (
    <Modal title={t`Commands and keys`} className="an-dialog is-wide" onCancel={onClose}>
      <p className="dialog-note">
        <Trans>
          The keys of JupyterLab. Those of one letter work when you are not writing in a cell: press
          Esc first.
        </Trans>
      </p>
      <div className="field dialog-field">
        <Icon name="search" />
        <label className="sr-only" htmlFor="keys-q">
          <Trans>Find a command</Trans>
        </label>
        <input
          className="input"
          id="keys-q"
          type="search"
          data-autofocus
          placeholder={t`Find a command`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <section className="an-keys" tabIndex={0} aria-label={t`Commands`}>
        <div className="an-cols">
          {shown.map(([name, rows]) => (
            <section key={name}>
              <h3 className="section-label">{name}</h3>
              <dl>
                {rows.map(([what, keys]) => (
                  <div key={what}>
                    <dt>{what}</dt>
                    <Keys keys={keys} />
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        {shown.length === 0 && (
          <p className="meta an-none">
            <Trans>No command matches.</Trans>
          </p>
        )}
      </section>
    </Modal>
  );
}
