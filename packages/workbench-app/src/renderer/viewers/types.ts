import type { MethodName, Methods } from "@kinquiria/workbench-server/protocol";
import type { ComponentType, ReactNode } from "react";
import type { IconName } from "../ui/Icon";

/** What the server read a file as (`files.read2`): the variants are told apart by `format`. */
export type DocumentRead = Methods["files.read2"]["result"];
export type FormatId = DocumentRead["format"];
export type CsvRead = Extract<DocumentRead, { format: "csv" }>;
export type Dispose = () => void;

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
  readonly dirty: boolean;
  /** The file changed outside under the person's unsaved text; `revision` is the one found on disk. */
  readonly conflict: { readonly revision: string } | undefined;
  readonly saving: boolean;
  /** Why the last save failed, in words. */
  readonly failure: string | undefined;
  setText(text: string): void;
  /** Saves at the base revision, or at `overwrite` when the person chose to keep theirs over a conflict. */
  save(overwrite?: string): Promise<void>;
  /** Reads the file again and drops the buffer. */
  reload(): Promise<void>;
}

/** One tab of the dock that a viewer adds, with the panel the host shows when it is selected. */
export interface DockTabContribution {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  /** The panel's content: the `.dock-head` and `.dock-scroll` the viewer draws; the host draws the tabpanel around it. */
  readonly panel: ReactNode;
}

/** A section the viewer adds to the side panel, under the tree (ADR-0060 Open item 2: the Outline of files-manuscript.html). */
export interface SectionContribution {
  readonly id: string;
  readonly label: string;
  readonly children: ReactNode;
}

/**
 * What a viewer adds to the host's slots while it is open (ADR-0060 §4): side-panel sections, the toolbar beside Copy
 * path, dock tabs (the host adds its own Agent tab after them) and status-bar items. The host draws each slot where the
 * mockup draws it; the viewer never draws chrome of its own outside its body.
 *
 * Deviation from §4, recorded in the ADR: the built-in viewers contribute React nodes for the content of a slot. A
 * plugin viewer behind a frame (§9) will contribute data only, over `postMessage`, through the same slots.
 */
export interface LiveContributions {
  readonly sections?: readonly SectionContribution[];
  readonly toolbar?: ReactNode;
  /** The viewer's own find in the toolbar is not shown while this is set (the CSV's Text mode, which has the editor's own find). */
  readonly hideSearch?: boolean;
  readonly dock?: {
    readonly tabs: readonly DockTabContribution[];
    /** The tab shown until the person chooses another. */
    readonly initial: string;
  };
  /** At the left of the status bar, after the host's own items. */
  readonly status?: readonly StatusItem[];
}

/** What a viewer may ask of the host. Data in, data out, so a viewer can later run behind a frame. */
export interface HostApi {
  /** Adds the viewer's pieces to the host's slots; the returned function takes them away, and a new call replaces them. */
  contribute(contributions: LiveContributions): Dispose;
  request<M extends MethodName>(
    method: M,
    params: Methods[M]["params"],
  ): Promise<Methods[M]["result"]>;
  /** Where the caret is, for the status bar's "Ln, Col" (1-based); `undefined` when the viewer has none to show. */
  publishSelection(selection: { readonly line: number; readonly column: number } | undefined): void;
}

export interface StatusItem {
  readonly icon?: IconName;
  readonly text: string;
  readonly title: string;
  /** Drawn but cannot act yet; `title` says why. */
  readonly disabled?: boolean;
}

/**
 * What a viewer adds to the host's chrome, as data computed from the document alone (so the host can draw it before the
 * viewer's code has loaded): the facts under the title, the status bar's end, a search box in the toolbar and the actions
 * the viewer offers but the server cannot do yet.
 */
export interface Contributions {
  readonly meta: readonly string[];
  readonly status: readonly StatusItem[];
  /** Whether the host's Save button saves this document, or why it cannot (the button is drawn, unavailable). */
  readonly save?:
    | { readonly editable: true }
    | { readonly editable: false; readonly reason: string };
  readonly search?: { readonly label: string; readonly placeholder: string };
  readonly actions: readonly {
    readonly label: string;
    readonly icon: IconName;
    readonly feature: string;
    /** Opens the file in the application the system uses for it (the desktop app only); the button is the plain one. */
    readonly system?: true;
  }[];
}

export interface ViewerProps {
  document: DocumentHandle;
  mode: string;
  host: HostApi;
  /** The text of the toolbar's search box, when the viewer contributed one. */
  find: string;
}

export interface ViewerDefinition {
  /** The folder of the viewer under `viewers/`. */
  readonly id: string;
  readonly formats: readonly FormatId[];
  /** The higher wins when two viewers open the same format; ties go to the smaller id. */
  readonly priority: number;
  /** The first is the default. */
  readonly modes: readonly { readonly id: string; readonly label: string }[];
  /** Whether the body holds a scroll region of its own, which then takes the keyboard focus. */
  readonly scrolls: boolean;
  contributions(document: DocumentHandle): Contributions;
  readonly load: () => Promise<{ default: ComponentType<ViewerProps> }>;
}
