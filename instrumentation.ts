import type { Instrumentation } from "next";
import { logger } from "@/lib/logger";

function headerValue(headers: Record<string, string | string[] | undefined>, name: string) {
  const value = headers[name];
  return Array.isArray(value) ? value[0] : value;
}

// Captures errors that escape route handlers, Server Components, Server Actions
// and the proxy, with the route context Next.js provides. Only the request id
// header is recorded; cookies and other headers are intentionally omitted.
export const onRequestError: Instrumentation.onRequestError = (error, request, context) => {
  logger.error("request.unhandled_error", {
    requestId: headerValue(request.headers, "x-vercel-id") ?? headerValue(request.headers, "x-request-id"),
    method: request.method,
    path: request.path.split("?")[0],
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: "renderSource" in context ? context.renderSource : undefined,
    revalidateReason: context.revalidateReason,
    error,
  });
};
