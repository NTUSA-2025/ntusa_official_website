import { beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession } from "next-auth/next";
import prisma from "@/lib/prisma";
import { DELETE, PATCH } from "./route";

vi.mock("next-auth/next", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  default: { meetingMinute: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() } },
}));

const minute = {
  id: "min-1",
  title: "第一次會議",
  date: "2026-11-01",
  url: "https://example.com/m.pdf",
  authorEmail: "author@ntusa.ntu.edu.tw",
};
const params = { params: Promise.resolve({ id: "min-1" }) };
const request = (method: string, body?: unknown) => new Request("http://localhost/api/minutes/min-1", {
  method,
  headers: { "x-vercel-id": "hnd1::req-2" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

let entries: Array<Record<string, unknown>>;
const find = (event: string) => entries.find((entry) => entry.event === event);

describe("/api/minutes/[id] logging", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
    entries = [];
    const record = (line: unknown) => entries.push(JSON.parse(String(line)));
    vi.spyOn(console, "info").mockImplementation(record);
    vi.spyOn(console, "warn").mockImplementation(record);
    vi.spyOn(console, "error").mockImplementation(record);
    vi.mocked(prisma.meetingMinute.findUnique).mockResolvedValue(minute as never);
    vi.mocked(prisma.meetingMinute.update).mockResolvedValue(minute as never);
    vi.mocked(prisma.meetingMinute.delete).mockResolvedValue(minute as never);
  });

  it("records deletions with actor and the deleted minute's identity", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { email: "author@ntusa.ntu.edu.tw", role: "editor" } } as never);

    const response = await DELETE(request("DELETE"), params);

    expect(response.status).toBe(200);
    expect(find("minutes.deleted")).toMatchObject({
      requestId: "hnd1::req-2",
      actor: "author@ntusa.ntu.edu.tw",
      minuteId: "min-1",
      minuteTitle: "第一次會議",
      minuteDate: "2026-11-01",
      minuteAuthor: "author@ntusa.ntu.edu.tw",
    });
  });

  it("logs forbidden edits as warnings", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { email: "other@ntusa.ntu.edu.tw", role: "editor", department: "財務部" } } as never);

    const response = await PATCH(request("PATCH", { title: "x", date: "2026-11-02", url: "https://example.com" }), params);

    expect(response.status).toBe(403);
    expect(prisma.meetingMinute.update).not.toHaveBeenCalled();
    expect(find("minutes.forbidden")).toMatchObject({ level: "warn", actor: "other@ntusa.ntu.edu.tw", minuteId: "min-1" });
  });

  it("logs database failures with request id and minute id", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ user: { email: "author@ntusa.ntu.edu.tw", role: "editor" } } as never);
    vi.mocked(prisma.meetingMinute.delete).mockRejectedValueOnce(new Error("db down"));

    const response = await DELETE(request("DELETE"), params);

    expect(response.status).toBe(500);
    expect(find("minutes.delete_failed")).toMatchObject({
      level: "error",
      requestId: "hnd1::req-2",
      minuteId: "min-1",
      error: { message: "db down" },
    });
  });
});
