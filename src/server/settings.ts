import { cache } from "react";
import { z } from "zod";
import { db } from "@/server/db";
import { clearMemo, memo } from "@/server/memo";
import { THEME_IDS } from "@/lib/themes";
import { isSafeLink } from "@/lib/utils";

// Admin-entered links: only same-site paths or https:// URLs survive (no javascript:, data:, //host).
// Unsafe values are dropped rather than failing the whole settings object; saveSettingsAction reports them.
const link = (fallback = "") => z.string().max(500).default(fallback).transform((v) => (v === "" || isSafeLink(v.trim()) ? v.trim() : fallback));
// Social fields accept a handle/number or an https URL; anything else with a scheme is dropped.
const social = () => z.string().max(200).default("").transform((v) => (/^[a-z][a-z0-9+.-]*:/i.test(v.trim()) && !/^https:\/\//i.test(v.trim()) ? "" : v.trim()));

// Menu links: a same-site path ("/shop") or an https:// URL. Validated again when saved.
const navItem = z.object({
  label: z.string().trim().min(1).max(40),
  href: z.string().trim().min(1).max(300).refine((v) => isSafeLink(v), "Links must start with / or https://"),
  highlight: z.boolean().default(false), // shown in the accent colour, e.g. "Sale"
});

export const DEFAULT_HEADER_LINKS = [
  { label: "Clothing", href: "/c/clothing", highlight: false },
  { label: "Collectibles", href: "/c/figures-collectibles", highlight: false },
  { label: "New", href: "/shop?new=1&sort=newest", highlight: false },
  { label: "Gifts", href: "/c/gifts", highlight: false },
  { label: "Blog", href: "/blog", highlight: false },
  { label: "Sale", href: "/shop?sale=1&sort=discount", highlight: true },
];

export const DEFAULT_FOOTER_COLUMNS = [
  { title: "Shop", auto: "categories" as const, links: [{ label: "All products", href: "/shop" }, { label: "Sale", href: "/shop?sale=1" }] },
  { title: "Anime", auto: "anime" as const, links: [{ label: "All series", href: "/anime" }] },
  {
    title: "Help",
    auto: "none" as const,
    links: [
      { label: "Help & support", href: "/support" },
      { label: "Contact us", href: "/pages/contact" },
      { label: "Track your order", href: "/track" },
      { label: "Shipping", href: "/pages/shipping-policy" },
      { label: "Returns & refunds", href: "/pages/returns-policy" },
      { label: "Cancellations", href: "/pages/cancellation-policy" },
      { label: "Payments", href: "/pages/payment-policy" },
      { label: "Grievance redressal", href: "/pages/grievance-redressal" },
      { label: "My account", href: "/account" },
    ],
  },
  {
    title: "Company",
    auto: "none" as const,
    links: [
      { label: "About us", href: "/pages/about" },
      { label: "Blog", href: "/blog" },
      { label: "Privacy policy", href: "/pages/privacy-policy" },
      { label: "Terms & conditions", href: "/pages/terms" },
      { label: "Cookie policy", href: "/pages/cookie-policy" },
      { label: "Disclaimer", href: "/pages/disclaimer" },
      { label: "IP policy", href: "/pages/intellectual-property" },
    ],
  },
];

export const INTRO_STYLES = ["curtain", "shutter", "ink", "fade"] as const;
export type IntroStyle = (typeof INTRO_STYLES)[number];

// Store-wide settings live in the Setting table under the "store" key and are editable in admin.
// Defaults keep the store usable before anything is configured.

export const storeSettingsSchema = z.object({
  name: z.string().default("The Otaku Bazaar"),
  tagline: z.string().default("Anime merch for fans who actually watch the show"),
  logoUrl: link("/img/logo.png"),
  baseCurrency: z.string().length(3).default("INR"),
  locale: z.string().default("en-IN"),
  defaultMarket: z.string().default("IN"),
  freeShippingThreshold: z.number().int().nonnegative().default(99_900),
  standardShipping: z.number().int().nonnegative().default(4_900),
  taxInclusive: z.boolean().default(true),
  taxRateBps: z.number().int().nonnegative().default(1_800),
  taxLabel: z.string().default("GST"),
  maxQtyPerLine: z.number().int().positive().default(10),
  giftWrapPrice: z.number().int().nonnegative().default(4_900),
  loyalty: z
    .object({
      enabled: z.boolean().default(true),
      pointsPer100: z.number().int().min(0).max(100).default(2), // points earned per ₹100 paid
      pointValue: z.number().int().min(1).max(10_000).default(100), // paise per point (100 = ₹1)
      minRedeem: z.number().int().min(0).default(50),
      maxRedeemPercent: z.number().int().min(0).max(100).default(20),
      signupBonus: z.number().int().min(0).default(0),
    })
    .prefault({}),
  analytics: z
    .object({
      ga4Id: z.string().default(""),
      metaPixelId: z.string().default(""),
    })
    .prefault({}),
  cod: z
    .object({
      enabled: z.boolean().default(true),
      maxOrder: z.number().int().nonnegative().default(500_000), // ₹5,000
      fee: z.number().int().nonnegative().default(0),
    })
    .prefault({}),
  announcements: z
    .array(z.object({ text: z.string().max(200), href: link().optional() }))
    .max(10)
    .default([
      { text: "Free shipping on orders over ₹999", href: "/shop" },
      { text: "New drop: Jujutsu Kaisen limited hoodies", href: "/anime/jujutsu-kaisen" },
      { text: "Easy 7-day returns on eligible items", href: "/pages/returns-policy" },
    ]),
  support: z
    .object({
      email: z.string().default(""),
      phone: z.string().default(""),
      whatsapp: z.string().default(""),
      hours: z.string().default("Mon–Sat, 10:00–19:00 IST"),
    })
    .prefault({}),
  social: z
    .object({
      instagram: social(),
      facebook: social(),
      youtube: social(),
      x: social(),
      threads: social(),
      discord: social(),
      telegram: social(),
      whatsapp: social(),
      pinterest: social(),
      linkedin: social(),
    })
    .prefault({}),
  // Business identity. India's Consumer Protection (E-Commerce) Rules require the legal name, address,
  // customer care contact and a grievance officer to be displayed on the platform.
  business: z
    .object({
      ownerName: z.string().default("Satyam Behera"),
      legalName: z.string().default(""),
      address: z.string().default(""),
      gstin: z.string().default(""),
      cin: z.string().default(""),
    })
    .prefault({}),
  grievanceOfficer: z
    .object({
      name: z.string().default(""),
      designation: z.string().default("Grievance Officer"),
      email: z.string().default(""),
      phone: z.string().default(""),
    })
    .prefault({}),
  appearance: z
    .object({
      theme: z.enum(THEME_IDS).default("classic"),
      shopperChoice: z.boolean().default(true), // shoppers can pick their own theme from the header
      wallpapers: z.boolean().default(true), // animated backgrounds on anime themes
      // Owner's own "live wallpaper": a looping video, GIF or image behind the whole storefront.
      background: z
        .object({
          enabled: z.boolean().default(false),
          url: link(),
          kind: z.enum(["video", "image"]).default("image"),
          posterUrl: link(), // still image for phones/data saver/reduced motion and while the video loads
          dim: z.number().int().min(0).max(90).default(55), // % darkening so text stays readable
          blur: z.number().int().min(0).max(20).default(0),
          themes: z.array(z.enum(THEME_IDS)).max(20).default([]), // empty = every theme
          mobile: z.enum(["video", "poster", "off"]).default("video"),
          effects: z.boolean().default(true), // keep the theme's particles (leaves, petals…) on top
        })
        .prefault({}),
    })
    .prefault({}),
  // International orders: paid online only (Razorpay international cards / PayPal), shipped at a flat rate.
  international: z
    .object({
      enabled: z.boolean().default(false),
      countries: z.array(z.string().length(2)).max(60).default([]),
      rate: z.number().int().min(0).max(10_000_000).default(149_900), // paise per order
      freeOver: z.number().int().min(0).max(100_000_000).default(0), // 0 = never free
      minDays: z.number().int().min(1).max(90).default(7),
      maxDays: z.number().int().min(1).max(120).default(21),
      note: z.string().max(300).default("Import duties and taxes, if any, are charged by your country's customs on delivery."),
    })
    .prefault({}),
  // One reminder email for carts left without checking out (only to shoppers who opted in to emails).
  cartReminders: z
    .object({
      enabled: z.boolean().default(false),
      delayHours: z.number().int().min(1).max(72).default(4),
      couponCode: z.string().trim().toUpperCase().max(40).default(""), // optional nudge, e.g. COMEBACK5
    })
    .prefault({}),
  security: z
    .object({
      // Every staff account must use an authenticator app before it can open the admin.
      requireStaffTwoStep: z.boolean().default(false),
    })
    .prefault({}),
  // Header menu and footer columns, editable in Admin → Menus.
  navigation: z
    .object({
      shopMenu: z.boolean().default(true), // "Shop" dropdown built from your categories
      animeMenu: z.boolean().default(true), // "Anime" dropdown built from your anime series
      header: z.array(navItem).max(12).default(DEFAULT_HEADER_LINKS),
      footer: z
        .array(
          z.object({
            title: z.string().trim().min(1).max(40),
            auto: z.enum(["none", "categories", "anime"]).default("none"), // list your categories/series automatically
            links: z.array(navItem.omit({ highlight: true })).max(15).default([]),
          }),
        )
        .max(5)
        .default(DEFAULT_FOOTER_COLUMNS),
    })
    .prefault({}),
  // Opening animation shown when someone arrives on the store.
  intro: z
    .object({
      enabled: z.boolean().default(true),
      style: z.enum(INTRO_STYLES).default("curtain"),
      text: z.string().trim().max(60).default(""), // empty = store name
      subtext: z.string().trim().max(80).default(""),
      showLogo: z.boolean().default(true),
      speed: z.enum(["quick", "normal", "slow"]).default("normal"),
      frequency: z.enum(["session", "always"]).default("session"), // once per visit, or on every full page load
    })
    .prefault({}),
  maintenanceMode: z.boolean().default(false),
  maintenanceMessage: z.string().default("We're upgrading the store. Back shortly."),
});

export type StoreSettings = z.infer<typeof storeSettingsSchema>;

export const getStoreSettings = cache(
  (): Promise<StoreSettings> =>
    memo("settings:store", 30_000, async () => {
      const row = await db.setting.findUnique({ where: { key: "store" } }).catch(() => null);
      const parsed = storeSettingsSchema.safeParse(row?.value ?? {});
      return parsed.success ? parsed.data : storeSettingsSchema.parse({});
    }),
);

export async function updateStoreSettings(patch: Partial<StoreSettings>) {
  const current = await getStoreSettings();
  const value = storeSettingsSchema.parse(deepMerge(current, patch));
  await db.setting.upsert({ where: { key: "store" }, create: { key: "store", value }, update: { value } });
  clearMemo("settings:");
  return value;
}

function deepMerge(base: unknown, patch: unknown): unknown {
  if (!patch || typeof patch !== "object" || Array.isArray(patch) || !base || typeof base !== "object" || Array.isArray(base)) return patch === undefined ? base : patch;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(patch as Record<string, unknown>)) out[k] = deepMerge(out[k], v);
  return out;
}
