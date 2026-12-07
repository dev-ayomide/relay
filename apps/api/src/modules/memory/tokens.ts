/** Rough token count: about four characters a token for English. Good enough to keep layers in budget. */
export const tokens = (s: string) => Math.ceil(s.length / 4);

/** As many whole items as fit in the budget, in order. */
export function fit(items: string[], budget: number) {
  const kept: string[] = [];
  let used = 0;
  for (const item of items) {
    const t = tokens(item) + 1;
    if (used + t > budget) break;
    kept.push(item);
    used += t;
  }
  return { kept, used, dropped: items.length - kept.length };
}

/** Cuts text to the budget at a word boundary. */
export function clip(text: string, budget: number) {
  const max = budget * 4;
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2))}…`;
}
