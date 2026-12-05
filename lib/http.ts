import "server-only";
import { z } from "zod";
import { RelayError } from "@/lib/errors";

/**
 * Read a JSON request body with a hard size cap, then validate it. The cap is enforced on the
 * bytes actually read (Content-Length alone can be absent or wrong with chunked bodies).
 */
export async function readJson<T extends z.ZodType>(req: Request, schema: T, { maxBytes, invalid }: { maxBytes: number; invalid: string }): Promise<z.infer<T>> {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > maxBytes) throw tooLarge();

  const reader = req.body?.getReader();
  if (!reader) throw new RelayError("bad_request", invalid, { retryable: false });
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }

  let json: unknown;
  try {
    json = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new RelayError("bad_request", invalid, { retryable: false });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    console.warn(`[relay] ${new URL(req.url).pathname} rejected a request body:`, z.prettifyError(parsed.error));
    throw new RelayError("bad_request", invalid, { retryable: false });
  }
  return parsed.data;
}

const tooLarge = () => new RelayError("bad_request", "This request is too large. Start a new chat.", { retryable: false });

/** The origin the browser actually used (works on preview deployments where APP_URL doesn't match). */
export const originOf = (req: Request) => new URL(req.url).origin;
