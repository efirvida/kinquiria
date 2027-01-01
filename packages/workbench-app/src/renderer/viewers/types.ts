import type { TextEncoding } from "@kinquiria/formats";
import type { MethodName, Methods } from "@kinquiria/workbench-server/protocol";
import type { ComponentType, ReactNode } from "react";
import type { IconName } from "../ui/Icon";
import type { Insertable } from "../ui/into-manuscript";
import type { MenuRow } from "../ui/Menu";
import type { StatusItem } from "../ui/StatusBar";
import type { Caret, EditorCompletions, EditorMarker } from "../ui/TextEditor";

/** What the server read a file as (`files.read2`): the variants are told apart by `format`. */
export type DocumentRead = Methods["files.read2"]["result"];
export type FormatId = DocumentRead["format"];
export type CsvRead = Extract<DocumentRead, { format: "csv" }>;
export type Dispose = () => void;
export type { StatusItem };

/**
 * The shared buffer of one open file (ADR-0060 §5). Every mode and viewer of the tab edits this
 * handle, never a private copy, and the host saves it: one path for save and for conflicts.
 */
export interface DocumentHandle {
  readonly path: string;
  readonly format: FormatId;
  /** What the server said when the file was read: facts, size, media type, and `limit` when it is not offered whole. */
  readonly read: DocumentRead;
  /** The revision the buffer is based on; a save is made at it. */
  readonly revision: string;
  /** The buffer of a text format: the text as the person has it. Absent for bytes, for JSON formats and above the limit. */
  readonly text: string | undefined;
  /** How the text is written on disk, and how a save will write it. */
  readonly encoding: TextEncoding;
  readonly dirty: boolean;
  /** The viewer it opens with: the person's choice for this tab, else what the server chose (ADR-0060 §3). */
  readonly viewer: string | undefined;
  /** The file changed outside under the person's unsaved text; `revision` is the one found on disk. */
  readonly conflict: { readonly revision: string } | undefined;
  readonly saving: boolean;
  /** Why the last save failed, in words. */
  readonly failure: string | undefined;
  setText(text: string): void;
  /** Writes the text this way from the next save on. */
  setEncoding(encoding: TextEncoding): void;
  /** Saves at the base revision, or at `overwrite` when the person chose to keep theirs over a conflict. */
  save(overwrite?: string): Promise<void>;
  /** Reads the file again and drops the buffer. */
  reload(): Promise<void>;
}

/** A section the viewer adds to the side panel, under the tree (ADR-0060 Open item 2: the Outline of files-manuscript.html). */
export interface SectionContribution {
  readonly id: string;
  readonly label: string;
  readonly children: ReactNode;
}

/** The rows of the "…" menu that the host owns, for a viewer to put where its mockup has them. */
export interface HostRows {
  readonly openIn: MenuRow;
  /** Absent when only one viewer opens the file. */
  readonly openAs: readonly MenuRow[];
  readonly copyPath: MenuRow;
  /** What differs from another text. */
  readonly compare: MenuRow;
  readonly show: MenuRow;
}

/**
 * What a viewer adds to the host's slots while it is open (ADR-0060 §4). The host draws each slot where the mockup draws
 * it; the viewer never draws chrome of its own outside its body.
 *
 * Deviation from §4, recorded in the ADR: the built-in viewers contribute React nodes for the content of a slot. A
 * plugin viewer behind a frame (§9) will contribute data only, over `postMessage`, through the same slots.
 */
export interface LiveContributions {
  readonly sections?: readonly SectionContribution[];
  /** The ways to show the file ("Show as"), in the row of the tabs. */
  readonly modes?:
    | {
        readonly list: readonly { readonly id: string; readonly label: string }[];
        readonly on: string;
        select(id: string): void;
      }
    | undefined;
  /** Buttons in the row of the tabs, before the "…" (the state of the manuscript's PDF). */
  readonly toolbar?: ReactNode;
  /** The "…" of the open file; without it the host draws its own rows. */
  readonly menu?: { readonly name: string; rows(host: HostRows): readonly MenuRow[] };
  /** The kind of file in the status bar, with the menu "This file" when it has one. */
  readonly kind?: { readonly text: string; readonly title?: string; rows?(): readonly MenuRow[] };
  /** What the Details say of the file, in place of what the server alone knows. */
  readonly size?: string;
  readonly text?: string;
  readonly facts?: readonly (readonly [string, string])[];
  /** The names of the columns of a table, for the Details to say what each is (ADR-0097). */
  readonly columns?: readonly string[];
  /** What is selected in the file, in the Details above what is said of the file itself. */
  readonly details?: ReactNode;
  /** The work of this viewer, in a tab of the dock that it draws whole: the steps of a chart that is read, in the place of the Details, or the columns of a chart that is drawn, beside them. */
  readonly work?: {
    readonly label: string;
    readonly icon: IconName;
    readonly panel: ReactNode;
    readonly besideDetails?: boolean;
  };
  /** What waits for a decision of the person in this file: the Review tab, there only while this is. */
  readonly review?: { readonly count: number; readonly panel: ReactNode } | undefined;
  /** The notes made on this file, in a tab of their own, which is the one it opens on (ADR-0056). */
  readonly notes?: { readonly panel: ReactNode } | undefined;
  /** The versions of this file (ADR-0086): the last tab of the dock. */
  readonly versions?: { readonly panel: ReactNode } | undefined;
  /** The viewer saves the file after a pause: no Save button. */
  readonly savesItself?: boolean;
  /** At the left of the status bar, after the host's own items. */
  readonly status?: readonly StatusItem[];
}

export interface NotSaved {
  readonly path: string;
  /** It changed outside: the person has a version to choose. */
  readonly conflict: boolean;
  readonly reason: string;
}

/** The open files of the project, for work that is about more than the one on screen (the build of a manuscript). */
export interface OpenDocuments {
  /** Saves every one of `paths` that has text not saved; what it says is the first that could not be, and why. */
  saveAll(paths: readonly string[]): Promise<NotSaved | undefined>;
  request<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
}

/** A name a viewer asks the person for. */
export interface Naming {
  readonly label: string;
  /** What the field starts with. */
  readonly value: string;
  readonly help: string;
  /** Enter: what it answers is why the name was not taken, in words; nothing when it was, and the field closes. */
  submit(name: string): Promise<string | undefined>;
  /** The field closed, with a name taken or without. */
  closed(): void;
}

/** What a viewer may ask of the host. Data in, data out, so a viewer can later run behind a frame. */
/** What helps to write a text where its place knows more than the text. */
export interface TextHelp {
  /** The languages of the texts it is for. */
  readonly languages: readonly string[];
  complete(source: string, cursor: number): Promise<EditorCompletions | undefined>;
  check(source: string): readonly EditorMarker[];
}

export interface HostApi {
  /** The person is in this viewer: with two files side by side, a key of the page acts on one of them. */
  isCurrent(): boolean;
  /** Adds the viewer's pieces to the host's slots; the returned function takes them away, and a new call replaces them. */
  contribute(contributions: LiveContributions): Dispose;
  request<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  /** Where the caret is, for the status bar's "Ln, Col" (1-based); `undefined` when the viewer has none to show. */
  publishSelection(selection: Caret | undefined): void;
  /** Which cells are selected in a table, as an RFC 7111 fragment, so that “this” means them to the agent. */
  publishCells(cells: string | undefined): void;
  /** Asks the agent in the dock about the open file, or about `selection` of it; without a task the person writes it. Whether it was asked. */
  ask(task: string | undefined, selection?: string): Promise<boolean>;
  /**
   * Asks the agent in the conversation of the open file with a request of its own, which gets the id of the conversation. The
   * Agent tab is shown when the request was taken; when it was refused, this rejects.
   */
  askWith(send: (sessionId: string) => Promise<unknown>): Promise<void>;
  /** Shows a tab of the dock, also when the dock is hidden. */
  showDock(tab: "agent" | "details" | "review" | "notes" | "versions" | "work"): void;
  /** Opens a file of the project, at a line when one is given: a table then opens as its text. */
  openAt(path: string, line?: number): void;
  /** Opens a manuscript and its window to put something of the project in, with this one chosen. */
  insertInto(path: string, what: Insertable): void;
  /** Takes the person to the place where a file is worked on, with the question the host asks for it. */
  leaveTo(place: Workspace, path: string, make?: "notebook" | "script", cell?: CellPlace): void;
  /** The same question, for a place that opens something else than a file of the project (a claim, a source). */
  leaveFor(place: string, go: () => void): void;
  /** Opens the check before submitting of a manuscript, beside the tab of its file. */
  openCheck(path: string): void;
  /** Opens a file as it was in one of its versions, to read, in a tab of its own; `beside`: at the other side of the text. */
  openVersion(
    version: {
      readonly path: string;
      readonly id: string;
      readonly at: string;
      readonly name?: string;
    },
    beside?: boolean,
  ): void;
  /** Looks for these words in the files of the project. */
  search(words: string): void;
  /** Asks the person for a name, in the one field a name is typed in (over the tree of the files). */
  name(asked: Naming): void;
  /** The files that are open, whichever is on screen. */
  readonly files: OpenDocuments;
  /** Shows the open file as its text. */
  openAsText(): void;
  /** Hands the file to the application of the system; `undefined` where there is none to ask (the browser build). */
  readonly openInSystem: (() => void) | undefined;
  /** Opens a page of the web in the person's browser. */
  openPage(url: string): void;
  /** What the place of these files knows of what can be written in them. */
  readonly help?: TextHelp | undefined;
}

/** What a text needs of the page around it, in Files and in the script page of Analysis. */
export type TextHost = Pick<
  HostApi,
  "contribute" | "request" | "publishSelection" | "ask" | "openInSystem" | "openPage"
>;

/** What can be said of a file from its document alone, before the viewer's code has loaded. */
export interface Description {
  /** The kind of file, for the status bar. */
  readonly kind: string;
  /** The size as the Details say it. */
  readonly size: string;
  /** How the text is written: encoding, separator, line ending. */
  readonly text?: string;
}

/** What somebody asked of a file as it opens; a new object asks again. */
export interface GoTo {
  /** A line to see (an answer of Search in files). */
  readonly line?: number;
  /** Something of the project to put in a manuscript. */
  readonly insert?: Insertable;
}

export interface ViewerProps {
  document: DocumentHandle;
  host: HostApi;
  goTo?: GoTo | undefined;
}

/** A cell of a notebook, as what was kept from it names it: by its id when the file has ids, else by its place (from 1). */
export interface CellPlace {
  readonly id?: string | undefined;
  readonly number?: number | undefined;
}

/** Where a file is worked on when that is not Files (ADR-0060 §4a). */
export type Workspace = "analysis" | "notes";

export interface ViewerDefinition {
  /** The folder of the viewer under `viewers/`, and the name the server and `project.yaml` know it by. */
  readonly id: string;
  /** The name in "Open as". */
  label(document: Pick<DocumentHandle, "path" | "read">): string;
  readonly formats: readonly FormatId[];
  /** The higher wins when two viewers open the same format; ties go to the smaller id. */
  readonly priority: number;
  /** Whether the body holds a scroll region of its own, which then takes the keyboard focus. */
  readonly scrolls: boolean;
  /** Its place of work, offered as a button in the row of the tabs. */
  readonly workspace?: Workspace;
  describe(document: DocumentHandle): Description;
  /** Absent when the viewer is a page of the application, which Files knows (`PAGES` in FileViewer). */
  readonly load?: () => Promise<{ default: ComponentType<ViewerProps> }>;
}
