/**
 * During the move from the Google Sheet to Postgres the public directory can read either source.
 * MERCHANTS_SOURCE=auto (default) uses the database once it holds any merchant, and the sheet
 * until then, so importing in the admin switches the site over with no gap. `database` or `sheet`
 * forces one source, e.g. to fall back to the sheet if something goes wrong.
 */
export type MerchantSource = "database" | "sheet";
export type MerchantSourceSetting = "auto" | MerchantSource;

export function readMerchantSourceSetting(value: string | undefined): MerchantSourceSetting {
  const normalized = value?.trim().toLowerCase();
  return normalized === "database" || normalized === "sheet" ? normalized : "auto";
}

export function chooseMerchantSource({
  setting,
  merchantCount,
  sheetConfigured,
}: {
  setting: MerchantSourceSetting;
  /** null when the merchant tables do not exist yet (migration not applied). */
  merchantCount: number | null;
  sheetConfigured: boolean;
}): MerchantSource {
  if (setting !== "auto") return setting;
  if (!sheetConfigured) return "database";
  return merchantCount === null || merchantCount === 0 ? "sheet" : "database";
}
