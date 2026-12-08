import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { DeleteButton, MerchantForm, OfferForm } from "@/components/merchants/admin/MerchantAdminForms";
import styles from "@/components/merchants/admin/merchant-admin.module.css";
import { OFFER_ORDER } from "@/lib/get-merchant-directory";
import { formatCoordinates, formatDateOnly } from "@/lib/merchant-admin";
import { todayInTaipei } from "@/lib/merchants";
import prisma from "@/lib/prisma";

const OPTION_ORDER = [{ sortOrder: "asc" as const }, { nameZh: "asc" as const }];

export default async function EditMerchantPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getTranslations("merchantAdmin");
  const [merchant, categories, eligibilities] = await Promise.all([
    prisma.merchant.findUnique({ where: { id }, include: { offers: { orderBy: OFFER_ORDER } } }),
    prisma.merchantCategory.findMany({ orderBy: OPTION_ORDER, select: { id: true, nameZh: true } }),
    prisma.merchantEligibility.findMany({ orderBy: OPTION_ORDER, select: { id: true, nameZh: true } }),
  ]);
  if (!merchant) notFound();
  const today = todayInTaipei();

  return (
    <section className={styles.page}>
      <Link className="case-manager-back" href="/merchants/manage">{t("back")}</Link>
      <header className={styles.header}>
        <div>
          <p className="case-eyebrow">{t("merchantNumber", { number: merchant.number })}</p>
          <h1>{merchant.nameZh}</h1>
        </div>
        <div className={styles.headerActions}>
          <Link className="btn btn-outline" href={`/merchants/${merchant.number}`}>{t("publicLink")}</Link>
        </div>
      </header>

      <div className={styles.stack}>
        <section className={styles.panel} aria-labelledby="merchant-form-title">
          <h2 id="merchant-form-title">{t("merchantSection")}</h2>
          <MerchantForm
            categories={categories}
            merchant={{
              id: merchant.id,
              nameZh: merchant.nameZh,
              nameEn: merchant.nameEn ?? "",
              categoryId: merchant.categoryId ?? "",
              mapsUrl: merchant.mapsUrl ?? "",
              coordinates: formatCoordinates(merchant.latitude, merchant.longitude),
              isPublished: merchant.isPublished,
            }}
          />
        </section>

        <section className={styles.panel} aria-labelledby="merchant-offers-title">
          <div className={styles.sectionHeading}>
            <h2 id="merchant-offers-title">{t("offersTitle")}</h2>
            <span>{t("offerCount", { count: merchant.offers.length })}</span>
          </div>
          {merchant.offers.length ? (
            <ul className={styles.offerList}>
              {merchant.offers.map((offer) => {
                const dueDate = formatDateOnly(offer.dueDate);
                const expired = Boolean(dueDate && dueDate < today);
                return (
                  <li key={offer.id} className={styles.offerItem}>
                    <div className={styles.offerHead}>
                      <h3>{offer.titleZh}</h3>
                      <div className={styles.badges}>
                        {!offer.isPublished ? <span className="case-manager-status">{t("offerHidden")}</span> : null}
                        {expired ? <span className={`case-manager-status ${styles.badgeWarning}`}>{t("expired")}</span> : null}
                        <DeleteButton target="offer" fields={{ id: offer.id }} confirmText={t("deleteOfferConfirm")} label={t("delete")} />
                      </div>
                    </div>
                    <OfferForm
                      merchantId={merchant.id}
                      eligibilities={eligibilities}
                      offer={{
                        id: offer.id,
                        titleZh: offer.titleZh,
                        titleEn: offer.titleEn ?? "",
                        descriptionZh: offer.descriptionZh,
                        descriptionEn: offer.descriptionEn ?? "",
                        eligibilityId: offer.eligibilityId ?? "",
                        limitationsZh: offer.limitationsZh ?? "",
                        limitationsEn: offer.limitationsEn ?? "",
                        dueDate,
                        isPublished: offer.isPublished,
                        sortOrder: offer.sortOrder,
                      }}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="case-manager-empty">{t("noOffers")}</p>
          )}
          <details className={styles.newOffer} open={merchant.offers.length === 0}>
            <summary>{t("newOffer")}</summary>
            <OfferForm merchantId={merchant.id} eligibilities={eligibilities} />
          </details>
        </section>

        <div className={styles.dangerZone}>
          <DeleteButton
            target="merchant"
            fields={{ id: merchant.id }}
            confirmText={t("deleteMerchantConfirm", { name: merchant.nameZh })}
            label={t("deleteMerchant")}
          />
        </div>
      </div>
    </section>
  );
}
