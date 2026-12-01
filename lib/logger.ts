/**
 * Structured server logger.
 *
 * Every entry is one JSON line on stdout/stderr so Vercel Runtime Logs can be
 * searched by `event`, `requestId`, `actor` or `targetId`. Never pass secrets,
 * cookies, tokens or request bodies in `fields`.
 */

type LogLevel = "info" | "warn" | "error";
type LogFields = Record<string, unknown>;

export type SerializedError = {
  name: string;
  message: string;
  code?: unknown;
  digest?: unknown;
  meta?: unknown;
  stack?: string;
  cause?: SerializedError | string;
};

export function serializeError(error: unknown, depth = 0): SerializedError | string {
  if (!(error instanceof Error)) {
    if (error && typeof error === "object") {
      const record = error as Record<string, unknown>;
      return {
        name: typeof record.name === "string" ? record.name : "NonError",
        message: typeof record.message === "string" ? record.message : safeStringify(error),
        ...(record.statusCode !== undefined ? { code: record.statusCode } : {}),
      };
    }
    return String(error);
  }

  const record = error as Error & { code?: unknown; digest?: unknown; meta?: unknown };
  const serialized: SerializedError = {
    name: error.name,
    message: error.message,
    stack: error.stack,
  };
  if (record.code !== undefined) serialized.code = record.code;
  if (record.digest !== undefined) serialized.digest = record.digest;
  if (record.meta !== undefined) serialized.meta = record.meta;
  if (error.cause !== undefined && depth < 2) serialized.cause = serializeError(error.cause, depth + 1);
  return serialized;
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function write(level: LogLevel, event: string, fields: LogFields = {}) {
  const { error, ...rest } = fields;
  const entry: LogFields = {
    ts: new Date().toISOString(),
    level,
    event,
    env: process.env.VERCEL_ENV ?? process.env.NODE_ENV,
    ...rest,
  };
  if (error !== undefined) entry.error = serializeError(error);

  const line = safeStringify(entry);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

export const logger = {
  info: (event: string, fields?: LogFields) => write("info", event, fields),
  warn: (event: string, fields?: LogFields) => write("warn", event, fields),
  error: (event: string, fields?: LogFields) => write("error", event, fields),
};

/**
 * Request metadata for correlating an application log line with the matching
 * Vercel request log (`x-vercel-id`). Headers are deliberately not logged.
 */
export function requestContext(request: Request): LogFields {
  let path: string | undefined;
  try {
    path = new URL(request.url).pathname;
  } catch {
    path = undefined;
  }
  return {
    requestId: request.headers.get("x-vercel-id") ?? request.headers.get("x-request-id") ?? undefined,
    method: request.method,
    path,
  };
}
