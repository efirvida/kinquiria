/**
 * Attach acquired full text to a work — ADR-0010 decisions 4, 6 and 7.
 *
 * The acquired bytes (already stored by hash) become the asset of a new version, read back and
 * checked against their hash first. If an extractor reads their format, the text is stored as a
 * second asset that points at the first and names the extractor, so offsets in it are never read
 * against another extraction. If none does, the original is kept and the result says why there is
 * no text; nothing is guessed.
 */

import { readAsset, storeAsset } from "./assets.js";
import { ASSET_MEDIA_TYPE, type AssetMediaType, type VersionKind } from "./records.js";
import { type ExtractedText, extractTextAsync } from "./text.js";
import type { AttachVersionOutcome } from "./versions.js";
import { attachVersion } from "./versions.js";

export interface AcquiredFullText {
  readonly byteHash: string;
  readonly mediaType: AssetMediaType;
  readonly bytes?: number;
  readonly retrievedFrom?: string;
  readonly retrievedAt?: string;
  /** When these bytes were produced from another asset (GROBID TEI from a PDF). */
  readonly derivedFrom?: string;
  readonly extractor?: string;
}

export interface AttachFullTextInput {
  readonly root: string;
  readonly sourceId: string;
  readonly versionKind: VersionKind;
  readonly acquired: AcquiredFullText;
  /** Other forms of the same article kept beside `acquired` (the PDF next to publisher XML, #155). */
  readonly companions?: readonly AcquiredFullText[];
  readonly title?: string;
  readonly issued?: string;
  readonly actor: { readonly id: string; readonly session?: string };
  readonly ts: string;
}

export interface AttachFullTextOutcome extends AttachVersionOutcome {
  /** The extraction, ready to index with `buildRetrievalIndex`, or why there is none. */
  readonly text: ExtractedText;
}

export async function attachFullText(input: AttachFullTextInput): Promise<AttachFullTextOutcome> {
  const { acquired } = input;
  let original: Buffer;
  try {
    original = readAsset(input.root, acquired.byteHash);
  } catch (error) {
    return {
      accepted: false,
      replay: false,
      problems: [(error as Error).message],
      text: { status: "not_extracted", reason: "the acquired bytes could not be read" },
    };
  }
  const text = await extractTextAsync(acquired.mediaType, original);
  const asset = {
    mediaType: acquired.mediaType,
    byteHash: acquired.byteHash,
    bytes: acquired.bytes ?? original.byteLength,
    ...(acquired.retrievedFrom === undefined ? {} : { retrievedFrom: acquired.retrievedFrom }),
    ...(acquired.retrievedAt === undefined ? {} : { retrievedAt: acquired.retrievedAt }),
    ...(acquired.derivedFrom === undefined ? {} : { derivedFrom: acquired.derivedFrom }),
    ...(acquired.extractor === undefined ? {} : { extractor: acquired.extractor }),
  };
  let moreAssets: NonNullable<Parameters<typeof attachVersion>[0]["moreAssets"]> = [];
  if (text.status === "extracted") {
    const stored = storeAsset(input.root, Buffer.from(text.text, "utf8"));
    moreAssets = [
      {
        mediaType: ASSET_MEDIA_TYPE.text,
        byteHash: stored.byteHash,
        bytes: stored.bytes,
        derivedFrom: acquired.byteHash,
        extractor: text.extractor,
      },
    ];
  }
  // Companions are other originals of the same article, never derived from `acquired`.
  for (const companion of input.companions ?? [])
    moreAssets = [
      ...moreAssets,
      {
        mediaType: companion.mediaType,
        byteHash: companion.byteHash,
        ...(companion.bytes === undefined ? {} : { bytes: companion.bytes }),
        ...(companion.retrievedFrom === undefined
          ? {}
          : { retrievedFrom: companion.retrievedFrom }),
        ...(companion.retrievedAt === undefined ? {} : { retrievedAt: companion.retrievedAt }),
      },
    ];
  const outcome = await attachVersion({
    root: input.root,
    sourceId: input.sourceId,
    versionKind: input.versionKind,
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.issued === undefined ? {} : { issued: input.issued }),
    asset,
    moreAssets,
    actor: input.actor,
    ts: input.ts,
  });
  return { ...outcome, text };
}
