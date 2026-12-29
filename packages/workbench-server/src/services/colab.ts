/** Google Colab, through Google's own program, with the account of the person. */
import { colabMachine } from "../colab-machine.js";
import { COLAB, colabPlace, MACHINES } from "../colab-place.js";
import type { Need } from "../computers-methods.js";
import { MethodError, toSay } from "../errors.js";
import { terminalBySsh } from "../places/place-terminal.js";
import { runsBySsh } from "../places/run-lines.js";
import { filesBySsh } from "../places/sftp-files.js";
import type { RemoteService } from "./service.js";

const PROGRAM = "google-colab-cli";
const program = toSay("The program of Google, colab");
const account = toSay("Your Google account");
const later = toSay(
  "After the program. The password is only for Google: it is not asked or kept here.",
);

/** What this computer has of what it needs. Each line is run by the person, never by the application. */
function steps(code: string | undefined): readonly Need[] | undefined {
  const waiting: Need = { title: account, done: false, note: { text: later }, lines: [] };
  switch (code) {
    case "uv_missing":
      return [
        {
          title: program,
          done: false,
          note: {
            text: toSay(
              "It is installed with uv, and neither is on this computer. Run these in a terminal, one after the other:",
            ),
          },
          lines: [
            "curl -LsSf https://astral.sh/uv/install.sh | sh",
            `~/.local/bin/uv tool install ${PROGRAM}`,
          ],
        },
        waiting,
      ];
    case "colab_missing":
      return [
        {
          title: program,
          done: false,
          note: { text: toSay("It is not on this computer. Run this in a terminal:") },
          lines: [`uv tool install ${PROGRAM}`],
        },
        waiting,
      ];
    case "colab_signed_out":
      return [
        { title: program, done: true, note: { text: toSay("It is here.") }, lines: [] },
        {
          title: account,
          done: false,
          note: {
            text: toSay(
              "A page of Google opens in your browser. Sign in there, and it shows a code: paste it here. The password is only for Google: it is not asked or kept here.",
            ),
          },
          lines: [],
          signIn: true,
        },
      ];
  }
  return undefined;
}

export function colabService(
  options: Parameters<typeof colabPlace>[0] & { readonly ssh?: string },
): RemoteService {
  const { signIn, machine: ofGoogle, ...place } = colabPlace(options);
  const { shell, close, ...machine } = colabMachine({
    ...options,
    name: COLAB,
    program: ofGoogle,
    kinds: MACHINES,
  });
  return {
    signIn,
    close,
    offer: {
      id: "colab",
      name: COLAB,
      only: COLAB,
      note: toSay(
        "Each job has a machine of Google, with your Google account. The files that the job needs go to Google. The machine ends with the job.",
      ),
      fields: [],
      needs: [
        { title: program, done: false, note: { text: toSay("Looking…") }, lines: [] },
        { title: account, done: false, note: { text: later }, lines: [] },
      ],
    },
    backends: [
      {
        kind: "colab",
        place,
        machine,
        files: filesBySsh(shell),
        runs: runsBySsh(shell),
        terminals: terminalBySsh(shell),
        traits: {
          runsOn: "own-machines",
          program: "colab",
          voice: "Colab",
          holder: "Google",
          takesEnvironment: false,
          about: toSay(
            "Each job has a machine of its own, which ends with it. Google gives CPU and T4 to any account when there are some free. The others need a plan that you pay.",
          ),
        },
        guide:
          "Google Colab: each job has a machine of its own, and what it calls queues are the machines. CPU and T4 are given to any account when there are some free, the others only with a paid plan; cores or memory of 0 are not known before the machine is given, and asking for them changes nothing. It has its own Python, with internet, numpy, scipy, pandas, matplotlib and the usual packages of machine learning; `before` can be `pip install -q` of another, and `environment` is not for it. The files that are sent go to Google: say it to the person when the data may be private. The person can also have a machine as a folder of the analysis: that one stays between runs, begins empty, and all its files are lost when it ends: Google ends one that nobody uses, so after some hours it may not be there. What matters is copied to the project.",
      },
    ],
    check: () => ({}),
    missing: (error) => (error instanceof MethodError ? steps(error.code) : undefined),
    met: (version) => [
      {
        title: program,
        done: true,
        note: { text: toSay("It is here, {version}."), values: { version } },
        lines: [],
      },
      { title: account, done: true, note: { text: toSay("You are signed in.") }, lines: [] },
    ],
  };
}
