import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { DeleteButton, OptionForm } from "@/components/merchants/admin/MerchantAdminForms";
import styles from "@/components/merchants/admin/merchant-admin.module.css";
import prisma from "@/lib/prisma";

const OPTION_ORDER = [{ sortOrder: "asc" as const }, { nameZh: "asc" as const }];

export default async function MerchantOptionsPage() {
  const t = await getTranslations("merchantAdmin");
  const [categories, eligibilities] = await Promise.all([
    prisma.merchantCategory.findMany({ orderBy: OPTION_ORDER, include: { _count: { select: { merchants: true } } } }),
    prisma.merchantEligibility.findMany({ orderBy: OPTION_ORDER, include: { _count: { select: { offers: true } } } }),
  ]);
  const sections = [
    { kind: "category" as const, title: t("categoriesTitle"), items: categories.map((item) => ({ ...item, usage: item._count.merchants })) },
    { kind: "eligibility" as const, title: t("eligibilitiesTitle"), items: eligibilities.map((item) => ({ ...item, usage: item._count.offers })) },
  ];

  return (
    <section className={styles.page}>
      <Link className="case-manager-back" href="/merchants/manage">{t("back")}</Link>
      <header className={styles.header}>
        <div>
          <p className="case-eyebrow">{t("eyebrow")}</p>
          <h1>{t("optionsTitle")}</h1>
          <p>{t("optionsDescription")}</p>
        </div>
      </header>
      <div className={styles.optionsLayout}>
        {sections.map((section) => (
          <section key={section.kind} className={styles.panel} aria-labelledby={`merchant-${section.kind}-title`}>
            <div className={styles.sectionHeading}>
              <h2 id={`merchant-${section.kind}-title`}>{section.title}</h2>
              <span>{t("offerCount", { count: section.items.length })}</span>
            </div>
            {section.items.length ? (
              <ul className={styles.optionList}>
                {section.items.map((item) => (
                  <li key={item.id} className={styles.optionItem}>
                    <OptionForm kind={section.kind} option={{ id: item.id, nameZh: item.nameZh, nameEn: item.nameEn ?? "", sortOrder: item.sortOrder }} />
                    <div className={styles.optionFooter}>
                      <span>{t("optionUsage", { count: item.usage })}</span>
                      <DeleteButton
                        target="option"
                        fields={{ id: item.id, kind: section.kind }}
                        confirmText={t("deleteOptionConfirm", { name: item.nameZh })}
                        label={t("delete")}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="case-manager-empty">{t("noOptions")}</p>
            )}
            <OptionForm kind={section.kind} />
          </section>
        ))}
      </div>
    </section>
  );
}
