import { db } from "@/server/db";
import { getStoreSettings } from "@/server/settings";

export type DeliveryOption = { code: string; name: string; cost: number; currency: string; minDate: string; maxDate: string; free: boolean };
export type DeliveryEstimate = { ok: true; options: DeliveryOption[]; cod: boolean } | { ok: false; error: string };

const POSTAL_FORMATS: Record<string, RegExp> = { IN: /^[1-9][0-9]{5}$/ };

/** Adds business days (Mon–Sat) to a date. Sundays are skipped, matching most Indian carriers. */
export function addBusinessDays(from: Date, days: number): Date {
  // Count days on the India calendar (servers run in UTC): shift to IST, step whole days, shift back.
  const IST = 5.5 * 3_600_000;
  const d = new Date(from.getTime() + IST);
  let added = 0;
  while (added < days) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (d.getUTCDay() !== 0) added++;
  }
  return new Date(d.getTime() - IST);
}

/**
 * Delivery options for a destination, from the configured shipping zones and rates.
 * Zone resolution: blocked postal prefixes first, then the most specific matching zone in an active market.
 */
export async function estimateDelivery(input: { country: string; postalCode: string; subtotal: number; now?: Date }): Promise<DeliveryEstimate> {
  const country = input.country.toUpperCase();
  const postal = input.postalCode.replace(/\s+/g, "");
  if (country !== "IN") {
    const intl = (await getStoreSettings()).international;
    if (!intl.enabled || !intl.countries.includes(country)) return { ok: false, error: "Sorry, we don't ship to this country yet." };
    if (!/^[A-Z0-9-]{2,11}$/i.test(postal)) return { ok: false, error: "Enter a valid postcode / ZIP." };
    const now = input.now ?? new Date();
    const free = intl.freeOver > 0 && input.subtotal >= intl.freeOver;
    return {
      ok: true,
      cod: false,
      options: [{ code: "international", name: "International shipping", cost: free ? 0 : intl.rate, currency: "INR", minDate: addBusinessDays(now, intl.minDays).toISOString(), maxDate: addBusinessDays(now, intl.maxDays).toISOString(), free }],
    };
  }
  const fmt = POSTAL_FORMATS[country];
  if (fmt && !fmt.test(postal)) return { ok: false, error: "Enter a valid 6-digit PIN code." };

  const zones = await db.shippingZone.findMany({
    where: { countries: { has: country }, market: { isActive: true } },
    include: { rates: { where: { isActive: true }, orderBy: { baseRate: "asc" } }, market: { select: { currency: true } } },
  });
  const matches = zones.filter((z) => !z.postalPrefixes.length || z.postalPrefixes.some((p) => postal.startsWith(p)));
  if (matches.some((z) => z.isBlocked)) return { ok: false, error: "Sorry, we don't deliver to this PIN code yet." };
  const zone = matches.sort((a, b) => b.postalPrefixes.length - a.postalPrefixes.length)[0];
  if (!zone || !zone.rates.length) return { ok: false, error: "Delivery isn't available to this location yet." };

  const now = input.now ?? new Date();
  const settings = await getStoreSettings();
  const options = zone.rates.map((raw) => {
    // Standard delivery price and free-shipping threshold are edited in Admin → Store settings.
    const r = raw.code === "standard" ? { ...raw, baseRate: settings.standardShipping, freeOver: settings.freeShippingThreshold > 0 ? settings.freeShippingThreshold : null } : raw;
    const free = r.freeOver !== null && input.subtotal >= r.freeOver;
    return {
      code: r.code,
      name: r.name,
      cost: free ? 0 : r.baseRate,
      currency: zone.market.currency,
      minDate: addBusinessDays(now, r.minDays).toISOString(),
      maxDate: addBusinessDays(now, r.maxDays).toISOString(),
      free,
    };
  });
  return { ok: true, options, cod: country === "IN" };
}
