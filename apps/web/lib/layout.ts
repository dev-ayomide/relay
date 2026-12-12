import type { CanvasNode } from "./types";

/**
 * Tidy left‑to‑right tree. The agent sits at the origin, the site it learned from
 * sits behind it, and every action grows to the right of whatever produced it.
 * Branches (e.g. one post fanning out to three platforms) stack and centre on their parent.
 * Measured sizes are used when React Flow has them; estimates otherwise.
 */
export type Size = { w: number; h: number };

const GAP_X = 96;
const GAP_Y = 26;

export function estimate(n: CanvasNode): Size {
  switch (n.kind) {
    case "agent":
      return { w: 170, h: 150 };
    case "site":
      return { w: 210, h: 108 };
    case "platform":
      return { w: 200, h: 56 };
    case "action": {
      if (n.status !== "done") return { w: 260, h: 78 };
      if (n.action === "captions" && !n.data?.hooks?.length) return { w: 260, h: 78 };
      if ((n.action === "create" || n.action === "read") && n.data?.slides?.length) return { w: 260, h: 150 };
      const h = { scout: 200, plan: 150, create: 286, critique: 96, publish: 78, captions: 120, report: 110, answer: 78, read: 78, memory: 110, brief: 120, later: 110 }[n.action ?? "answer"] ?? 78;
      return { w: n.action === "create" ? 200 : 260, h };
    }
  }
}

export function layoutTree(nodes: CanvasNode[], measured: Record<string, Size | undefined> = {}) {
  const size = (n: CanvasNode) => measured[n.id] ?? estimate(n);
  const kids: Record<string, CanvasNode[]> = {};
  nodes.forEach((n) => {
    if (n.parent) (kids[n.parent] ??= []).push(n);
  });
  const sub: Record<string, number> = {};
  const subH = (n: CanvasNode): number => {
    if (sub[n.id] !== undefined) return sub[n.id];
    const c = kids[n.id] ?? [];
    const total = c.reduce((s, k) => s + subH(k), 0) + GAP_Y * Math.max(0, c.length - 1);
    return (sub[n.id] = Math.max(size(n).h, total));
  };

  const pos: Record<string, { x: number; y: number }> = {};
  const place = (n: CanvasNode, x: number, y: number) => {
    pos[n.id] = { x, y };
    const c = kids[n.id] ?? [];
    if (!c.length) return;
    const total = c.reduce((s, k) => s + subH(k), 0) + GAP_Y * (c.length - 1);
    let top = y - total / 2;
    for (const k of c) {
      const h = subH(k);
      place(k, x + size(n).w / 2 + GAP_X + size(k).w / 2, top + h / 2);
      top += h + GAP_Y;
    }
  };

  const agent = nodes.find((n) => n.kind === "agent");
  if (agent) place(agent, 0, 0);
  const site = nodes.find((n) => n.kind === "site");
  if (site && agent) pos[site.id] = { x: -(size(agent).w / 2 + GAP_X * 0.8 + size(site).w / 2), y: 0 };
  return pos;
}
