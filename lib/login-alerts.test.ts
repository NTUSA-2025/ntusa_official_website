import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma, type LoginAuditEvent } from "@prisma/client";
import prisma from "@/lib/prisma";
import { sendSlackAlert } from "@/lib/slack-alert";
import { deviceKey, evaluateLoginAlerts, isPrivilegedLogin } from "./login-alerts";

vi.mock("@/lib/prisma", () => ({
  default: {
    loginAuditEvent: { findMany: vi.fn(), count: vi.fn() },
    loginAlertState: { updateMany: vi.fn(), create: vi.fn() },
  },
}));
vi.mock("@/lib/slack-alert", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/slack-alert")>()),
  sendSlackAlert: vi.fn().mockResolvedValue(true),
}));

const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";
const CHROME_MAC_UPDATED = CHROME_MAC.replace("131.0.0.0", "132.0.1.5");
const FIREFOX_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";

function event(overrides: Partial<LoginAuditEvent> = {}): LoginAuditEvent {
  return {
    id: "evt-1",
    createdAt: new Date("2026-12-01T10:00:00Z"),
    result: "SUCCESS",
    email: "admin@ntusa.ntu.edu.tw",
    emailDomain: "ntusa.ntu.edu.tw",
    role: "admin",
    department: "資訊部",
    reason: null,
    environment: "production",
    requestId: "req-1",
    ip: "203.0.113.9",
    userAgent: CHROME_MAC,
    ...overrides,
  };
}

function uniqueViolation() {
  return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });
}

let logs: Array<Record<string, unknown>>;

beforeEach(() => {
  vi.clearAllMocks();
  logs = [];
  const record = (line: unknown) => logs.push(JSON.parse(String(line)));
  vi.spyOn(console, "info").mockImplementation(record);
  vi.spyOn(console, "warn").mockImplementation(record);
  vi.spyOn(console, "error").mockImplementation(record);
  vi.mocked(prisma.loginAlertState.updateMany).mockResolvedValue({ count: 0 });
  vi.mocked(prisma.loginAlertState.create).mockResolvedValue({} as never);
});

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.LOGIN_ALERT_DENIAL_THRESHOLD;
});

describe("helpers", () => {
  it("treats admins, reviewers and student-rights/IT departments as privileged", () => {
    expect(isPrivilegedLogin({ role: "admin", department: null })).toBe(true);
    expect(isPrivilegedLogin({ role: "reviewer", department: "公關部" })).toBe(true);
    expect(isPrivilegedLogin({ role: "editor", department: "學權部" })).toBe(true);
    expect(isPrivilegedLogin({ role: "editor", department: "學術部" })).toBe(false);
  });

  it("ignores browser version updates when comparing devices", () => {
    expect(deviceKey(CHROME_MAC)).toBe(deviceKey(CHROME_MAC_UPDATED));
    expect(deviceKey(CHROME_MAC)).not.toBe(deviceKey(FIREFOX_WIN));
    expect(deviceKey(null)).toBeNull();
  });
});

describe("privileged login from a new location", () => {
  it("does not alert on the first recorded login (baseline)", async () => {
    vi.mocked(prisma.loginAuditEvent.findMany).mockResolvedValue([]);

    await evaluateLoginAlerts(event());

    expect(sendSlackAlert).not.toHaveBeenCalled();
    expect(logs.some((entry) => entry.event === "auth.login_baseline")).toBe(true);
  });

  it("does not alert for a known IP and a browser version update", async () => {
    vi.mocked(prisma.loginAuditEvent.findMany).mockResolvedValue([{ ip: "203.0.113.9", userAgent: CHROME_MAC_UPDATED }] as never);

    await evaluateLoginAlerts(event());

    expect(sendSlackAlert).not.toHaveBeenCalled();
  });

  it("alerts once for a new IP and device, with escaped values", async () => {
    vi.mocked(prisma.loginAuditEvent.findMany).mockResolvedValue([{ ip: "198.51.100.1", userAgent: FIREFOX_WIN }] as never);

    await evaluateLoginAlerts(event({ userAgent: `${CHROME_MAC} <!channel>` }));

    expect(sendSlackAlert).toHaveBeenCalledTimes(1);
    const [text, context] = vi.mocked(sendSlackAlert).mock.calls[0];
    expect(text).toContain("新的 IP、新的裝置");
    expect(text).toContain("admin@ntusa.ntu.edu.tw");
    expect(text).toContain("203.0.113.9");
    expect(text).toContain("&lt;!channel&gt;");
    expect(text).not.toContain("<!channel>");
    expect(context).toMatchObject({ alert: "privileged_new_location", requestId: "req-1" });
  });

  it("suppresses a repeated alert during the cooldown", async () => {
    vi.mocked(prisma.loginAuditEvent.findMany).mockResolvedValue([{ ip: "198.51.100.1", userAgent: CHROME_MAC }] as never);
    vi.mocked(prisma.loginAlertState.create).mockRejectedValue(uniqueViolation());

    await evaluateLoginAlerts(event());

    expect(sendSlackAlert).not.toHaveBeenCalled();
    expect(logs.some((entry) => entry.event === "auth.login_alert_suppressed")).toBe(true);
  });

  it("sends again once the cooldown has expired", async () => {
    vi.mocked(prisma.loginAuditEvent.findMany).mockResolvedValue([{ ip: "198.51.100.1", userAgent: CHROME_MAC }] as never);
    vi.mocked(prisma.loginAlertState.updateMany).mockResolvedValue({ count: 1 });

    await evaluateLoginAlerts(event());

    expect(prisma.loginAlertState.create).not.toHaveBeenCalled();
    expect(sendSlackAlert).toHaveBeenCalledTimes(1);
  });

  it("never alerts for non-privileged accounts", async () => {
    await evaluateLoginAlerts(event({ role: "editor", department: "學術部" }));

    expect(prisma.loginAuditEvent.findMany).not.toHaveBeenCalled();
    expect(sendSlackAlert).not.toHaveBeenCalled();
  });
});

describe("repeated denials", () => {
  const denied = event({ result: "DENIED", email: "attacker@gmail.com", role: null, department: null });

  it("stays quiet below the threshold", async () => {
    vi.mocked(prisma.loginAuditEvent.count).mockResolvedValue(4);

    await evaluateLoginAlerts(denied);

    expect(sendSlackAlert).not.toHaveBeenCalled();
  });

  it("alerts at the threshold, counting by IP within the window", async () => {
    vi.mocked(prisma.loginAuditEvent.count).mockResolvedValue(5);

    await evaluateLoginAlerts(denied);

    expect(prisma.loginAuditEvent.count).toHaveBeenCalledWith({
      where: { result: "DENIED", createdAt: { gte: new Date("2026-12-01T09:45:00Z") }, ip: "203.0.113.9" },
    });
    expect(prisma.loginAlertState.create).toHaveBeenCalledWith({ data: { key: "denials:ip:203.0.113.9", lastSentAt: expect.any(Date) } });
    expect(vi.mocked(sendSlackAlert).mock.calls[0][0]).toContain("15 分鐘內被拒絕 5 次");
  });

  it("honours a configured threshold", async () => {
    process.env.LOGIN_ALERT_DENIAL_THRESHOLD = "10";
    vi.mocked(prisma.loginAuditEvent.count).mockResolvedValue(9);

    await evaluateLoginAlerts(denied);

    expect(sendSlackAlert).not.toHaveBeenCalled();
  });
});

it("logs instead of throwing when detection fails", async () => {
  vi.mocked(prisma.loginAuditEvent.findMany).mockRejectedValue(new Error("db down"));

  await expect(evaluateLoginAlerts(event())).resolves.toBeUndefined();

  expect(logs.find((entry) => entry.event === "auth.login_alert_failed")).toMatchObject({ loginAuditId: "evt-1", error: { message: "db down" } });
});
