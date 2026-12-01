import { describe, expect, it, vi } from "vitest";
import { findAddressCoordinates } from "./address-lookup.mjs";

const point = (latitude: number, longitude: number, districtCode = "63000030") => ({ latitude, longitude, districtCode });

describe("findAddressCoordinates", () => {
  it("queries by road, number, lane, alley, and the parsed district", async () => {
    const runQuery = vi.fn().mockResolvedValue([point(25.0186381, 121.5317001)]);
    await expect(findAddressCoordinates("106臺北市大安區大學里羅斯福路三段283巷20號書屋花甲", runQuery)).resolves.toEqual({ lat: 25.0186381, lng: 121.5317001 });
    const [sql, params] = runQuery.mock.calls[0];
    expect(sql).toContain('"districtCode" = $5');
    expect(params).toEqual(["羅斯福路三段", "20號", "283巷", "", "63000030"]);
  });

  it("limits to the county when only the city is known, and searches everywhere when neither is", async () => {
    const runQuery = vi.fn().mockResolvedValue([point(25.02, 121.46)]);
    await findAddressCoordinates("新北市四維路227號", runQuery);
    expect(runQuery.mock.calls[0][0]).toContain('"districtCode" LIKE $5');
    expect(runQuery.mock.calls[0][1][4]).toBe("65000%");

    await findAddressCoordinates("羅斯福路三段249號", runQuery);
    expect(runQuery.mock.calls[1][0]).not.toContain("$5");
  });

  it("returns null when the address is missing, unparseable, or ambiguous", async () => {
    await expect(findAddressCoordinates("四維路227號", vi.fn().mockResolvedValue([point(25.02, 121.46, "65000010"), point(25.01, 121.42, "65000050")]))).resolves.toBeNull();
    await expect(findAddressCoordinates("羅斯福路三段249號", vi.fn().mockResolvedValue([]))).resolves.toBeNull();
    const runQuery = vi.fn();
    await expect(findAddressCoordinates("臺大公館", runQuery)).resolves.toBeNull();
    expect(runQuery).not.toHaveBeenCalled();
  });
});
