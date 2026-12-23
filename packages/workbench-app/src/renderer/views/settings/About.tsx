import { Trans } from "@lingui/react/macro";
import { PRODUCT_NAME, PRODUCT_VERSION } from "../../product";

/** Settings › About (settings-about.html). */
export function About() {
  return (
    <>
      <header className="set-head">
        <h1>
          <Trans>About</Trans>
        </h1>
        <p className="muted">
          <Trans>
            {PRODUCT_NAME}: from first question to scientific work. Human-led. AI-assisted.
          </Trans>
        </p>
      </header>
      <section className="set-section" id="version" aria-labelledby="version-title">
        <div className="sec-head">
          <div className="grow">
            <h2 className="sec-title" id="version-title">
              <Trans>Version</Trans>
            </h2>
          </div>
        </div>
        <ul className="rows card" aria-labelledby="version-title">
          <li>
            <div className="grow">
              <p className="row-title">
                {PRODUCT_NAME} {PRODUCT_VERSION}
              </p>
            </div>
          </li>
        </ul>
      </section>
    </>
  );
}
