import type { UIMessageStreamWriter } from "ai";
import type { ProjectContext } from "@relay/shared/schemas";
import type { LinkedAccounts } from "@/security/session";
import type { RelayUIMessage } from "@relay/shared/ui";

/** What every server tool gets: the stream to draw canvas nodes on, and the project it works for. */
export type ToolContext = {
  writer: UIMessageStreamWriter<RelayUIMessage>;
  project: ProjectContext;
  /** The visitor's linked accounts, decrypted from their cookie for this request only. */
  accounts: LinkedAccounts;
  /** This site's origin as the browser reached it, for absolute URLs to our own files. */
  origin: string;
};
