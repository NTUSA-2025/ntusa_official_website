import { afterEach, describe, expect, it, vi } from "vitest";
import { logger, requestContext, serializeError } from "./logger";
import { sendNotificationEmail } from "./notification-email";

afterEach(() => {
  vi.restoreAllMocks();
});

function lastJson(spy: { mock: { calls: unknown[][] } }) {
  const calls = spy.mock.calls;
  return JSON.parse(String(calls[calls.length - 1][0]));
}

describe("logger", () => {
  it("writes one JSON line with event, level and serialized error", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("db down", { cause: new Error("ECONNREFUSED") }), { code: "P1001" });

    logger.error("posts.create_failed", { requestId: "req-1", error });

    const entry = lastJson(spy);
    expect(entry).toMatchObject({
      level: "error",
      event: "posts.create_failed",
      requestId: "req-1",
      error: { name: "Error", message: "db down", code: "P1001", cause: { message: "ECONNREFUSED" } },
    });
    expect(typeof entry.ts).toBe("string");
    expect(entry.error.stack).toContain("db down");
  });

  it("routes info and warn to matching console methods", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    logger.info("a");
    logger.warn("b", { actor: "x@ntusa.ntu.edu.tw" });

    expect(lastJson(info)).toMatchObject({ level: "info", event: "a" });
    expect(lastJson(warn)).toMatchObject({ level: "warn", event: "b", actor: "x@ntusa.ntu.edu.tw" });
  });

  it("serializes non-Error values", () => {
    expect(serializeError("boom")).toBe("boom");
    expect(serializeError({ name: "rate_limit_exceeded", message: "slow down", statusCode: 429 })).toEqual({
      name: "rate_limit_exceeded",
      message: "slow down",
      code: 429,
    });
  });

  it("extracts request id, method and path without query or other headers", () => {
    const request = new Request("https://example.com/api/posts/1?token=secret", {
      method: "PATCH",
      headers: { "x-vercel-id": "hnd1::abc", cookie: "session=secret" },
    });

    expect(requestContext(request)).toEqual({ requestId: "hnd1::abc", method: "PATCH", path: "/api/posts/1" });
  });
});

describe("sendNotificationEmail", () => {
  it("logs and returns false when Resend returns an error without throwing", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sender = {
      emails: {
        send: vi.fn().mockResolvedValue({
          data: null,
          error: { name: "invalid_api_key", message: "API key is invalid", statusCode: 403 },
          headers: null,
        }),
      },
    };

    const ok = await sendNotificationEmail(sender as never, { from: "a@b.c", to: ["x@y.z"], subject: "s", text: "t" }, {
      notification: "post_review_request",
      postId: "p1",
    });

    expect(ok).toBe(false);
    expect(lastJson(spy)).toMatchObject({
      event: "email.send_failed",
      notification: "post_review_request",
      postId: "p1",
      recipientCount: 1,
      error: { name: "invalid_api_key", code: 403 },
    });
  });

  it("logs and returns false when sending throws", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const sender = { emails: { send: vi.fn().mockRejectedValue(new Error("network")) } };

    const ok = await sendNotificationEmail(sender as never, { from: "a@b.c", to: "x@y.z", subject: "s", text: "t" }, {
      notification: "post_review_result",
    });

    expect(ok).toBe(false);
    expect(lastJson(spy)).toMatchObject({ event: "email.send_failed", error: { message: "network" } });
  });

  it("logs the Resend email id on success", async () => {
    const spy = vi.spyOn(console, "info").mockImplementation(() => {});
    const sender = { emails: { send: vi.fn().mockResolvedValue({ data: { id: "em_1" }, error: null, headers: null }) } };

    const ok = await sendNotificationEmail(sender as never, { from: "a@b.c", to: ["x@y.z", "w@y.z"], subject: "s", text: "t" }, {
      notification: "post_review_request",
    });

    expect(ok).toBe(true);
    expect(lastJson(spy)).toMatchObject({ event: "email.sent", emailId: "em_1", recipientCount: 2 });
  });
});
