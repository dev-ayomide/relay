"use client";

import { getBezierPath, Position, useInternalNode, type EdgeProps, type Edge } from "@xyflow/react";

export type RelayEdgeData = { tint: string; tint2?: string; active?: boolean };
export type RelayEdgeT = Edge<RelayEdgeData, "relay">;

/** Floating edge: leaves from the side of each node that faces the other. */
function useFloating(source: string, target: string) {
  const s = useInternalNode(source);
  const t = useInternalNode(target);
  if (!s || !t) return null;
  const sw = s.measured.width ?? 0, sh = s.measured.height ?? 0, tw = t.measured.width ?? 0, th = t.measured.height ?? 0;
  const sc = { x: s.internals.positionAbsolute.x + sw / 2, y: s.internals.positionAbsolute.y + sh / 2 };
  const tc = { x: t.internals.positionAbsolute.x + tw / 2, y: t.internals.positionAbsolute.y + th / 2 };
  const dx = tc.x - sc.x, dy = tc.y - sc.y;
  const horizontal = Math.abs(dx) > Math.abs(dy) * 0.9;
  const sp = horizontal ? (dx > 0 ? Position.Right : Position.Left) : dy > 0 ? Position.Bottom : Position.Top;
  const tp = horizontal ? (dx > 0 ? Position.Left : Position.Right) : dy > 0 ? Position.Top : Position.Bottom;
  const edgePt = (c: { x: number; y: number }, w: number, h: number, p: Position) =>
    p === Position.Right ? { x: c.x + w / 2, y: c.y } : p === Position.Left ? { x: c.x - w / 2, y: c.y } : p === Position.Bottom ? { x: c.x, y: c.y + h / 2 } : { x: c.x, y: c.y - h / 2 };
  const a = edgePt(sc, sw, sh, sp);
  const b = edgePt(tc, tw, th, tp);
  const [path] = getBezierPath({ sourceX: a.x, sourceY: a.y, sourcePosition: sp, targetX: b.x, targetY: b.y, targetPosition: tp, curvature: 0.35 });
  return { path, a, b };
}

export function RelayEdge({ source, target, data }: EdgeProps<RelayEdgeT>) {
  const f = useFloating(source, target);
  if (!f || !data) return null;
  const { path, b } = f;
  const { tint, active } = data;
  // Draws itself on, then a packet travels along it while work runs.
  return (
    <g>
      <path d={path} fill="none" stroke="#E2E2DF" strokeWidth={1.25} />
      <path d={path} fill="none" stroke={tint} strokeOpacity={active ? 0.9 : 0.35} strokeWidth={active ? 1.75 : 1.25} pathLength={1} className="edge-draw transition-[stroke-opacity]" />
      {active && (
        <>
          <circle r={7} fill={tint} opacity={0.18}>
            <animateMotion dur="1.3s" repeatCount="indefinite" path={path} />
          </circle>
          <circle r={3} fill={tint} stroke="#fff" strokeWidth={1.5}>
            <animateMotion dur="1.3s" repeatCount="indefinite" path={path} />
          </circle>
        </>
      )}
      <circle cx={b.x} cy={b.y} r={2.5} fill="#fff" stroke={tint} strokeOpacity={0.6} strokeWidth={1.25} />
    </g>
  );
}
