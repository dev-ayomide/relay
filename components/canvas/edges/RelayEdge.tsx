"use client";

import { useId } from "react";
import { getBezierPath, Position, useInternalNode, type EdgeProps, type Edge } from "@xyflow/react";
import { useVariant } from "@/components/lab/VariantProvider";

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
  const v = useVariant("edge");
  const f = useFloating(source, target);
  const gid = `g-${useId().replace(/:/g, "")}`;
  if (!f || !data) return null;
  const { path, a, b } = f;
  const { tint, tint2 = tint, active } = data;

  if (v === 0) {
    // A — draws itself on, then a bright packet travels while work runs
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

  if (v === 1) {
    // B — a gradient that flows from source colour to target colour
    return (
      <g>
        <defs>
          <linearGradient id={gid} gradientUnits="userSpaceOnUse" x1={a.x} y1={a.y} x2={b.x} y2={b.y}>
            <stop offset="0" stopColor={tint} />
            <stop offset="1" stopColor={tint2} />
          </linearGradient>
        </defs>
        <path d={path} fill="none" stroke={`url(#${gid})`} strokeOpacity={active ? 0.25 : 0.4} strokeWidth={active ? 6 : 1.5} className="transition-all duration-500" />
        <path d={path} fill="none" stroke={`url(#${gid})`} strokeWidth={active ? 2 : 0} strokeDasharray="6 6" className="edge-flow" />
      </g>
    );
  }

  // C — particle stream; one lazy particle when idle, a stream when working
  const n = active ? 6 : 1;
  const dur = active ? 1.6 : 5;
  return (
    <g>
      <path d={path} fill="none" stroke={tint} strokeOpacity={0.18} strokeWidth={1} strokeDasharray="1 5" />
      {Array.from({ length: n }).map((_, i) => (
        <circle key={`${n}-${i}`} r={active ? 2.2 - (i % 3) * 0.4 : 1.8} fill={i % 2 ? tint2 : tint} opacity={0.9}>
          <animateMotion dur={`${dur}s`} begin={`${-(dur / n) * i}s`} repeatCount="indefinite" path={path} />
        </circle>
      ))}
    </g>
  );
}
