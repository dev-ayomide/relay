import { AsyncLocalStorage } from "node:async_hooks";
import { createLogger, format, transports } from "winston";

export const requestContext = new AsyncLocalStorage<{ requestId: string }>();

const withRequestId = format((info) => Object.assign(info, requestContext.getStore()));

const readable = format.printf(({ level, message, timestamp: _t, stack, requestId, ...meta }) => {
  const id = requestId ? ` (${String(requestId).slice(0, 8)})` : "";
  const details = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : "";
  return `${level}: ${message}${id}${details}${stack ? `\n${stack}` : ""}`;
});

export const logger = createLogger({
  level: process.env.LOG_LEVEL ?? "info",
  silent: process.env.NODE_ENV === "test",
  format: process.env.NODE_ENV === "production" ? format.combine(withRequestId(), format.timestamp(), format.json()) : format.combine(withRequestId(), format.colorize(), readable),
  transports: [new transports.Console()],
});
