// Alignment of a member's contribution to the canonical text's blocks (ADR-0032 decision 6, "alignment key").
// Both have regions: same page and (IoU >= iou, or the contribution's box centre inside the block's box).
// Otherwise: same page and normalised token Jaccard >= textJaccard. Nothing else aligns.
export const DEFAULT_ALIGN = { iou: 0.3, centreInside: true, textJaccard: 0.8 };

export const tokensOf = (s) => (s ?? "").normalize("NFKC").toLowerCase().replace(/­/g, "").match(/[\p{L}\p{N}]+/gu) ?? [];

export function jaccard(a, b) {
  const x = new Set(a), y = new Set(b);
  if (!x.size || !y.size) return 0;
  let inter = 0;
  for (const t of x) if (y.has(t)) inter += 1;
  return inter / (x.size + y.size - inter);
}

export function iou(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const inter = w * h;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

export function centreInside(inner, outer) {
  const cx = inner.x + inner.width / 2, cy = inner.y + inner.height / 2;
  return cx >= outer.x && cx <= outer.x + outer.width && cy >= outer.y && cy <= outer.y + outer.height;
}

/**
 * Does `contribution` ({page, region?, text?}) align to `block` ({page, region?, text})?
 * Returns { by: "region" | "text", score } or null. A null `page` never aligns.
 */
export function alignOne(contribution, block, cfg = DEFAULT_ALIGN) {
  if (!Number.isInteger(contribution.page) || contribution.page !== block.page) return null;
  if (contribution.region && block.region) {
    const score = iou(contribution.region, block.region);
    if (score >= cfg.iou || (cfg.centreInside && centreInside(contribution.region, block.region))) return { by: "region", score };
    // optional extension (off by default, not in the ADR): a large contribution (table, figure) that covers the block's centre
    if (cfg.blockCentreInside && centreInside(block.region, contribution.region)) return { by: "region", score };
    return null;
  }
  // at least one side has no region: only a text match can align them
  const score = jaccard(tokensOf(contribution.text), tokensOf(block.text));
  return score >= cfg.textJaccard ? { by: "text", score } : null;
}

/** The block index a contribution aligns to best (highest score; the smaller block wins a tie), or null. */
export function alignToBlocks(contribution, blocks, cfg = DEFAULT_ALIGN) {
  let best = null;
  blocks.forEach((b, index) => {
    const hit = alignOne(contribution, b, cfg);
    if (!hit) return;
    const area = b.region ? b.region.width * b.region.height : Infinity;
    if (!best || hit.score > best.score || (hit.score === best.score && area < best.area)) best = { index, by: hit.by, score: hit.score, area };
  });
  return best && { index: best.index, by: best.by, score: best.score };
}

// ---- captions: the link between a standalone element (table, figure) and the text ----
const CAPTION = /^\s*(table|fig(?:ure)?s?\.?)\s*((?:[A-Z]\.)?\d+)/i;
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/** Blocks that start with `Table N` / `Fig. N` / `Figure N`: [{kind: "table"|"figure", number, block, page, region}] with `.lineHeight` (median height of blocks under 20 pt). */
export function findCaptions(blocks) {
  const list = [];
  blocks.forEach((b, block) => {
    const m = CAPTION.exec(b.text ?? "");
    if (m && b.region && Number.isInteger(b.page)) list.push({ kind: /^table/i.test(m[1]) ? "table" : "figure", number: m[2].toUpperCase(), block, page: b.page, region: b.region });
  });
  list.lineHeight = median(blocks.filter((b) => b.region && b.region.height < 20).map((b) => b.region.height)) ?? 10;
  return list;
}

const gapY = (a, b) => Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height));
const overlapX = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 0;

/** The nearest caption of `kind` on the element's page that overlaps it horizontally and lies within `maxGap` points above or below (0 if it overlaps); or null. */
export function linkCaption(element, captions, kind, maxGap) {
  let best = null;
  for (const c of captions) {
    if (c.kind !== kind || c.page !== element.page || !element.region || !overlapX(c.region, element.region)) continue;
    const gap = gapY(c.region, element.region);
    if (gap <= maxGap && (!best || gap < best.gap)) best = { gap, kind: c.kind, number: c.number, block: c.block };
  }
  return best && { kind: best.kind, number: best.number, block: best.block };
}
