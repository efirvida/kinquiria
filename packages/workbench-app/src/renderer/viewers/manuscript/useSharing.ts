import type { Methods } from "@kinquiria/workbench-server/protocol";
import { useCallback, useEffect, useState } from "react";
import { useBridge, useEvent } from "../../bridge/bridge";
import { desktop, isDesktop, saveFile } from "../../bridge/native";
import { messageOf } from "../../bridge/refusal";
import type { DocumentHandle, HostApi } from "../types";

export type ReceivedCopy = NonNullable<Methods["review.received"]["result"]["copy"]>;

/** What was done with a file of a review, said above the text until the person has read it. */
export type SharingNote =
  | { readonly kind: "sent"; readonly file: string }
  /** One `.tex` in a folder of its own; `missing`: what the text names and could not go. */
  | {
      readonly kind: "flat";
      readonly folder: string;
      readonly files: number;
      readonly missing: readonly string[];
    }
  /** A Word document; `missing`: what is not in it. */
  | { readonly kind: "word"; readonly file: string; readonly missing: readonly string[] }
  | {
      readonly kind: "returned";
      readonly from: string;
      readonly suggestions: number;
      readonly comments: number;
      /** What came was a PDF: how many of its notes have a place in the text. */
      readonly notes?: { readonly placed: number; readonly unplaced: number };
    }
  | { readonly kind: "failed"; readonly reason: string };

export interface Sharing {
  /** The project is a copy somebody sent to review; absent in any other. */
  readonly copy: ReceivedCopy | undefined;
  readonly note: SharingNote | undefined;
  /** `sign`: the person says first how they sign. */
  readonly asking: "sign" | "send" | "give" | "flatten" | "word" | undefined;
  send(): void;
  give(): void;
  flatten(): void;
  word(): void;
  signed(): void;
  close(): void;
  read(): void;
  /** Makes the copy and saves it where the person says. Whether it was saved. */
  makeCopy(what: { ask: string; comments: boolean; pdf: boolean }): Promise<boolean>;
  giveBack(name: string): Promise<boolean>;
  /** One `.tex` for the journal, where the person says. Whether it was made. */
  makeFlat(what: { comments: boolean; pdf: boolean }): Promise<boolean>;
  /** The manuscript as a Word document, with the styles of `model` when there is one. Whether it was saved. */
  makeWord(model: File | undefined): Promise<boolean>;
  /** A review that came back: what it says is added. Whether it could be. */
  take(file: File): Promise<boolean>;
}

const base64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** A manuscript that goes out in a file to be reviewed, and the review that comes back (ADR-0086, manuscript-history.html). */
export function useSharing(
  host: HostApi,
  document: DocumentHandle,
  { unsigned, reload, flush }: { unsigned: boolean; reload(): void; flush(): Promise<void> },
): Sharing {
  const { path } = document;
  const bridge = useBridge();
  const [copy, setCopy] = useState<ReceivedCopy>();
  const [note, setNote] = useState<SharingNote>();
  const [asking, setAsking] = useState<Sharing["asking"]>();
  const [again, setAgain] = useState(0);
  useEvent(
    "manuscript.review.changed",
    useCallback(() => setAgain((n) => n + 1), []),
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: `again` counts what was written since.
  useEffect(() => {
    let live = true;
    host.request("review.received", {}).then(
      (answer) => live && setCopy(answer.copy),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [host, again]);
  return {
    copy,
    note,
    asking,
    send: () => setAsking(unsigned ? "sign" : "send"),
    give: () => {
      // What was typed a moment ago is counted too.
      void flush()
        .catch(() => undefined)
        .then(() => setAsking("give"));
    },
    flatten: () => setAsking("flatten"),
    word: () => setAsking("word"),
    signed: () => {
      reload();
      setAsking("send");
    },
    close: () => setAsking(undefined),
    read: () => setNote(undefined),
    async makeCopy({ ask, comments, pdf }) {
      const made = await host.request("review.make", {
        path,
        comments,
        ...(ask.trim() === "" ? {} : { ask }),
        ...(pdf ? { pdf: true as const } : {}),
      });
      const file = await saveFile(bridge, made.name, made.file);
      if (file === null) return false;
      await host.request("review.sent", { id: made.id });
      setNote({ kind: "sent", file });
      return true;
    },
    async makeFlat(what) {
      // A browser cannot ask for a folder: there it is made in the project.
      const folder = isDesktop()
        ? await desktop(bridge).request("dialog.chooseFolder", {})
        : undefined;
      if (folder === null) return false;
      const made = await host.request("manuscript.flatten", {
        path,
        ...what,
        ...(folder === undefined ? {} : { folder }),
      });
      setNote({ kind: "flat", ...made });
      return true;
    },
    async makeWord(model) {
      const made = await host.request("manuscript.word", {
        path,
        ...(model === undefined ? {} : { model: await base64(model) }),
      });
      const file = await saveFile(bridge, made.name, made.file);
      if (file === null) return false;
      setNote({ kind: "word", file, missing: made.missing });
      return true;
    },
    async giveBack(name) {
      await host.request("settings.set", { scope: "user", key: "person.name", value: name });
      reload();
      const made = await host.request("review.give", {});
      return (await saveFile(bridge, made.name, made.file)) !== null;
    },
    async take(file) {
      try {
        const taken = await host.request("review.take", { file: await base64(file), path });
        setNote({ kind: "returned", ...taken });
        reload();
        return true;
      } catch (failure) {
        setNote({ kind: "failed", reason: messageOf(failure) });
        return false;
      }
    },
  };
}
