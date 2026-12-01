import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import prisma from "@/lib/prisma";
import { evaluateLoginAlerts } from "@/lib/login-alerts";
import { runWithAuthRequest } from "@/lib/auth-request-context";
import { recordLoginEvent, resetLoginAuditPruneClock } from "./login-audit";

vi.mock("@/lib/prisma", () => ({
  default: {
    loginAuditEvent: { create: vi.fn(), deleteMany: vi.fn() },
    loginAlertState: { deleteMany: vi.fn() },
  },
}));
vi.mock("@/lib/login-alerts", () => ({ evaluateLoginAlerts: vi.fn() }));

const request = new Request("https://example.com/api/auth/callback/google?code=oauth-code-secret&state=s", {
  headers: {
    "x-request-id": "req-7",
    "x-forwarded-for": "203.0.113.9",
    "user-agent": "Mozilla/5.0 Test",
    cookie: "__Secure-next-auth.session-token=jwt-secret",
  },
});

let logs: string[];

beforeEach(() => {
  vi.clearAllMocks();
  resetLoginAuditPruneClock();
  logs = [];
  const record = (line: unknown) => logs.push(String(line));
  vi.spyOn(console, "info").mockImplementation(record);
  vi.spyOn(console, "warn").mockImplementation(record);
  vi.spyOn(console, "error").mockImplementation(record);
  vi.mocked(prisma.loginAuditEvent.create).mockImplementation((async ({ data }: { data: object }) => ({ id: "evt-1", createdAt: new Date(), ...data })) as never);
  vi.mocked(prisma.loginAuditEvent.deleteMany).mockResolvedValue({ count: 0 });
  vi.mocked(prisma.loginAlertState.deleteMany).mockResolvedValue({ count: 0 });
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.LOGIN_AUDIT_RETENTION_DAYS;
});

describe("recordLoginEvent", () => {
  it("stores a success with account, role, environment and request metadata", async () => {
    await runWithAuthRequest(request, () => recordLoginEvent({
      result: "SUCCESS",
      email: " Admin@NTUSA.ntu.edu.tw ",
      role: "admin",
      department: "資訊部",
    }));

    expect(prisma.loginAuditEvent.create).toHaveBeenCalledWith({
      data: {
        result: "SUCCESS",
        email: "admin@ntusa.ntu.edu.tw",
        emailDomain: "ntusa.ntu.edu.tw",
        role: "admin",
        department: "資訊部",
        reason: null,
        environment: "test",
        requestId: "req-7",
        ip: "203.0.113.9",
        userAgent: "Mozilla/5.0 Test",
      },
    });
    expect(evaluateLoginAlerts).toHaveBeenCalledWith(expect.objectContaining({ id: "evt-1" }));
  });

  it("stores denials with the attempted account and reason", async () => {
    await runWithAuthRequest(request, () => recordLoginEvent({ result: "DENIED", email: "someone@gmail.com", reason: "EMAIL_DOMAIN_NOT_ALLOWED" }));

    expect(vi.mocked(prisma.loginAuditEvent.create).mock.calls[0][0].data).toMatchObject({
      result: "DENIED",
      email: "someone@gmail.com",
      emailDomain: "gmail.com",
      reason: "EMAIL_DOMAIN_NOT_ALLOWED",
    });
    expect(logs.some((line) => line.includes("auth.login_denied"))).toBe(true);
  });

  it("never stores or logs cookies, JWTs or OAuth codes", async () => {
    await runWithAuthRequest(request, () => recordLoginEvent({ result: "SUCCESS", email: "a@ntusa.ntu.edu.tw" }));

    const stored = JSON.stringify(vi.mocked(prisma.loginAuditEvent.create).mock.calls);
    for (const secret of ["jwt-secret", "oauth-code-secret", "session-token"]) {
      expect(stored).not.toContain(secret);
      expect(logs.join()).not.toContain(secret);
    }
  });

  it("does not throw when the audit write fails, and logs the failure", async () => {
    vi.mocked(prisma.loginAuditEvent.create).mockRejectedValueOnce(new Error("relation does not exist"));

    await expect(recordLoginEvent({ result: "SUCCESS", email: "a@ntusa.ntu.edu.tw" })).resolves.toBeUndefined();

    expect(evaluateLoginAlerts).not.toHaveBeenCalled();
    expect(logs.find((line) => line.includes("auth.login_audit_write_failed"))).toContain("relation does not exist");
  });

  it("prunes events older than the retention period at most once per interval", async () => {
    process.env.LOGIN_AUDIT_RETENTION_DAYS = "30";
    const before = Date.now();

    await recordLoginEvent({ result: "SUCCESS", email: "a@ntusa.ntu.edu.tw" });
    await recordLoginEvent({ result: "SUCCESS", email: "a@ntusa.ntu.edu.tw" });

    expect(prisma.loginAuditEvent.deleteMany).toHaveBeenCalledTimes(1);
    const cutoff = vi.mocked(prisma.loginAuditEvent.deleteMany).mock.calls[0][0]!.where!.createdAt as { lt: Date };
    expect(before - cutoff.lt.getTime()).toBeGreaterThanOrEqual(30 * 86_400_000 - 1000);
    expect(before - cutoff.lt.getTime()).toBeLessThan(30 * 86_400_000 + 5000);
  });
});
