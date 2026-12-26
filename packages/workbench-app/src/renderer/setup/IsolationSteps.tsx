import { Trans } from "@lingui/react/macro";
import { Command } from "../ui/Command";
import type { Readiness } from "./setup-items";

/** The profile that lets bubblewrap, and nothing else, make what Ubuntu forbids to every program (its release notes show the form). */
export const ALLOW_BUBBLEWRAP = [
  "printf 'abi <abi/4.0>,\\ninclude <tunables/global>\\nprofile bwrap /usr/bin/bwrap flags=(unconfined) {\\n  userns,\\n}\\n' | sudo tee /etc/apparmor.d/bwrap",
  "sudo systemctl reload apparmor",
] as const;

/** What to run so that the agent's commands can be isolated on this computer: to install bubblewrap, or to let it work. */
export function IsolationSteps({ on }: { on: Readiness }) {
  if (on.sandbox.problem === "forbidden")
    return (
      <>
        <p className="meta">
          <Trans>
            bubblewrap is installed, and the system does not let it work. To allow it, and no other
            program, run these in a terminal and come back:
          </Trans>
        </p>
        {ALLOW_BUBBLEWRAP.map((line) => (
          <Command key={line} line={line} />
        ))}
      </>
    );
  const { isolation } = on.system;
  return isolation === undefined ? null : (
    <>
      <p className="meta">
        <Trans>Run this in a terminal and come back:</Trans>
      </p>
      <Command line={isolation} />
    </>
  );
}
