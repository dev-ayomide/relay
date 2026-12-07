import type { BlockLabel, MemoryPanel } from "@relay/shared/memory";
import type { Me } from "@relay/shared/workspace";
import { AppError } from "@/http";
import { toContext } from "@/modules/agent/service";
import { ProjectRepository } from "@/modules/projects/repository";
import type { MemoryAdd } from "./dto";
import { MemoryService } from "./service";

/**
 * What the Memory panel does. Everything here is the user acting, so it's the one place that writes
 * pinned blocks, and what it saves has the user as its source.
 */
export class MemoryPanelService {
  constructor(
    private projects = new ProjectRepository(),
    private memory = new MemoryService(),
  ) {}

  private project = async (me: Me, id: string) => {
    const row = await this.projects.get(me.workspace.id, id);
    if (!row) throw new AppError("not_found", "That project doesn't exist.");
    return toContext(row, {});
  };

  show = async (me: Me, id: string): Promise<MemoryPanel> => this.memory.panel(await this.project(me, id));

  editBlock = async (me: Me, id: string, label: BlockLabel, text: string) => {
    const p = await this.project(me, id);
    await this.memory.editBlock(p.id, label, text);
    return this.memory.panel(p);
  };

  add = async (me: Me, id: string, m: MemoryAdd) => {
    const p = await this.project(me, id);
    await this.memory.remember(p.id, { ...m, source: "user", importance: 0.7 });
    return this.memory.panel(p);
  };

  /** An edit keeps the old wording: the old memory is closed and points to the new one. */
  edit = async (me: Me, id: string, memoryId: string, text: string) => {
    const p = await this.project(me, id);
    const old = await this.memory.get(p.id, memoryId);
    if (!old || old.invalidAt) throw new AppError("not_found", "That memory doesn't hold anymore.");
    await this.memory.remember(p.id, { kind: old.kind, text, source: "user", importance: old.importance, entities: old.entities }, { replaces: old.id });
    return this.memory.panel(p);
  };

  forget = async (me: Me, id: string, memoryId: string) => {
    const p = await this.project(me, id);
    if (!(await this.memory.forget(p.id, memoryId, "user"))) throw new AppError("not_found", "That memory doesn't hold anymore.");
    return this.memory.panel(p);
  };
}
