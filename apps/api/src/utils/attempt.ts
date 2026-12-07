import { logger } from "@/config/logger";
import { AppError, errorDetails } from "@/http/errors";

/** For work the result can do without: a failure is logged and gives undefined. Stopping still stops. */
export async function optional<T>(what: string, work: () => Promise<T>, signal?: AbortSignal): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    if (signal?.aborted) throw error;
    logger.warn(`${what} failed, continuing without it`, { error: errorDetails(error) });
    return undefined;
  }
}

/** Gives an unexpected failure a message the visitor can use. AppErrors already have one. */
export async function explain<T>(message: string, work: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof AppError || signal?.aborted) throw error;
    throw new AppError("upstream", message, { cause: error });
  }
}
