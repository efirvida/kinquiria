import type { Page } from "@playwright/test";
import { AGENT_SCREENS } from "./agent-parity.ts";
import { LEDGER_SCREENS } from "./ledger-parity.ts";
import { REVIEW_SCREENS } from "./review-screens.ts";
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
  /** No model is connected in this state. */
  readonly offline?: boolean;
  seed(app: LibraryApp): Promise<void>;
  open(page: Page, app: LibraryApp): Promise<void>;
  /** What is pressed in the mockup, when the state has no address of its own. */
  mock?(mockup: Page): Promise<void>;
}

/** The pages of Claims and of the Agent (U6). */
export const PLACE_SCREENS: readonly PlaceScreen[] = [...LEDGER_SCREENS, ...AGENT_SCREENS, ...REVIEW_SCREENS];
