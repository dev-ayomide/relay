let uid = 0;

/** Unique, sortable-enough ids for client-side messages and nodes. */
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}${(++uid).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export { titleFrom } from "@relay/shared/messages";
