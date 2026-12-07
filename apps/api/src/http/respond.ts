import type { Response } from "express";

export const ok = (res: Response, data: unknown, cookies: string[] = []) => {
  for (const c of cookies) res.append("Set-Cookie", c);
  return res.set("Cache-Control", "no-store").status(200).json(data);
};
