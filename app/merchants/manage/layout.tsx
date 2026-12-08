import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth/next";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { isMerchantManager, isMerchantTableMissing } from "@/lib/merchant-admin";
import styles from "@/components/merchants/admin/merchant-admin.module.css";
import prisma from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("merchantAdmin");
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function MerchantAdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) redirect("/api/auth/signin?callbackUrl=/merchants/manage");
  if (!isMerchantManager(session)) redirect("/");
  try {
    await prisma.merchant.count();
  } catch (error) {
    if (!isMerchantTableMissing(error)) throw error;
    const t = await getTranslations("merchantAdmin");
    return (
      <section className={styles.page}>
        <p className="case-manager-message" role="alert">{t("migrationPending")}</p>
      </section>
    );
  }
  return children;
}
