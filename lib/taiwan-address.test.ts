import { describe, expect, it } from "vitest";
import { addressKeyFromRow, normalizeAddressText, parseTaiwanAddress, twd97ToWgs84 } from "./taiwan-address.mjs";

describe("normalizeAddressText", () => {
  it("converts full-width text, 台, spaces, and hyphenated numbers", () => {
    expect(normalizeAddressText("台北市 羅斯福路三段２８３巷２０號")).toBe("臺北市羅斯福路三段283巷20號");
    expect(normalizeAddressText("新生南路三段96-1號")).toBe("新生南路三段96之1號");
  });
});

describe("addressKeyFromRow", () => {
  it("keeps ground-floor numbers and drops upper floors and unknown districts", () => {
    const row = { districtCode: "63000030", road: "羅斯福路三段", lane: "２８３巷", alley: "", number: "２０號" };
    expect(addressKeyFromRow(row)).toEqual({ districtCode: "63000030", road: "羅斯福路三段", lane: "283巷", alley: "", number: "20號" });
    expect(addressKeyFromRow({ ...row, number: "９６之１號" })?.number).toBe("96之1號");
    expect(addressKeyFromRow({ ...row, number: "２０號二樓" })).toBeNull();
    expect(addressKeyFromRow({ ...row, number: "附２０號" })).toBeNull();
    expect(addressKeyFromRow({ ...row, districtCode: "99999999" })).toBeNull();
  });
});

describe("parseTaiwanAddress", () => {
  it("parses the addresses found in real phone-shared Google Maps links", () => {
    expect(parseTaiwanAddress("106臺北市大安區大學里羅斯福路三段283巷20號書屋花甲Ｘ而立書店（台大店）一樓")).toEqual({
      countyCode: "63000", districtCode: "63000030", road: "羅斯福路三段", lane: "283巷", alley: "", number: "20號",
    });
    // The store name sits between the road and the number.
    expect(parseTaiwanAddress("106臺北市大安區大學里新生南路三段韓國時間96之1號")).toMatchObject({
      districtCode: "63000030", road: "新生南路三段", lane: "", number: "96之1號",
    });
    expect(parseTaiwanAddress("106臺北市大安區大學里羅斯福路三段249號樂田麵包屋 (台電大樓門市)")).toMatchObject({ road: "羅斯福路三段", number: "249號" });
    expect(parseTaiwanAddress("100臺北市中正區水源里羅斯福路四段52巷6號築本屋公館店")).toMatchObject({
      districtCode: "63000050", road: "羅斯福路四段", lane: "52巷", number: "6號",
    });
  });

  it("keeps the district so same-name roads in different districts are not confused", () => {
    expect(parseTaiwanAddress("220新北市板橋區明翠里四維路227號舒活牙醫診所-新北板橋植牙")).toEqual({
      countyCode: "65000", districtCode: "65000010", road: "四維路", lane: "", alley: "", number: "227號",
    });
  });

  it("handles addresses without county, district, or village, plus lanes and alleys", () => {
    expect(parseTaiwanAddress("大安區羅斯福路三段283巷14弄3號")).toMatchObject({ countyCode: "63000", districtCode: "63000030", lane: "283巷", alley: "14弄", number: "3號" });
    expect(parseTaiwanAddress("羅斯福路三段249號")).toEqual({ countyCode: null, districtCode: null, road: "羅斯福路三段", lane: "", alley: "", number: "249號" });
  });

  it("returns null when there is no road and house number", () => {
    expect(parseTaiwanAddress("臺大公館")).toBeNull();
    expect(parseTaiwanAddress("羅斯福路三段")).toBeNull();
    expect(parseTaiwanAddress("")).toBeNull();
  });
});

describe("twd97ToWgs84", () => {
  it("maps the projection origin onto the 121°E central meridian and the equator", () => {
    const origin = twd97ToWgs84(250000, 0);
    expect(origin.lat).toBeCloseTo(0, 8);
    expect(origin.lng).toBeCloseTo(121, 8);
  });

  it("converts real Taipei and New Taipei address points to their known positions", () => {
    // Raw rows from the datasets: 大安區新生南路三段96之1號 and 板橋區明翠里四維路227號.
    const taipei = twd97ToWgs84(303807.59017443063, 2767786.9696026728);
    expect(taipei.lat).toBeCloseTo(25.0171859, 6);
    expect(taipei.lng).toBeCloseTo(121.5331343, 6);
    const newTaipei = twd97ToWgs84(296815.659102559, 2768876.5610516723);
    expect(newTaipei.lat).toBeCloseTo(25.027255, 6);
    expect(newTaipei.lng).toBeCloseTo(121.463896, 6);
  });
});
