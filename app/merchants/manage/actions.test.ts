import { beforeEach, describe, expect, it, vi } from "vitest";

const { getServerSession, revalidatePath, redirect, tx, prisma, importMerchantSheetFromGoogle } = vi.hoisted(() => {
  const model = () => ({
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    findUnique: vi.fn(),
    findUniqueOrThrow: vi.fn(),
    findFirstOrThrow: vi.fn(),
  });
  const tx = {
    merchant: model(),
    merchantOffer: model(),
    merchantCategory: model(),
    merchantEligibility: model(),
    merchantAuditLog: { create: vi.fn() },
  };
  return {
    getServerSession: vi.fn(),
    revalidatePath: vi.fn(),
    redirect: vi.fn((url: string) => {
      throw Object.assign(new Error("NEXT_REDIRECT"), { url });
    }),
    tx,
    prisma: { $transaction: vi.fn(async (fn: (client: typeof tx) => unknown) => fn(tx)) },
    importMerchantSheetFromGoogle: vi.fn(),
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next-auth/next", () => ({ getServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ default: prisma }));
vi.mock("@/lib/merchant-sheet-import", async () => {
  class MerchantImportError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return { importMerchantSheetFromGoogle, MerchantImportError };
});

const actions = await import("./actions");
const { MerchantImportError } = await import("@/lib/merchant-sheet-import");

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

function signIn(department: string | null, email = "PR.Member@ntusa.ntu.edu.tw") {
  getServerSession.mockResolvedValue({ user: { email, department, role: "admin" }, expires: "2099-01-01" });
}

const prismaError = (code: string) => Object.assign(new Error(code), { code });

describe("merchant admin actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
    signIn("公關部");
  });

  describe("permission", () => {
    it.each([
      ["signed out", null],
      ["another department", { user: { email: "a@ntusa.ntu.edu.tw", department: "學權部" } }],
    ])("rejects saves when %s, without touching the database", async (_label, session) => {
      getServerSession.mockResolvedValue(session);
      for (const save of [actions.saveMerchant, actions.saveOffer, actions.saveOption]) {
        expect(await save({}, form({ nameZh: "店", merchantId: "m1", titleZh: "t", descriptionZh: "d", kind: "category" }))).toEqual({ error: { code: "forbidden" } });
      }
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();
    });

    it("rejects deletes and imports from other departments", async () => {
      signIn("學權部");
      await expect(actions.deleteMerchant(form({ id: "m1" }))).rejects.toThrow();
      await expect(actions.deleteOffer(form({ id: "o1" }))).rejects.toThrow();
      await expect(actions.deleteOption(form({ id: "c1", kind: "category" }))).rejects.toThrow();
      expect(await actions.importFromSheet()).toEqual({ error: "forbidden" });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(importMerchantSheetFromGoogle).not.toHaveBeenCalled();
    });

    it("allows the IT department", async () => {
      signIn("資訊部");
      tx.merchant.findUniqueOrThrow.mockResolvedValue({ id: "m1" });
      tx.merchant.update.mockResolvedValue({ id: "m1" });
      expect(await actions.saveMerchant({}, form({ id: "m1", nameZh: "店" }))).toEqual({ saved: true });
    });
  });

  describe("saveMerchant", () => {
    it("creates a merchant, records who did it, and opens its edit page", async () => {
      tx.merchant.create.mockResolvedValue({ id: "new-id", nameZh: "公館牛肉麵" });
      const result = actions.saveMerchant({}, form({ nameZh: "公館牛肉麵", isPublished: "on" }));

      await expect(result).rejects.toMatchObject({ url: "/merchants/manage/new-id" });
      expect(tx.merchant.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ nameZh: "公館牛肉麵", isPublished: true, createdBy: "pr.member@ntusa.ntu.edu.tw", updatedBy: "pr.member@ntusa.ntu.edu.tw" }),
      });
      expect(tx.merchantAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: "CREATE", targetType: "MERCHANT", targetId: "new-id", actor: "pr.member@ntusa.ntu.edu.tw" }),
      });
      expect(revalidatePath).toHaveBeenCalledWith("/merchants", "layout");
    });

    it("updates a merchant with before and after snapshots", async () => {
      tx.merchant.findUniqueOrThrow.mockResolvedValue({ id: "m1", nameZh: "舊名" });
      tx.merchant.update.mockResolvedValue({ id: "m1", nameZh: "新名" });

      expect(await actions.saveMerchant({}, form({ id: "m1", nameZh: "新名" }))).toEqual({ saved: true });
      expect(tx.merchant.update).toHaveBeenCalledWith({ where: { id: "m1" }, data: expect.objectContaining({ nameZh: "新名", updatedBy: "pr.member@ntusa.ntu.edu.tw" }) });
      expect(tx.merchantAuditLog.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ action: "UPDATE", before: { id: "m1", nameZh: "舊名" }, after: { id: "m1", nameZh: "新名" } }),
      });
      expect(redirect).not.toHaveBeenCalled();
    });

    it("returns the invalid field and the submitted values so the form keeps them", async () => {
      const result = await actions.saveMerchant({}, form({ nameZh: "店", mapsUrl: "https://example.com", nameEn: "Shop" }));
      expect(result).toEqual({ error: { field: "mapsUrl", code: "invalid" }, values: { nameZh: "店", mapsUrl: "https://example.com", nameEn: "Shop" } });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("maps a deleted category and a deleted merchant to friendly errors", async () => {
      tx.merchant.create.mockRejectedValueOnce(prismaError("P2003"));
      expect((await actions.saveMerchant({}, form({ nameZh: "店", categoryId: "gone" }))).error).toEqual({ field: "categoryId", code: "invalid" });

      tx.merchant.findUniqueOrThrow.mockRejectedValueOnce(prismaError("P2025"));
      expect((await actions.saveMerchant({}, form({ id: "gone", nameZh: "店" }))).error).toEqual({ code: "notFound" });
    });

    it("logs unexpected failures and shows a generic error", async () => {
      tx.merchant.create.mockRejectedValueOnce(new Error("connection lost"));
      expect((await actions.saveMerchant({}, form({ nameZh: "店" }))).error).toEqual({ code: "generic" });
      expect(console.error).toHaveBeenCalled();
    });
  });

  describe("deleteMerchant", () => {
    it("deletes with an audit snapshot and returns to the list", async () => {
      tx.merchant.findUnique.mockResolvedValue({ id: "m1", offers: [] });
      await expect(actions.deleteMerchant(form({ id: "m1" }))).rejects.toMatchObject({ url: "/merchants/manage" });
      expect(tx.merchant.delete).toHaveBeenCalledWith({ where: { id: "m1" } });
      expect(tx.merchantAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "DELETE", targetType: "MERCHANT", targetId: "m1" }) });
    });

    it("does nothing for a merchant that is already gone", async () => {
      tx.merchant.findUnique.mockResolvedValue(null);
      await expect(actions.deleteMerchant(form({ id: "m1" }))).rejects.toMatchObject({ url: "/merchants/manage" });
      expect(tx.merchant.delete).not.toHaveBeenCalled();
      expect(tx.merchantAuditLog.create).not.toHaveBeenCalled();
    });
  });

  describe("saveOffer", () => {
    const offerFields = { merchantId: "m1", titleZh: "9折", descriptionZh: "出示學生證" };

    it("adds an offer to the merchant", async () => {
      tx.merchantOffer.create.mockResolvedValue({ id: "o1" });
      expect(await actions.saveOffer({}, form({ ...offerFields, dueDate: "2026-12-31" }))).toEqual({ saved: true });
      expect(tx.merchantOffer.create).toHaveBeenCalledWith({
        data: expect.objectContaining({ merchantId: "m1", titleZh: "9折", dueDate: new Date("2026-12-31T00:00:00.000Z"), createdBy: "pr.member@ntusa.ntu.edu.tw" }),
      });
    });

    it("only edits an offer that belongs to the given merchant", async () => {
      tx.merchantOffer.findFirstOrThrow.mockRejectedValueOnce(prismaError("P2025"));
      expect(await actions.saveOffer({}, form({ ...offerFields, id: "other-merchants-offer" }))).toEqual({ error: { code: "notFound" } });
      expect(tx.merchantOffer.findFirstOrThrow).toHaveBeenCalledWith({ where: { id: "other-merchants-offer", merchantId: "m1" } });
      expect(tx.merchantOffer.update).not.toHaveBeenCalled();
    });

    it("requires a merchant", async () => {
      expect((await actions.saveOffer({}, form({ titleZh: "9折", descriptionZh: "出示學生證" }))).error).toEqual({ field: "merchantId", code: "invalid" });
    });
  });

  describe("options", () => {
    it("creates a category or an eligibility group", async () => {
      tx.merchantCategory.create.mockResolvedValue({ id: "c1" });
      tx.merchantEligibility.create.mockResolvedValue({ id: "e1" });
      await actions.saveOption({}, form({ kind: "category", nameZh: "餐飲" }));
      await actions.saveOption({}, form({ kind: "eligibility", nameZh: "學生" }));
      expect(tx.merchantCategory.create).toHaveBeenCalledWith({ data: { nameZh: "餐飲", nameEn: null, sortOrder: 0 } });
      expect(tx.merchantEligibility.create).toHaveBeenCalledWith({ data: { nameZh: "學生", nameEn: null, sortOrder: 0 } });
      expect(tx.merchantAuditLog.create.mock.calls.map(([args]) => args.data.targetType)).toEqual(["MERCHANT_CATEGORY", "MERCHANT_ELIGIBILITY"]);
    });

    it("reports a duplicate name on the name field", async () => {
      tx.merchantCategory.create.mockRejectedValueOnce(prismaError("P2002"));
      expect((await actions.saveOption({}, form({ kind: "category", nameZh: "餐飲" }))).error).toEqual({ field: "nameZh", code: "duplicate" });
    });

    it("rejects an unknown option kind", async () => {
      expect((await actions.saveOption({}, form({ kind: "merchant", nameZh: "x" }))).error).toEqual({ field: "kind", code: "invalid" });
      await expect(actions.deleteOption(form({ kind: "merchant", id: "x" }))).rejects.toThrow();
    });

    it("deletes the right table and records it", async () => {
      tx.merchantEligibility.findUnique.mockResolvedValue({ id: "e1", nameZh: "學生" });
      await actions.deleteOption(form({ kind: "eligibility", id: "e1" }));
      expect(tx.merchantEligibility.delete).toHaveBeenCalledWith({ where: { id: "e1" } });
      expect(tx.merchantCategory.delete).not.toHaveBeenCalled();
      expect(tx.merchantAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: "DELETE", targetType: "MERCHANT_ELIGIBILITY" }) });
    });
  });

  describe("importFromSheet", () => {
    it("imports as the signed-in user and returns the counts", async () => {
      const summary = { categories: 2, eligibilities: 1, merchants: 5, offers: 8 };
      importMerchantSheetFromGoogle.mockResolvedValue(summary);
      expect(await actions.importFromSheet()).toEqual({ summary });
      expect(importMerchantSheetFromGoogle).toHaveBeenCalledWith("pr.member@ntusa.ntu.edu.tw");
      expect(revalidatePath).toHaveBeenCalledWith("/merchants", "layout");
    });

    it("passes known import problems through and hides unexpected ones", async () => {
      importMerchantSheetFromGoogle.mockRejectedValueOnce(new MerchantImportError("notEmpty"));
      expect(await actions.importFromSheet()).toEqual({ error: "notEmpty" });
      importMerchantSheetFromGoogle.mockRejectedValueOnce(new Error("quota"));
      expect(await actions.importFromSheet()).toEqual({ error: "generic" });
    });
  });
});
