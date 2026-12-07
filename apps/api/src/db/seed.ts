import { logger } from "@/config/logger";
import { closeDb } from "@/db/client";
import { checkFacebook, checkInstagram } from "@/integrations/social/meta";
import { toNewAccount, type NewAccount } from "@/modules/connect/repository";
import { parseLogins, resetLogin, seed, type SeedLogin } from "./seed/index";

/**
 * npm run db:seed                  create or update every login in SEED_LOGINS
 * npm run db:seed -- --reset NAME  put one login back to its example project
 *
 * Logins come from SEED_LOGINS, never from the repo. On a local database with no SEED_LOGINS, two
 * local-only logins are made (owner and judge, password "relay-local"). Accounts whose tokens are in
 * the environment (FB_PAGE_TOKEN, IG_TEST_TOKEN) are linked to every login's example project.
 */

const read = (k: string) => process.env[k]?.trim() || undefined;

function logins(): SeedLogin[] {
  const parsed = parseLogins(read("SEED_LOGINS"));
  if (parsed.length) return parsed;
  const url = read("DATABASE_URL") ?? "";
  if (!/@(localhost|127\.0\.0\.1)[:/]/.test(url)) throw new Error("Set SEED_LOGINS. Local-only logins are only made on a local database.");
  logger.info("No SEED_LOGINS: making local logins owner and judge (password relay-local)");
  return [
    { username: "owner", password: "relay-local", role: "owner" },
    { username: "judge", password: "relay-local", role: "judge" },
  ];
}

/** Accounts from tokens in the environment, checked against Meta when it can be reached. */
async function accounts(): Promise<NewAccount[]> {
  const out: NewAccount[] = [];
  const fbToken = read("FB_PAGE_TOKEN");
  const fbId = read("FB_PAGE_ID");
  if (fbToken) {
    const page = await checkFacebook(fbId, fbToken).catch((e: Error) => {
      logger.warn("Couldn't check the Facebook Page token with Meta", { detail: e.message });
      return fbId ? { pageId: fbId, name: "Facebook Page", token: fbToken } : undefined;
    });
    if (page) out.push(toNewAccount.facebook(page));
  }
  const igToken = read("IG_TEST_TOKEN");
  const igId = read("IG_TEST_USER_ID");
  if (igToken && igId) {
    const ig = await checkInstagram(igId, igToken).catch((e: Error) => {
      logger.warn("Couldn't check the Instagram token with Meta", { detail: e.message });
      return { userId: igId, username: "instagram", token: igToken };
    });
    out.push(toNewAccount.instagram(ig));
  }
  return out;
}

try {
  const args = process.argv.slice(2);
  const reset = args.indexOf("--reset");
  if (reset >= 0) {
    const name = args[reset + 1];
    if (!name) throw new Error("Say which login to reset: --reset <username>");
    await resetLogin(name, await accounts());
    logger.info(`Reset ${name} to the example project`);
  } else {
    const result = await seed(logins(), await accounts());
    logger.info(`Seeded ${result.users.join(", ")}`);
    logger.info(result.linked.length ? `Linked ${result.linked.join(", ")}` : "No account tokens in the environment, so none were linked");
  }
} catch (e) {
  logger.error(e instanceof Error ? e.message : String(e));
  process.exitCode = 1;
} finally {
  await closeDb();
}
