import type { Page } from "@playwright/test";
import { AGENT_SCREENS } from "./agent-parity.ts";
import { COMPUTER_SCREENS } from "./computers-parity.ts";
import { DEPOSIT_SCREENS } from "./deposit-parity.ts";
import { FAR_FOLDER_SCREENS } from "./far-folder-parity.ts";
import { FAR_NOTEBOOK_SCREENS } from "./far-notebook-parity.ts";
import { FAR_SCRIPT_SCREENS } from "./far-script-parity.ts";
import { KEPT_RESULTS_SCREENS } from "./kept-results-parity.ts";
import { LEDGER_SCREENS } from "./ledger-parity.ts";
import { PROBLEM_SCREENS } from "./problems-parity.ts";
import { STUDY_PLAN_SCREENS } from "./study-plan-parity.ts";
import { REVIEW_SCREENS } from "./review-screens.ts";
import { SYSTEMATIC_SCREENS } from "./systematic-parity.ts";
import type { AgentScript, AgentScripts, LibraryApp } from "./library-app.ts";

/** One state of a page, as a person reaches it. A state shares the allowances of its page (`page`) and can have entries of its own. */
export interface PlaceScreen {
  readonly screen: string;
  /** The page at rest, whose allowances the state takes. */
  readonly page: string;
  readonly mockup: string;
  readonly mockupHash: string;
  readonly route: string;
  /** What the agent answers in this state. */
  readonly script?: AgentScript | AgentScripts;
  seed(app: LibraryApp): Promise<void>;
  open(page: Page, app: LibraryApp): Promise<void>;
  /** What is pressed in the mockup, when the state has no address of its own. */
  mock?(mockup: Page): Promise<void>;
}

/** The pages of Claims and of the Agent (U6), the systematic review of the Library (ADR-0019), and the kept results of Analysis. */
export const PLACE_SCREENS: readonly PlaceScreen[] = [...LEDGER_SCREENS, ...PROBLEM_SCREENS, ...STUDY_PLAN_SCREENS, ...AGENT_SCREENS, ...REVIEW_SCREENS, ...SYSTEMATIC_SCREENS, ...KEPT_RESULTS_SCREENS, ...DEPOSIT_SCREENS, ...COMPUTER_SCREENS, ...FAR_FOLDER_SCREENS, ...FAR_NOTEBOOK_SCREENS, ...FAR_SCRIPT_SCREENS];
