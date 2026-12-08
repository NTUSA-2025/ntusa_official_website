import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { MerchantForm } from "@/components/merchants/admin/MerchantAdminForms";
import styles from "@/components/merchants/admin/merchant-admin.module.css";
import prisma from "@/lib/prisma";

export default async function NewMerchantPage() {
  const t = await getTranslations("merchantAdmin");
  const categories = await prisma.merchantCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { nameZh: "asc" }], select: { id: true, nameZh: true } });
  return (
    <section className={styles.page}>
      <Link className="case-manager-back" href="/merchants/manage">{t("back")}</Link>
      <header className={styles.header}>
        <div>
          <p className="case-eyebrow">{t("eyebrow")}</p>
          <h1>{t("newTitle")}</h1>
        </div>
      </header>
      <section className={styles.panel} aria-labelledby="merchant-form-title">
        <h2 id="merchant-form-title">{t("merchantSection")}</h2>
        <MerchantForm categories={categories} />
      </section>
    </section>
  );
}
