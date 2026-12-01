import { describe, expect, it } from "vitest";
import { isSafeLink, safeRedirectPath } from "@/lib/utils";
import { storeSettingsSchema } from "@/server/settings";

describe("open-redirect protection", () => {
  it("keeps same-site paths", () => {
    expect(safeRedirectPath("/account/orders?x=1#y")).toBe("/account/orders?x=1#y");
    expect(safeRedirectPath("/checkout")).toBe("/checkout");
  });
  it.each(["//evil.com", "/\\evil.com", "/\t/evil.com", "/\n/evil.com", "/%09/evil.com".replace("%09", "\t"), "https://evil.com", "javascript:alert(1)", "evil.com", "", null, "/" + "a".repeat(600)])("rejects %j", (v) => {
    expect(safeRedirectPath(v as string | null, "/fallback")).toBe("/fallback");
  });
});

describe("admin-entered links", () => {
  it("allows paths and https only", () => {
    expect(isSafeLink("/shop")).toBe(true);
    expect(isSafeLink("https://instagram.com/x")).toBe(true);
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "//evil.com", "http://plain.example", "vbscript:x"]) expect(isSafeLink(bad)).toBe(false);
  });
  it("drops unsafe settings links instead of storing them", () => {
    const s = storeSettingsSchema.parse({
      logoUrl: "javascript:alert(1)",
      announcements: [{ text: "Hi", href: "//evil.com" }],
      social: { instagram: "@theotakubazaar", x: "javascript:alert(1)", youtube: "https://youtube.com/@a" },
    });
    expect(s.logoUrl).toBe("/img/logo.png");
    expect(s.announcements[0]!.href).toBe("");
    expect(s.social).toMatchObject({ instagram: "@theotakubazaar", x: "", youtube: "https://youtube.com/@a" });
  });
  it("fills nested defaults (zod 4 prefault)", () => {
    const s = storeSettingsSchema.parse({});
    expect(s.loyalty.pointsPer100).toBe(2);
    expect(s.security.requireStaffTwoStep).toBe(false);
    expect(s.business.ownerName).toBe("Satyam Behera");
  });
});
