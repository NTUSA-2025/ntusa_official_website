"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { logger } from "@/lib/logger";
import {
  auditSnapshot,
  isMerchantManager,
  MerchantFormError,
  parseMerchantForm,
  parseOfferForm,
  parseOptionForm,
} from "@/lib/merchant-admin";
import { importMerchantSheetFromGoogle, MerchantImportError, type MerchantImportSummary } from "@/lib/merchant-sheet-import";
import prisma from "@/lib/prisma";

export type AdminFormState = {
  /** `field` is the input to highlight; `code` is a merchantAdmin.errors message key. */
  error?: { field?: string; code: string };
  saved?: boolean;
  /** Echoed back on error so the form keeps what the editor typed. */
  values?: Record<string, string>;
};

export type ImportState = { error?: string; summary?: MerchantImportSummary };

class ForbiddenError extends Error {}

/** Every action re-checks the session: actions are reachable by direct POST, not only through the admin UI. */
async function requireManager(): Promise<string> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email || !isMerchantManager(session)) {
    logger.warn("merchants.admin_forbidden", { actor: session?.user?.email ?? null });
    throw new ForbiddenError();
  }
  return session.user.email.toLowerCase();
}

function formValues(form: FormData): Record<string, string> {
  return Object.fromEntries([...form.entries()].flatMap(([key, value]) => (typeof value === "string" ? [[key, value]] : [])));
}

function prismaCode(error: unknown): string | null {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : null;
}

/** Maps a failure to form feedback; unexpected errors are logged and shown generically. */
function failure(error: unknown, form: FormData, event: string, foreignKeyField?: string): AdminFormState {
  const values = formValues(form);
  if (error instanceof ForbiddenError) return { error: { code: "forbidden" } };
  if (error instanceof MerchantFormError) return { error: { field: error.field, code: error.code }, values };
  const code = prismaCode(error);
  if (code === "P2002") return { error: { field: "nameZh", code: "duplicate" }, values };
  if (code === "P2003" && foreignKeyField) return { error: { field: foreignKeyField, code: "invalid" }, values };
  if (code === "P2025") return { error: { code: "notFound" } };
  logger.error(event, { error });
  return { error: { code: "generic" }, values };
}

function revalidateMerchants() {
  // The public list, detail pages, and every admin page.
  revalidatePath("/merchants", "layout");
}

function requiredId(form: FormData, field: string): string {
  const id = form.get(field);
  if (typeof id !== "string" || !id) throw new MerchantFormError(field, "invalid");
  return id;
}

export async function saveMerchant(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  let createdId: string | null = null;
  try {
    const actor = await requireManager();
    const input = parseMerchantForm(form);
    const id = form.get("id");
    if (typeof id === "string" && id) {
      await prisma.$transaction(async (tx) => {
        const before = await tx.merchant.findUniqueOrThrow({ where: { id } });
        const after = await tx.merchant.update({ where: { id }, data: { ...input, updatedBy: actor } });
        await tx.merchantAuditLog.create({
          data: { actor, action: "UPDATE", targetType: "MERCHANT", targetId: id, before: auditSnapshot(before), after: auditSnapshot(after) },
        });
      });
    } else {
      const created = await prisma.$transaction(async (tx) => {
        const merchant = await tx.merchant.create({ data: { ...input, createdBy: actor, updatedBy: actor } });
        await tx.merchantAuditLog.create({
          data: { actor, action: "CREATE", targetType: "MERCHANT", targetId: merchant.id, after: auditSnapshot(merchant) },
        });
        return merchant;
      });
      createdId = created.id;
    }
    revalidateMerchants();
  } catch (error) {
    return failure(error, form, "merchants.admin_merchant_save_failed", "categoryId");
  }
  // Outside try: redirect works by throwing.
  if (createdId) redirect(`/merchants/manage/${createdId}`);
  return { saved: true };
}

export async function deleteMerchant(form: FormData): Promise<void> {
  const actor = await requireManager();
  const id = requiredId(form, "id");
  await prisma.$transaction(async (tx) => {
    const before = await tx.merchant.findUnique({ where: { id }, include: { offers: true } });
    if (!before) return;
    await tx.merchant.delete({ where: { id } });
    await tx.merchantAuditLog.create({
      data: { actor, action: "DELETE", targetType: "MERCHANT", targetId: id, before: auditSnapshot(before) },
    });
  });
  revalidateMerchants();
  redirect("/merchants/manage");
}

export async function saveOffer(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  try {
    const actor = await requireManager();
    const merchantId = requiredId(form, "merchantId");
    const input = parseOfferForm(form);
    const id = form.get("id");
    await prisma.$transaction(async (tx) => {
      if (typeof id === "string" && id) {
        const before = await tx.merchantOffer.findFirstOrThrow({ where: { id, merchantId } });
        const after = await tx.merchantOffer.update({ where: { id }, data: { ...input, updatedBy: actor } });
        await tx.merchantAuditLog.create({
          data: { actor, action: "UPDATE", targetType: "MERCHANT_OFFER", targetId: id, before: auditSnapshot(before), after: auditSnapshot(after) },
        });
      } else {
        const offer = await tx.merchantOffer.create({ data: { ...input, merchantId, createdBy: actor, updatedBy: actor } });
        await tx.merchantAuditLog.create({
          data: { actor, action: "CREATE", targetType: "MERCHANT_OFFER", targetId: offer.id, after: auditSnapshot(offer) },
        });
      }
    });
    revalidateMerchants();
    return { saved: true };
  } catch (error) {
    return failure(error, form, "merchants.admin_offer_save_failed", "eligibilityId");
  }
}

export async function deleteOffer(form: FormData): Promise<void> {
  const actor = await requireManager();
  const id = requiredId(form, "id");
  await prisma.$transaction(async (tx) => {
    const before = await tx.merchantOffer.findUnique({ where: { id } });
    if (!before) return;
    await tx.merchantOffer.delete({ where: { id } });
    await tx.merchantAuditLog.create({
      data: { actor, action: "DELETE", targetType: "MERCHANT_OFFER", targetId: id, before: auditSnapshot(before) },
    });
  });
  revalidateMerchants();
}

type OptionKind = "category" | "eligibility";

function optionKind(form: FormData): OptionKind {
  const kind = form.get("kind");
  if (kind !== "category" && kind !== "eligibility") throw new MerchantFormError("kind", "invalid");
  return kind;
}

const OPTION_TARGET: Record<OptionKind, string> = { category: "MERCHANT_CATEGORY", eligibility: "MERCHANT_ELIGIBILITY" };

export async function saveOption(_previous: AdminFormState, form: FormData): Promise<AdminFormState> {
  try {
    const actor = await requireManager();
    const kind = optionKind(form);
    const input = parseOptionForm(form);
    const id = form.get("id");
    const targetType = OPTION_TARGET[kind];
    await prisma.$transaction(async (tx) => {
      // The two option tables share a shape; keep the branches explicit for Prisma's types.
      if (typeof id === "string" && id) {
        const before = kind === "category"
          ? await tx.merchantCategory.findUniqueOrThrow({ where: { id } })
          : await tx.merchantEligibility.findUniqueOrThrow({ where: { id } });
        const after = kind === "category"
          ? await tx.merchantCategory.update({ where: { id }, data: input })
          : await tx.merchantEligibility.update({ where: { id }, data: input });
        await tx.merchantAuditLog.create({
          data: { actor, action: "UPDATE", targetType, targetId: id, before: auditSnapshot(before), after: auditSnapshot(after) },
        });
      } else {
        const created = kind === "category"
          ? await tx.merchantCategory.create({ data: input })
          : await tx.merchantEligibility.create({ data: input });
        await tx.merchantAuditLog.create({
          data: { actor, action: "CREATE", targetType, targetId: created.id, after: auditSnapshot(created) },
        });
      }
    });
    revalidateMerchants();
    return { saved: true };
  } catch (error) {
    return failure(error, form, "merchants.admin_option_save_failed");
  }
}

export async function deleteOption(form: FormData): Promise<void> {
  const actor = await requireManager();
  const kind = optionKind(form);
  const id = requiredId(form, "id");
  await prisma.$transaction(async (tx) => {
    // Merchants and offers using it fall back to "uncategorised" / "pending" (ON DELETE SET NULL).
    const before = kind === "category"
      ? await tx.merchantCategory.findUnique({ where: { id } })
      : await tx.merchantEligibility.findUnique({ where: { id } });
    if (!before) return;
    if (kind === "category") await tx.merchantCategory.delete({ where: { id } });
    else await tx.merchantEligibility.delete({ where: { id } });
    await tx.merchantAuditLog.create({
      data: { actor, action: "DELETE", targetType: OPTION_TARGET[kind], targetId: id, before: auditSnapshot(before) },
    });
  });
  revalidateMerchants();
}

export async function importFromSheet(): Promise<ImportState> {
  try {
    const actor = await requireManager();
    const summary = await importMerchantSheetFromGoogle(actor);
    logger.info("merchants.sheet_imported", { actor, ...summary });
    revalidateMerchants();
    return { summary };
  } catch (error) {
    if (error instanceof ForbiddenError) return { error: "forbidden" };
    if (error instanceof MerchantImportError) return { error: error.code };
    logger.error("merchants.sheet_import_failed", { error });
    return { error: "generic" };
  }
}
