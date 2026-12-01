import { describe, expect, it, vi } from "vitest";
import { notFound } from "next/navigation";
import CampusToolsPage from "./page";

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NOT_FOUND");
  }),
}));

describe("CampusToolsPage", () => {
  it("returns 404 via notFound while the route is disabled", () => {
    expect(() => CampusToolsPage()).toThrow("NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });
});
