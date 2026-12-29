/**
 * What a kind of remote service is to the application (ADR-0108 decision 13). A service is what the person adds: it says
 * what its form asks for and what it needs here, as data that the interface draws. Its backends are who does the work: the
 * first that recognises a computer is the one that is used with it. Nothing outside of this folder asks for one by its name:
 * it asks for its traits.
 *
 * To add one: a file here with the service and its backends, a line in `registry.ts`, and its case in the tests of the
 * contract (`services.test.ts`).
 */

import type { SignIn } from "../colab-sign-in.js";
import type { Need, RemoteSettings, RemoteTraits, ServiceOffer } from "../computers-methods.js";
import type { FarPlace } from "../far-place.js";
import type { PlaceFiles } from "../places/place-files.js";
import type { PlaceMachine } from "../places/place-machine.js";
import type { PlaceModules } from "../places/place-modules.js";
import type { PlaceQueue } from "../places/place-queue.js";
import type { PlaceRuns } from "../places/place-runs.js";
import type { PlaceTerminal } from "../places/place-terminal.js";

export interface Backend {
  /** Kept with each computer and each job: it is never changed. */
  readonly kind: string;
  readonly traits: RemoteTraits;
  readonly place: FarPlace;
  /** The files of one of its computers (ADR-0108, decision 14); without it, no analysis can be in a folder of there. */
  readonly files?: (name: string) => PlaceFiles;
  /** What is run in a folder of there; without it, its files are only opened and changed. */
  readonly runs?: PlaceRuns;
  /** What the person does with all the jobs of their account; without it, those of others are only seen. */
  readonly queue?: PlaceQueue;
  /** Its modules, where it can have them. */
  readonly modules?: PlaceModules;
  /** A terminal in a folder of there, for the person. */
  readonly terminals?: PlaceTerminal;
  /** Its folder is in a machine that is given for it; without it, its folders are always there. */
  readonly machine?: PlaceMachine;
  /** What the agent has to know to use it well, in English. */
  readonly guide: string;
}

export interface RemoteService {
  /** What the interface draws to add one. */
  readonly offer: ServiceOffer;
  /** In the order in which they are asked whether a computer is theirs. */
  readonly backends: readonly Backend[];
  /** Puts in their fields what was pasted in one of them. */
  readonly spread?: (written: RemoteSettings) => RemoteSettings;
  /** What is written, as it is kept; or refuses it, with what is wrong in words. */
  readonly check: (written: RemoteSettings) => RemoteSettings;
  /** The settings of a computer that was kept before it had any. */
  readonly settingsOf?: (name: string) => RemoteSettings;
  /** From now on this computer is reached in this way; with nothing, it is forgotten. */
  readonly use?: (name: string, settings: RemoteSettings | undefined) => void;
  /** The line that connects in the same way, or what does it, for the page of the computer. */
  readonly line?: (settings: RemoteSettings) => string;
  /** A refusal of this service that is a step the person has to do first. */
  readonly missing?: (error: unknown) => readonly Need[] | undefined;
  /** The same steps, once it answers. */
  readonly met?: (version: string) => readonly Need[];
  /** The person signs in from the interface, on a page of whose account it is. */
  readonly signIn?: SignIn;
  /** The application ends. */
  readonly close?: () => void;
  /** Says more of why it could not connect. */
  readonly explain?: (error: unknown, settings: RemoteSettings) => unknown;
}
