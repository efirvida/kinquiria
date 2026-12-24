import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "../../ui/Icon";
import {
  type Canvas,
  type CanvasNode,
  cardOf,
  facingSides,
  firstWords,
} from "../../views/map/canvas";
import { lookMenu } from "../shared/fileMenu";
import { useContribution } from "../shared/useContribution";
import type { ViewerProps } from "../types";

/** The least room around the map, and the most it leaves above and to the left of a small one. */
const MARGIN = 32;
const ROOM = { x: 100, y: 90 };

interface Point {
  readonly x: number;
  readonly y: number;
}
/** The middle of one side of a card, and which way a line leaves it. */
function sideOf(node: CanvasNode, side: string): Point & { dx: number; dy: number } {
  const { x, y, width, height } = node;
  if (side === "left") return { x, y: y + height / 2, dx: -1, dy: 0 };
  if (side === "right") return { x: x + width, y: y + height / 2, dx: 1, dy: 0 };
  if (side === "top") return { x: x + width / 2, y, dx: 0, dy: -1 };
  return { x: x + width / 2, y: y + height, dx: 0, dy: 1 };
}

/** A map to look at, whole, whatever its size. It is worked on in Notes (ADR-0060 §4a). */
export default function MapPreview({ document, host }: ViewerProps) {
  const { t } = useLingui();
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useContribution(host, { menu: lookMenu(host) }, "");
  const { content } = document.read;
  const canvas = content !== undefined && "json" in content ? (content.json as Canvas) : undefined;
  const problem = document.read.format === "canvas" ? document.read.facts.problem : undefined;
  const nodes = canvas?.nodes ?? [];
  useEffect(() => {
    if (box.current === null) return;
    const watch = new ResizeObserver(([entry]) => {
      if (entry) setSize(entry.contentRect);
    });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, []);
  if (canvas === undefined || problem !== undefined)
    return (
      <div className="fx-empty">
        <h2>{t`This map cannot be shown`}</h2>
        <p>{problem ?? document.read.limit?.reason}</p>
      </div>
    );
  const kindOf = (node: CanvasNode): { icon: IconName; label: string } => {
    const text = typeof node.text === "string" ? node.text.trim() : "";
    if (node.type === "file") return { icon: "file", label: t`File` };
    if (node.type === "link") return { icon: "link", label: t`Link` };
    if (node.type === "group") return { icon: "frame", label: t`Group` };
    return /^\[\[ref:[^\]]+\]\]/.test(text)
      ? { icon: "quote", label: t`Reference` }
      : { icon: "note", label: t`Note` };
  };
  const nameOf = (node: CanvasNode): string => {
    const card = cardOf({ node });
    switch (card.kind) {
      case "text":
        return firstWords(card) || t`Empty card`;
      case "reference":
        return card.ref;
      case "claim":
        return card.id;
      case "link":
        return card.url;
      case "group":
        return card.label || t`Group`;
      default:
        return card.path;
    }
  };
  const left = Math.min(...nodes.map((node) => node.x));
  const top = Math.min(...nodes.map((node) => node.y));
  const width = Math.max(...nodes.map((node) => node.x + node.width)) - left;
  const height = Math.max(...nodes.map((node) => node.y + node.height)) - top;
  const scale =
    size.width === 0
      ? 1
      : Math.min(1, (size.width - 2 * MARGIN) / width, (size.height - 2 * MARGIN) / height);
  const at = {
    x: Math.min(ROOM.x, Math.max(MARGIN, (size.width - width * scale) / 2)),
    y: Math.min(ROOM.y, Math.max(MARGIN, (size.height - height * scale) / 2)),
  };
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const lines = (canvas.edges ?? []).flatMap((edge) => {
    const from = byId.get(edge.fromNode);
    const to = byId.get(edge.toNode);
    if (!from || !to) return [];
    const facing = facingSides(from, to);
    const a = sideOf(from, edge.fromSide ?? facing.from);
    const b = sideOf(to, edge.toSide ?? facing.to);
    const bend = Math.max(24, Math.hypot(b.x - a.x, b.y - a.y) / 2);
    return [
      {
        id: edge.id,
        d: `M${a.x - left} ${a.y - top}C${a.x + a.dx * bend - left} ${a.y + a.dy * bend - top} ${b.x + b.dx * bend - left} ${b.y + b.dy * bend - top} ${b.x - left} ${b.y - top}`,
      },
    ];
  });
  const count = nodes.length;
  return (
    <div
      className="map-read"
      role="img"
      ref={box}
      aria-label={t`Map with ${plural(count, { one: "# card", other: "# cards" })}`}
    >
      <svg aria-hidden="true">
        <g transform={`translate(${at.x} ${at.y}) scale(${scale})`}>
          {lines.map(({ id, d }) => (
            <path key={id} d={d} />
          ))}
        </g>
      </svg>
      {[...nodes]
        // A group is under the cards it holds.
        .sort((a, b) => Number(b.type === "group") - Number(a.type === "group"))
        .map((node) => {
          const kind = kindOf(node);
          return (
            <div
              className="map-card"
              key={node.id}
              style={{
                left: at.x + (node.x - left) * scale,
                top: at.y + (node.y - top) * scale,
                width: node.width,
                height: node.height,
                transform: `scale(${scale})`,
              }}
            >
              <p className="meta">
                <Icon name={kind.icon} size="sm" />
                {kind.label}
              </p>
              <p>{nameOf(node)}</p>
            </div>
          );
        })}
    </div>
  );
}
