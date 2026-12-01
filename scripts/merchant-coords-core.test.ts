import { describe, expect, it, vi } from "vitest";
import { columnLetter, existingCoordinates, extractAddress, extractPinCoordinates, resolveMapsLink } from "./merchant-coords-core.mjs";

const DESKTOP_URL =
  "https://www.google.com/maps/place/Popeyes/@25.067164,121.6168995,15z/data=!3m1!4b1!4m6!3m5!1s0x3:0x1!8m2!3d25.0170553!4d121.5323589!16s";
const PHONE_URL = "https://maps.google.com/?q=106%E8%87%BA%E5%8C%97%E5%B8%82%E7%BE%85%E6%96%AF%E7%A6%8F%E8%B7%AF&ftid=0x1:0x2";

function redirect(location: string) {
  return new Response(null, { status: 302, headers: { location } });
}

describe("merchant coordinate helpers", () => {
  it("reads the place pin and ignores the @ viewport", () => {
    expect(extractPinCoordinates(DESKTOP_URL)).toEqual({ lat: 25.0170553, lng: 121.5323589 });
    expect(extractPinCoordinates(encodeURI(DESKTOP_URL).replaceAll("!", "%21"))).toEqual({ lat: 25.0170553, lng: 121.5323589 });
    expect(extractPinCoordinates("https://www.google.com/maps/@25.06,121.61,15z")).toBeNull();
    expect(extractPinCoordinates("https://www.google.com/maps/place/x/data=!3d95!4d121")).toBeNull();
  });

  it("extracts the address from phone-shared links", () => {
    expect(extractAddress(PHONE_URL)).toBe("106臺北市羅斯福路");
    expect(extractAddress("https://example.com/?q=x")).toBeNull();
  });

  it("follows short-link redirects until the pin appears", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(redirect("https://goo.gl/maps/abc"))
      .mockResolvedValueOnce(redirect(DESKTOP_URL));
    await expect(resolveMapsLink("https://maps.app.goo.gl/abc", fetchImpl)).resolves.toMatchObject({ status: "found", lat: 25.0170553, lng: 121.5323589 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("reports phone links, unsafe redirects, bad links, and network errors as manual", async () => {
    await expect(resolveMapsLink("https://maps.app.goo.gl/abc", vi.fn().mockResolvedValueOnce(redirect(PHONE_URL)).mockResolvedValueOnce(new Response("", { status: 200 }))))
      .resolves.toMatchObject({ status: "manual", reason: "no_coordinates", address: "106臺北市羅斯福路" });
    const offsite = vi.fn().mockResolvedValueOnce(redirect("https://evil.example/!3d25!4d121"));
    await expect(resolveMapsLink("https://maps.app.goo.gl/abc", offsite)).resolves.toMatchObject({ status: "manual", reason: "no_coordinates" });
    expect(offsite).toHaveBeenCalledOnce();
    await expect(resolveMapsLink("javascript:alert(1)", vi.fn())).resolves.toMatchObject({ status: "manual", reason: "invalid_link" });
    await expect(resolveMapsLink("https://maps.app.goo.gl/abc", vi.fn().mockRejectedValue(new Error("offline")))).resolves.toMatchObject({ status: "manual", reason: "request_failed" });
  });

  it("validates existing sheet values like the website does", () => {
    expect(existingCoordinates(25.01, "121.53")).toEqual({ lat: 25.01, lng: 121.53 });
    expect(existingCoordinates("", 121.53)).toBeNull();
    expect(existingCoordinates(0, 0)).toBeNull();
  });

  it("converts column indexes to spreadsheet letters", () => {
    expect([0, 6, 25, 26].map(columnLetter)).toEqual(["A", "G", "Z", "AA"]);
  });
});
