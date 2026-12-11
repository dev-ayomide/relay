import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Ask } from "@/modules/content/service";

/** The asset library against a real Postgres. Skipped without a database. */
const hasDb = !!process.env.DATABASE_URL;

// Blob reads return a small real PNG, so the upload check runs on actual image bytes.
const png = vi.hoisted(() => ({ bytes: new Uint8Array() }));
vi.mock("@/integrations/request", async (orig) => ({
  ...(await orig<typeof import("@/integrations/request")>()),
  fetchOrThrow: async () => new Response(png.bytes),
}));

describe.skipIf(!hasDb)("assets", async () => {
  const { db, closeDb } = await import("@/db/client");
  const schema = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  const { AssetService } = await import("./service");

  const service = new AssetService();
  const tag = randomBytes(4).toString("hex");
  const url = (name: string) => `https://abc123.public.blob.vercel-storage.com/assets/${name}`;
  let projectId: string;
  let otherId: string;
  // No site url, so find() takes no screenshots.
  const context = (id: string) => ({ id, name: "Tempo", url: "", tagline: "Focus timer", connected: [] as never[] });
  const seen: string[][] = [];
  const ask: Ask = async ({ images }) => {
    seen.push(images ?? []);
    return { kind: "screenshot", title: "Timer running on a phone", description: "The Tempo timer at 25:00 on an iPhone." } as never;
  };

  beforeAll(async () => {
    png.bytes = new Uint8Array(await sharp({ create: { width: 40, height: 50, channels: 3, background: "#336699" } }).png().toBuffer());
    await migrate(db(), { migrationsFolder: fileURLToPath(new URL("../../../drizzle", import.meta.url)) });
    const [u] = await db().insert(schema.appUser).values({ username: `assets-${tag}`, passwordHash: "x" }).returning();
    const [w] = await db().insert(schema.workspace).values({ userId: u.id }).returning();
    const [p, q] = await db().insert(schema.project).values([{ workspaceId: w.id, name: "Tempo" }, { workspaceId: w.id, name: "Other" }]).returning();
    projectId = p.id;
    otherId = q.id;
    await db()
      .insert(schema.artifact)
      .values({ projectId, type: "carousel", title: "Made a carousel", ref: "ms_x", body: { id: "ms_x", kind: "carousel", title: "Lunch first", slides: [{ url: "https://abc123.public.blob.vercel-storage.com/media/ms_x/slide-1.jpg", text: "Plan lunch first" }] } });
  });

  afterAll(async () => {
    await db().delete(schema.appUser).where(eq(schema.appUser.username, `assets-${tag}`));
    await closeDb();
  });

  it("keeps an uploaded picture, described by a model that looked at it", async () => {
    const a = await service.addUpload(ask, context(projectId), { url: url("phone-Ab12.png"), name: "phone.png" });
    expect(seen[0]).toEqual([url("phone-Ab12.png")]);
    expect(a).toMatchObject({ kind: "screenshot", source: "upload", title: "Timer running on a phone" });
    expect(await service.get(projectId, a.id)).toMatchObject({ url: a.url });
    expect(await service.get(otherId, a.id)).toBeUndefined();
  });

  it("refuses a picture that isn't in our store, or isn't a picture", async () => {
    await expect(service.addUpload(ask, context(projectId), { url: "https://evil.example/a.png", name: "a.png" })).rejects.toThrow(/storage/);
    const real = png.bytes;
    png.bytes = new TextEncoder().encode("not an image");
    await expect(service.addUpload(ask, context(projectId), { url: url("fake-Zz.png"), name: "fake.png" })).rejects.toThrow(/isn't a picture/);
    png.bytes = real;
  });

  it("finds uploads before what Relay made, and best match first", async () => {
    const { assets, note } = await service.find(context(projectId), {});
    expect(assets.map((a) => a.source)).toEqual(["upload", "made"]);
    expect(note).toBeUndefined();
    const lunch = await service.find(context(projectId), { query: "lunch" });
    expect(lunch.assets[0].title).toBe("Lunch first");
    expect((await service.find(context(otherId), {})).assets).toEqual([]);
  });
});
