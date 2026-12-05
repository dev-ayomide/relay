"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlow, ReactFlowProvider, Background, BackgroundVariant, useReactFlow, useNodesState, type Edge, type NodeChangeset } from "@xyflow/react";
import { Plus, Minus, Maximize2, LocateFixed } from "lucide-react";
import { useStore } from "@/lib/store";
import { useLab } from "@/components/lab/VariantProvider";
import { layoutTree, estimate, type Size } from "@/lib/layout";
import { PLATFORM_META } from "@/components/icons/brands";
import { nodeTypes, type RelayNodeT } from "./nodes";
import { ACTION_META } from "@/components/icons/actions";
import { RelayEdge, type RelayEdgeT } from "./edges/RelayEdge";

const edgeTypes = { relay: RelayEdge };
type XY = { x: number; y: number };

/** offsetX / offsetRight / offsetY: space covered by the chat dock, the Studio panel and the command bar. */
function Inner({ offsetX = 0, offsetY = 0, offsetRight = 0 }: { offsetX?: number; offsetY?: number; offsetRight?: number }) {
  const { chat } = useStore();
  const { register } = useLab();
  const rf = useReactFlow();
  const box = useRef<HTMLDivElement>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<RelayNodeT>([]);
  const [measureTick, setMeasureTick] = useState(0);
  const target = useRef<Record<string, XY>>({});
  const raf = useRef(0);

  useEffect(() => register("edge"), [register]);

  /** Glide every node toward its slot in the layout. Done in JS so edges stay attached mid‑flight. */
  const glide = useCallback(() => {
    cancelAnimationFrame(raf.current);
    const step = () => {
      let moving = false;
      setNodes((prev) =>
        prev.map((n) => {
          const t = target.current[n.id];
          if (!t || n.dragging) return n;
          const dx = t.x - n.position.x, dy = t.y - n.position.y;
          if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return n.position.x === t.x && n.position.y === t.y ? n : { ...n, position: t };
          moving = true;
          return { ...n, position: { x: n.position.x + dx * 0.16, y: n.position.y + dy * 0.16 } };
        }),
      );
      if (moving) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }, [setNodes]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // Store → layout → React Flow. New nodes start at their parent and slide out of it.
  useEffect(() => {
    const measured: Record<string, Size> = {};
    rf.getNodes().forEach((n) => {
      if (n.measured?.width && n.measured?.height) measured[n.id] = { w: n.measured.width, h: n.measured.height };
    });
    target.current = layoutTree(chat.nodes, measured);
    setNodes((prev) =>
      chat.nodes.map((n) => {
        const ex = prev.find((p) => p.id === n.id);
        const from = ex?.position ?? (n.parent ? prev.find((p) => p.id === n.parent)?.position : undefined) ?? target.current[n.id] ?? { x: 0, y: 0 };
        const working = n.kind === "agent" ? chat.busy : n.status === "running";
        const data = { ...n, working, status_line: n.kind === "agent" ? chat.status : undefined };
        // keep React Flow's own fields (measured size etc.) or it hides the node until re-measured
        return ex ? { ...ex, data } : { id: n.id, type: n.kind, position: from, data };
      }),
    );
    glide();
  }, [chat.nodes, chat.busy, chat.status, measureTick, rf, setNodes, glide]);

  const onChange = useCallback(
    (changes: NodeChangeset<RelayNodeT>) => {
      const dims = [...changes].some((c) => c.type === "dimensions");
      onNodesChange(changes);
      if (dims) setMeasureTick((x) => x + 1);
    },
    [onNodesChange],
  );

  const edges: RelayEdgeT[] = useMemo(() => {
    const out: RelayEdgeT[] = [{ id: "site->agent", source: "site", target: "agent", type: "relay", data: { tint: "#0B0B0C", tint2: "#5B5BF6" } }];
    for (const n of chat.nodes) {
      if (!n.parent) continue;
      const [tint, tint2] = n.kind === "platform" ? [PLATFORM_META[n.platform!].tint, PLATFORM_META[n.platform!].tint2] : [ACTION_META[n.action ?? "answer"].tint, ACTION_META[n.action ?? "answer"].tint2];
      out.push({ id: `${n.parent}->${n.id}`, source: n.parent, target: n.id, type: "relay", data: { tint, tint2, active: n.status === "running" } });
    }
    return out;
  }, [chat.nodes]);

  /** Frame everything, keeping clear of whatever covers the canvas (the chat dock / command bar). */
  const frame = useCallback(
    (duration = 700) => {
      const el = box.current;
      if (!el) return;
      const pts = chat.nodes.map((n) => ({ n, p: target.current[n.id] })).filter((x) => x.p);
      if (!pts.length) return;
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      pts.forEach(({ n, p }) => {
        const s = estimate(n);
        x0 = Math.min(x0, p.x - s.w / 2);
        x1 = Math.max(x1, p.x + s.w / 2);
        y0 = Math.min(y0, p.y - s.h / 2);
        y1 = Math.max(y1, p.y + s.h / 2);
      });
      const aw = el.clientWidth - offsetX - offsetRight, ah = el.clientHeight - offsetY;
      const zoom = Math.max(0.35, Math.min(1, (aw - 120) / (x1 - x0), (ah - 160) / (y1 - y0)));
      rf.setCenter((x0 + x1) / 2 - (offsetX - offsetRight) / 2 / zoom, (y0 + y1) / 2 + offsetY / 2 / zoom, { zoom, duration });
    },
    [chat.nodes, offsetX, offsetY, offsetRight, rf],
  );

  // Camera follows the agent: glide to whatever it's working on, keeping the step before it in view.
  useEffect(() => {
    if (!chat.focus) return;
    const t = setTimeout(() => {
      const p = target.current[chat.focus!.id];
      if (!p) return;
      const zoom = 0.9;
      rf.setCenter(p.x - 110 - (offsetX - offsetRight) / 2 / zoom, p.y + offsetY / 2 / zoom, { zoom, duration: 1000 });
    }, 140);
    return () => clearTimeout(t);
  }, [chat.focus, rf, offsetX, offsetY, offsetRight]);

  // On open (and when the dock resizes), frame the whole workflow.
  const frameRef = useRef(frame);
  useEffect(() => {
    frameRef.current = frame;
  });
  useEffect(() => {
    const t = setTimeout(() => frameRef.current(450), 80);
    return () => clearTimeout(t);
  }, [offsetX, offsetY, offsetRight]);

  return (
    <div ref={box} className="absolute inset-0">
      <ReactFlow
        nodes={nodes}
        edges={edges as Edge[]}
        onNodesChange={onChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        nodeOrigin={[0.5, 0.5]}
        minZoom={0.25}
        maxZoom={1.8}
        proOptions={{ hideAttribution: true }}
        nodesConnectable={false}
        panOnScroll
        zoomOnPinch
        selectionOnDrag={false}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.3} color="#DADAD6" />
        <CanvasControls onFit={() => frame()} offsetX={offsetX} offsetY={offsetY} offsetRight={offsetRight} />
      </ReactFlow>
    </div>
  );
}

function CanvasControls({ onFit, offsetX, offsetY, offsetRight }: { onFit: () => void; offsetX: number; offsetY: number; offsetRight: number }) {
  const rf = useReactFlow();
  const btn = "grid size-8 place-items-center rounded-full text-muted transition-colors hover:bg-black/5 hover:text-ink";
  return (
    <div style={{ right: offsetRight + 16 }} className="absolute bottom-4 z-10 flex flex-col gap-0.5 rounded-full bg-white/90 p-1 shadow-float ring-1 ring-black/5 backdrop-blur transition-[right] duration-300">
      <button className={btn} aria-label="Zoom in" onClick={() => rf.zoomIn({ duration: 250 })}><Plus className="size-4" /></button>
      <button className={btn} aria-label="Zoom out" onClick={() => rf.zoomOut({ duration: 250 })}><Minus className="size-4" /></button>
      <button className={btn} aria-label="Fit workflow" onClick={onFit}><Maximize2 className="size-3.5" /></button>
      <button className={btn} aria-label="Centre on agent" onClick={() => rf.setCenter(-offsetX / 2, offsetY / 2, { zoom: 1, duration: 600 })}><LocateFixed className="size-3.5" /></button>
    </div>
  );
}

/** One canvas per chat — keyed by chat id so switching chats swaps the whole workflow. */
export function FlowCanvas({ offsetX = 0, offsetY = 0, offsetRight = 0 }: { offsetX?: number; offsetY?: number; offsetRight?: number }) {
  const { chat } = useStore();
  return (
    <ReactFlowProvider key={chat.id}>
      <div className="absolute inset-0 bg-white">
        <Inner offsetX={offsetX} offsetY={offsetY} offsetRight={offsetRight} />
      </div>
    </ReactFlowProvider>
  );
}
