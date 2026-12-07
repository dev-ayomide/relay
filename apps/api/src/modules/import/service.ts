import { generateId, safeValidateUIMessages } from "ai";
import { nodePartSchema } from "@relay/shared/schemas";
import type { RelayUIMessage } from "@relay/shared/ui";
import type { Me } from "@relay/shared/workspace";
import { db } from "@/db/client";
import { SocialRepository } from "@/modules/connect/repository";
import { ProjectRepository } from "@/modules/projects/repository";
import { ThreadRepository } from "@/modules/threads/repository";
import type { ImportBody, ImportResult } from "./dto";

export class ImportService {
  constructor(
    private projects = new ProjectRepository(),
    private threads = new ThreadRepository(),
    private social = new SocialRepository(),
  ) {}

  /**
   * Copies browser-saved projects into the workspace. Messages get new ids (ids are global, and the
   * same save could be imported twice); chats whose history doesn't validate are skipped.
   */
  run = async (me: Me, body: ImportBody): Promise<ImportResult> => {
    const result: ImportResult = { projects: 0, chats: 0, skipped: 0 };
    for (const p of body.projects) {
      const chats: { title: string; messages: RelayUIMessage[] }[] = [];
      for (const c of p.chats) {
        if (!c.ui.length) continue;
        const valid = await safeValidateUIMessages<RelayUIMessage>({ messages: c.ui, dataSchemas: { node: nodePartSchema } });
        if (valid.success) chats.push({ title: c.title, messages: valid.data.map((m) => ({ ...m, id: generateId() })) });
        else result.skipped++;
      }
      const projectId = await db().transaction(async (tx) => {
        const row = await this.projects.create(me.workspace.id, p, { calendar: p.calendar, library: p.library, research: p.research }, tx);
        if (!chats.length) await this.threads.create(row.id, {}, tx);
        for (const c of chats) {
          const t = await this.threads.create(row.id, { title: c.title }, tx);
          for (const m of c.messages) await this.threads.saveMessage(t.id, m, tx);
        }
        return row.id;
      });
      for (const platform of p.connected) {
        const account = await this.social.usableOn(me.user.id, me.workspace.id, platform);
        if (account) await this.social.link(projectId, account, platform);
      }
      result.projects++;
      result.chats += chats.length;
    }
    return result;
  };
}
