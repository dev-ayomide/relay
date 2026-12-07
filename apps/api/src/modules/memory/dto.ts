import { BLOCK_LABELS, blockEditSchema, memoryAddSchema, memoryEditSchema } from "@relay/shared/memory";
import { z } from "zod";

export const memoryParams = z.object({ id: z.uuid("No such project.") });
export const blockParams = memoryParams.extend({ label: z.enum(BLOCK_LABELS, "No such block.") });
export const itemParams = memoryParams.extend({ memoryId: z.uuid("No such memory.") });
export type MemoryParams = z.infer<typeof memoryParams>;
export type BlockParams = z.infer<typeof blockParams>;
export type ItemParams = z.infer<typeof itemParams>;

export { blockEditSchema, memoryAddSchema, memoryEditSchema };
export type BlockEdit = z.infer<typeof blockEditSchema>;
export type MemoryAdd = z.infer<typeof memoryAddSchema>;
export type MemoryEdit = z.infer<typeof memoryEditSchema>;
