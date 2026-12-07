import type { UIMessageStreamWriter } from "ai";
import type { ProjectContext } from "@relay/shared/schemas";
import type { RelayUIMessage } from "@relay/shared/ui";
import type { TikTokAccount } from "@/integrations/social/tiktok";
import type { LinkedAccounts } from "@/modules/connect/repository";
import type { MemoryService } from "@/modules/memory/service";

/** What every server tool gets: the stream to draw canvas nodes on, and the project it works for. */
export type ToolContext = {
  writer: UIMessageStreamWriter<RelayUIMessage>;
  project: ProjectContext;
  /** The project's linked accounts, decrypted for this run only. */
  accounts: LinkedAccounts;
  /** The TikTok login with a working token, refreshed (and saved) if it had expired. */
  freshTikTok: (signal?: AbortSignal) => Promise<TikTokAccount>;
  /** The web app's origin, for absolute URLs to our own files. */
  origin: string;
  memory: {
    service: MemoryService;
    runId?: string;
    /** Everything the user wrote in this chat: what `remember` may save has to come from here. */
    said: string;
    /** The user's latest message. */
    latest: string;
    messageId?: string;
  };
};
