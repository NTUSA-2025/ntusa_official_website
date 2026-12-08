import { beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession } from "next-auth/next";
import { redirect } from "next/navigation";
import MerchantAdminLayout from "./layout";

vi.mock("next-auth/next", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("next-intl/server", () => ({ getTranslations: vi.fn(async () => (key: string) => key) }));
const { count } = vi.hoisted(() => ({ count: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ default: { merchant: { count } } }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

describe("MerchantAdminLayout access control", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    count.mockResolvedValue(0);
  });

  it("redirects signed-out users to sign in and back", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce(null);
    await expect(MerchantAdminLayout({ children: "secret" })).rejects.toThrow("REDIRECT:/api/auth/signin?callbackUrl=/merchants/manage");
  });

  it("redirects users outside the PR and IT departments to /", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: { email: "rights@ntusa.ntu.edu.tw", role: "editor", department: "學權部" },
    } as never);
    await expect(MerchantAdminLayout({ children: "secret" })).rejects.toThrow("REDIRECT:/");
  });

  it.each(["公關部", "資訊部"])("renders the admin for %s", async (department) => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: { email: "member@ntusa.ntu.edu.tw", role: "reviewer", department },
    } as never);
    await expect(MerchantAdminLayout({ children: "allowed" })).resolves.toBe("allowed");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("shows the pending-migration notice instead of the admin before the tables exist", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: { email: "member@ntusa.ntu.edu.tw", role: "reviewer", department: "公關部" },
    } as never);
    count.mockRejectedValueOnce(Object.assign(new Error("missing"), { code: "P2021" }));
    const result = await MerchantAdminLayout({ children: "admin" });
    expect(JSON.stringify(result)).toContain("migrationPending");
    expect(JSON.stringify(result)).not.toContain("admin\"");
  });

  it("does not hide other database errors", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({
      user: { email: "member@ntusa.ntu.edu.tw", role: "reviewer", department: "資訊部" },
    } as never);
    count.mockRejectedValueOnce(new Error("connection refused"));
    await expect(MerchantAdminLayout({ children: "admin" })).rejects.toThrow("connection refused");
  });
});
