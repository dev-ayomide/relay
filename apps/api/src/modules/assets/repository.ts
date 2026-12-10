import { and, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { artifact } from "@/db/schema";
import type { Asset, MediaSet } from "@relay/shared/schemas";

type Body = Omit<Asset, "id" | "createdAt">;
const toAsset = (r: { id: string; body: unknown; createdAt: Date }): Asset => ({ ...(r.body as Body), id: r.id, createdAt: r.createdAt.toISOString() });

export class AssetRepository {
  /** Assets are artifacts of type 'asset', so recall and search find them with everything else. */
  save = async (projectId: string, a: Body): Promise<Asset> => {
    const [row] = await db()
      .insert(artifact)
      .values({ projectId, type: "asset", title: a.title, ref: a.url, body: a })
      .returning({ id: artifact.id, body: artifact.body, createdAt: artifact.createdAt });
    return toAsset(row);
  };

  get = async (projectId: string, id: string): Promise<Asset | undefined> => {
    const [row] = await db()
      .select({ id: artifact.id, body: artifact.body, createdAt: artifact.createdAt })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), eq(artifact.type, "asset"), eq(artifact.id, id)))
      .limit(1);
    return row ? toAsset(row) : undefined;
  };

  list = async (projectId: string, limit = 100): Promise<Asset[]> => {
    const rows = await db()
      .select({ id: artifact.id, body: artifact.body, createdAt: artifact.createdAt })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), eq(artifact.type, "asset")))
      .orderBy(desc(artifact.createdAt))
      .limit(limit);
    return rows.map(toAsset);
  };

  /** Site screenshots taken since `after`, so a page isn't shot again every time. */
  siteShots = async (projectId: string, after: Date) => (await this.list(projectId)).filter((a) => a.source === "site" && new Date(a.createdAt) > after);

  /** Carousels and images Relay made, as assets: their first slide stands for them. */
  made = async (projectId: string, limit = 20): Promise<Asset[]> => {
    const rows = await db()
      .select({ id: artifact.id, body: artifact.body, createdAt: artifact.createdAt })
      .from(artifact)
      .where(and(eq(artifact.projectId, projectId), inArray(artifact.type, ["carousel", "image"])))
      .orderBy(desc(artifact.createdAt))
      .limit(limit);
    return rows.flatMap(({ id, body, createdAt }) => {
      const set = body as Partial<MediaSet>;
      const first = set.slides?.[0];
      if (!first?.url) return [];
      return [{ id, kind: "graphic" as const, source: "made" as const, url: first.url, title: set.title ?? "Relay's slides", description: first.text ?? "", createdAt: createdAt.toISOString() }];
    });
  };
}
