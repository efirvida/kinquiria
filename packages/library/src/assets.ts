/**
 * Content-addressed asset bytes — ADR-0010 decision 4.
 *
 * `AssetRecord` pins an asset by hash; this module is where the bytes live and
 * where that pin is checked. Storage is a plain file named by the sha256 of its
 * content, so storing the same bytes twice is one file, and a file whose bytes
 * no longer match its name is refused on read, never repaired or served.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ASSET_MEDIA_TYPE, type AssetMediaType } from "./records.js";

/** Largest asset stored or read. A bound, not a promise that anything below it is processed. */
export const MAX_ASSET_BYTES = 50 * 1024 * 1024;

const BLOB_DIRECTORY = "library/blobs";
const HASH_PATTERN = /^sha256:([0-9a-f]{64})$/;

/** `sha256:<64 hex>` of the exact bytes, the form `AssetRecord.byteHash` uses. */
export function sha256Bytes(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

/** Where the bytes of that hash are, stored or not. */
export function assetPath(root: string, byteHash: string): string {
  const match = HASH_PATTERN.exec(byteHash);
  if (match === null) throw new Error(`invalid asset hash: ${byteHash}`);
  const hex = match[1] as string;
  return join(root, BLOB_DIRECTORY, hex.slice(0, 2), hex);
}

export interface StoredAsset {
  readonly byteHash: string;
  readonly bytes: number;
  /** False when these exact bytes were already stored. */
  readonly created: boolean;
}

/** Store bytes under their hash. Idempotent; writes through a temporary name so a crash leaves no half file. */
export function storeAsset(root: string, data: Uint8Array): StoredAsset {
  if (data.byteLength > MAX_ASSET_BYTES) {
    throw new Error(`asset of ${data.byteLength} bytes exceeds the ${MAX_ASSET_BYTES} byte limit`);
  }
  const byteHash = sha256Bytes(data);
  const path = assetPath(root, byteHash);
  if (existsSync(path)) return { byteHash, bytes: data.byteLength, created: false };
  mkdirSync(join(path, ".."), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  writeFileSync(temporary, data);
  renameSync(temporary, path);
  return { byteHash, bytes: data.byteLength, created: true };
}

/**
 * Delete stored bytes. The caller has checked that no record still names this hash (the same bytes under
 * two records are one file). Returns whether a file was removed.
 */
export function removeAsset(root: string, byteHash: string): boolean {
  const path = assetPath(root, byteHash);
  if (!existsSync(path)) return false;
  rmSync(path);
  return true;
}

/** Read stored bytes, checking them against the hash they are named by. */
export function readAsset(root: string, byteHash: string): Buffer {
  const path = assetPath(root, byteHash);
  if (!existsSync(path)) throw new Error(`asset not stored: ${byteHash}`);
  const data = readFileSync(path);
  if (sha256Bytes(data) !== byteHash) throw new Error(`asset hash mismatch: ${byteHash}`);
  return data;
}

function looksLikeText(head: Buffer): boolean {
  if (head.length === 0) return false;
  for (const byte of head) {
    if (byte === 0) return false;
    if (byte < 9 || (byte > 13 && byte < 32)) return false;
  }
  return true;
}

/**
 * Media type from the content, not from a name. Deliberately narrow: XML counts
 * as JATS only when its root is `<article>`, and anything unrecognised is
 * `other`, which no extractor claims.
 */
export function detectMediaType(data: Uint8Array): AssetMediaType {
  const buffer = Buffer.from(data.buffer, data.byteOffset, Math.min(data.byteLength, 4096));
  if (buffer.subarray(0, 5).toString("latin1") === "%PDF-") return ASSET_MEDIA_TYPE.pdf;
  if (!looksLikeText(buffer)) return ASSET_MEDIA_TYPE.other;
  const head = buffer.toString("utf8").replace(/^﻿/, "").trimStart();
  const lower = head.toLowerCase();
  if (lower.startsWith("<!doctype html") || /^<html[\s>]/.test(lower)) return ASSET_MEDIA_TYPE.html;
  if (/^(?:<\?xml[^>]*>\s*)?<full-text-retrieval-response[\s>]/.test(head))
    return ASSET_MEDIA_TYPE.elsevierXml;
  if (/^(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<TEI[\s>]/.test(head))
    return ASSET_MEDIA_TYPE.tei;
  if (
    lower.startsWith("<?xml") ||
    lower.startsWith("<!doctype article") ||
    lower.startsWith("<article")
  ) {
    return /<article[\s>]/.test(head) ? ASSET_MEDIA_TYPE.jats : ASSET_MEDIA_TYPE.other;
  }
  if (/^\\documentclass|^\\begin\{document\}/m.test(head)) return ASSET_MEDIA_TYPE.tex;
  return ASSET_MEDIA_TYPE.text;
}
