import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequestError } from "./instrumentation";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("onRequestError", () => {
  it("logs route context, request id and the error without query string or other headers", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("render failed"), { digest: "123456" });

    await onRequestError(
      error,
      {
        path: "/post/abc?token=secret",
        method: "GET",
        headers: { "x-vercel-id": "hnd1::req-9", cookie: "next-auth.session-token=secret", authorization: "Bearer secret" },
      },
      {
        routerKind: "App Router",
        routePath: "/post/[id]",
        routeType: "render",
        renderSource: "react-server-components",
        revalidateReason: undefined,
        renderType: "dynamic",
      } as Parameters<typeof onRequestError>[2]
    );

    const line = String(spy.mock.calls[0][0]);
    expect(JSON.parse(line)).toMatchObject({
      level: "error",
      event: "request.unhandled_error",
      requestId: "hnd1::req-9",
      method: "GET",
      path: "/post/abc",
      routePath: "/post/[id]",
      routeType: "render",
      renderSource: "react-server-components",
      error: { message: "render failed", digest: "123456" },
    });
    expect(line).not.toContain("secret");
  });
});
