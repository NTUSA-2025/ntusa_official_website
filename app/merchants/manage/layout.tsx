import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth/next";
import { getTranslations } from "next-intl/server";
import { authOptions } from "@/lib/auth";
import { isMerchantManager } from "@/lib/merchant-admin";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("merchantAdmin");
  return { title: t("title"), robots: { index: false, follow: false } };
}

export default async function MerchantAdminLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) redirect("/api/auth/signin?callbackUrl=/merchants/manage");
  if (!isMerchantManager(session)) redirect("/");
  return children;
}
