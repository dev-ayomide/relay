/** Every key component that has more than one design. Order = order in the Design Lab. */
export const SLOTS = {
  layout: { label: "Layout shell", where: "Workspace", variants: ["Floating dock", "Split view", "Command bar"] },
  thinking: { label: "Agent thinking", where: "Chat", variants: ["Folding trace", "Step chain", "Orb + status", "Shimmer pill"] },
  toolCall: { label: "Tool call", where: "Chat", variants: ["Compact row", "Expandable card", "Run log", "Canvas link"] },
  connect: { label: "Account connect", where: "Chat · Onboarding", variants: ["Brand cards", "Orbit drag", "Stepper"] },
  actionNode: { label: "Action node", where: "Canvas", variants: ["Card + preview", "Compact chip"] },
  platformNode: { label: "Platform node", where: "Canvas", variants: ["Pill", "Stat card", "Orbital"] },
  edge: { label: "Connection edge", where: "Canvas", variants: ["Draw + pulse", "Gradient flow", "Particle stream"] },
  video: { label: "Video preview", where: "Chat", variants: ["Phone frame", "Filmstrip", "Crops side by side"] },
  niche: { label: "Niche content", where: "Chat", variants: ["Masonry", "Ranked list", "Swipe deck"] },
  siteRead: { label: "Site read", where: "Onboarding", variants: ["Browser scan", "Extraction log", "Brand card build"] },
  critique: { label: "Video critique", where: "Chat", variants: ["Score + rubric", "Timeline notes", "Report card"] },
} as const;

export type SlotId = keyof typeof SLOTS;
export const SLOT_IDS = Object.keys(SLOTS) as SlotId[];
