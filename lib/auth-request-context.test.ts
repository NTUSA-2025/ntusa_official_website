import { afterEach, describe, expect, it } from "vitest";
import { authRequestMetaFrom, clientIpFrom, getAuthRequestMeta, runWithAuthRequest } from "./auth-request-context";

afterEach(() => {
  delete process.env.AUTH_TRUSTED_PROXY_HOPS;
});

describe("clientIpFrom", () => {
  it("trusts only the rightmost X-Forwarded-For entry appended by our proxy", () => {
    const headers = new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" });
    expect(clientIpFrom(headers)).toBe("203.0.113.9");
  });

  it("supports additional trusted proxy hops", () => {
    process.env.AUTH_TRUSTED_PROXY_HOPS = "2";
    const headers = new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9, 10.0.0.2" });
    expect(clientIpFrom(headers)).toBe("203.0.113.9");
  });

  it("accepts IPv6 and rejects values that are not IP addresses", () => {
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "2001:db8::1" }))).toBe("2001:db8::1");
    expect(clientIpFrom(new Headers({ "x-forwarded-for": "<script>" }))).toBeUndefined();
    expect(clientIpFrom(new Headers())).toBeUndefined();
  });

  it("falls back to X-Real-IP when X-Forwarded-For is absent", () => {
    expect(clientIpFrom(new Headers({ "x-real-ip": "198.51.100.7" }))).toBe("198.51.100.7");
  });
});

describe("auth request context", () => {
  it("keeps only request id, IP and a truncated User-Agent", () => {
    const meta = authRequestMetaFrom(new Request("https://example.com/api/auth/callback/google?code=secret", {
      headers: {
        "x-request-id": "req-1",
        "x-forwarded-for": "203.0.113.9",
        "user-agent": "A".repeat(1000),
        cookie: "next-auth.session-token=secret",
        authorization: "Bearer secret",
      },
    }));

    expect(meta).toEqual({ requestId: "req-1", ip: "203.0.113.9", userAgent: "A".repeat(300) });
    expect(JSON.stringify(meta)).not.toContain("secret");
  });

  it("exposes the metadata across awaits inside the request scope only", async () => {
    const request = new Request("https://example.com", { headers: { "x-vercel-id": "hnd1::abc" } });

    const inside = await runWithAuthRequest(request, async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return getAuthRequestMeta();
    });

    expect(inside.requestId).toBe("hnd1::abc");
    expect(getAuthRequestMeta()).toEqual({});
  });
});
