import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { ImportPanel } from "@/components/merchants/admin/MerchantAdminForms";
import styles from "@/components/merchants/admin/merchant-admin.module.css";
import { MERCHANT_ORDER } from "@/lib/get-merchant-directory";
import { isMerchantTableMissing } from "@/lib/merchant-admin";
import { isMerchantSheetConfigured } from "@/lib/merchant-sheet-import";
import { todayInTaipei } from "@/lib/merchants";
import prisma from "@/lib/prisma";

async function getMerchants() {
  return prisma.merchant.findMany({
    orderBy: MERCHANT_ORDER,
    select: {
      id: true,
      number: true,
      nameZh: true,
      nameEn: true,
      isPublished: true,
      category: { select: { nameZh: true } },
      offers: { select: { isPublished: true, dueDate: true } },
    },
  });
}

export default async function MerchantAdminPage() {
  const t = await getTranslations("merchantAdmin");
  let merchants: Awaited<ReturnType<typeof getMerchants>> = [];
  let migrationPending = false;
  try {
    merchants = await getMerchants();
  } catch (error) {
    if (!isMerchantTableMissing(error)) throw error;
    migrationPending = true;
  }
  const today = todayInTaipei();
  const isActive = (offer: { isPublished: boolean; dueDate: Date | null }) =>
    offer.isPublished && (!offer.dueDate || offer.dueDate.toISOString().slice(0, 10) >= today);

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <div>
          <p className="case-eyebrow">{t("eyebrow")}</p>
          <h1>{t("title")}</h1>
          <p>{t("description")}</p>
        </div>
        <div className={styles.headerActions}>
          <Link className="btn btn-outline" href="/merchants">{t("viewPublic")}</Link>
          <Link className="btn btn-outline" href="/merchants/manage/options">{t("manageOptions")}</Link>
          <Link className="btn btn-primary" href="/merchants/manage/new">{t("newMerchant")}</Link>
        </div>
      </header>

      {migrationPending ? <p className="case-manager-message" role="alert">{t("migrationPending")}</p> : null}

      <div className={styles.stack}>
        {!migrationPending && merchants.length === 0 && isMerchantSheetConfigured() ? <ImportPanel /> : null}

        <section className={styles.panel} aria-labelledby="merchant-list-title">
          <div className={styles.sectionHeading}>
            <h2 id="merchant-list-title">{t("allMerchants")}</h2>
            <span>{t("merchantCount", { count: merchants.length })}</span>
          </div>
          {merchants.length ? (
            <ul className={styles.merchantList}>
              {merchants.map((merchant) => (
                <li key={merchant.id}>
                  <Link className={styles.merchantLink} href={`/merchants/manage/${merchant.id}`}>
                    <span className={styles.merchantNumber}>#{merchant.number}</span>
                    <p className={styles.merchantName}>{merchant.nameZh}{merchant.nameEn ? `｜${merchant.nameEn}` : ""}</p>
                    <span className={`case-manager-status ${merchant.isPublished ? "public" : ""}`}>
                      {t(merchant.isPublished ? "published" : "unpublished")}
                    </span>
                    <p className={styles.merchantMeta}>
                      {merchant.category?.nameZh ?? t("noCategory")}・{t("offerSummary", { active: merchant.offers.filter(isActive).length, count: merchant.offers.length })}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="case-manager-empty">{t("empty")}</p>
          )}
        </section>
      </div>
    </section>
  );
}
