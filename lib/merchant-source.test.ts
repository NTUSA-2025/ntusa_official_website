import { describe, expect, it } from "vitest";
import { chooseMerchantSource, readMerchantSourceSetting } from "./merchant-source";

describe("readMerchantSourceSetting", () => {
  it("accepts database and sheet in any case, and treats anything else as auto", () => {
    expect(readMerchantSourceSetting("database")).toBe("database");
    expect(readMerchantSourceSetting(" Sheet ")).toBe("sheet");
    expect(readMerchantSourceSetting(undefined)).toBe("auto");
    expect(readMerchantSourceSetting("")).toBe("auto");
    expect(readMerchantSourceSetting("postgres")).toBe("auto");
  });
});

describe("chooseMerchantSource", () => {
  it.each([
    // setting, merchants in DB (null = no tables), sheet configured, expected
    ["auto", null, true, "sheet"],
    ["auto", 0, true, "sheet"],
    ["auto", 1, true, "database"],
    ["auto", null, false, "database"],
    ["auto", 0, false, "database"],
    ["sheet", 5, true, "sheet"],
    ["sheet", 5, false, "sheet"],
    ["database", 0, true, "database"],
  ] as const)("%s with %s merchants and sheet configured=%s → %s", (setting, merchantCount, sheetConfigured, expected) => {
    expect(chooseMerchantSource({ setting, merchantCount, sheetConfigured })).toBe(expected);
  });
});
