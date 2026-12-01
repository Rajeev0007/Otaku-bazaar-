// Shared (client + server) checkout schemas. The server always re-validates.
import { z } from "zod";
import { emailSchema, phoneSchema } from "@/lib/validation";

export const INDIAN_STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir",
  "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya",
  "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura",
  "Uttar Pradesh", "Uttarakhand", "West Bengal",
] as const;

/** Countries the owner can open for international orders (ISO code → name). */
export const COUNTRIES: Record<string, string> = {
  IN: "India", US: "United States", GB: "United Kingdom", CA: "Canada", AU: "Australia", NZ: "New Zealand", AE: "United Arab Emirates", SA: "Saudi Arabia",
  QA: "Qatar", KW: "Kuwait", OM: "Oman", BH: "Bahrain", SG: "Singapore", MY: "Malaysia", ID: "Indonesia", PH: "Philippines", TH: "Thailand", JP: "Japan",
  KR: "South Korea", HK: "Hong Kong", DE: "Germany", FR: "France", NL: "Netherlands", IE: "Ireland", IT: "Italy", ES: "Spain", SE: "Sweden", BD: "Bangladesh",
  NP: "Nepal", LK: "Sri Lanka", MV: "Maldives", BT: "Bhutan", MU: "Mauritius", ZA: "South Africa",
};
export const COUNTRY_CODES = Object.keys(COUNTRIES) as [string, ...string[]];

export const addressSchema = z
  .object({
    fullName: z.string().trim().min(2, "Enter the recipient's name").max(80),
    phone: phoneSchema,
    line1: z.string().trim().min(3, "Enter house / flat and street").max(160),
    line2: z.string().trim().max(160).optional().default(""),
    landmark: z.string().trim().max(120).optional().default(""),
    city: z.string().trim().min(2, "Enter the city").max(80),
    // Indian states from the list; elsewhere a free-text state/province/region.
    state: z.string().trim().max(80),
    postalCode: z.string().trim().toUpperCase().max(12),
    country: z.enum(COUNTRY_CODES).default("IN"),
    instructions: z.string().trim().max(300).optional().default(""),
  })
  .superRefine((a, ctx) => {
    if (a.country === "IN") {
      if (!(INDIAN_STATES as readonly string[]).includes(a.state)) ctx.addIssue({ code: "custom", path: ["state"], message: "Choose a state" });
      if (!/^[1-9][0-9]{5}$/.test(a.postalCode)) ctx.addIssue({ code: "custom", path: ["postalCode"], message: "Enter a valid 6-digit PIN code" });
    } else {
      if (!/^[A-Z0-9][A-Z0-9 -]{1,10}$/.test(a.postalCode)) ctx.addIssue({ code: "custom", path: ["postalCode"], message: "Enter a valid postcode / ZIP" });
      if (!a.phone.trim().startsWith("+")) ctx.addIssue({ code: "custom", path: ["phone"], message: "Include the country code, e.g. +1 555 123 4567" });
    }
  });
export type AddressInput = z.infer<typeof addressSchema>;

export const PAYMENT_METHODS = ["razorpay", "cod"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const checkoutSchema = z.object({
  email: emailSchema,
  phone: phoneSchema,
  shipping: addressSchema,
  billingSameAsShipping: z.boolean().default(true),
  billing: addressSchema.optional(),
  shippingMethod: z.string().max(40).default("standard"),
  paymentMethod: z.enum(PAYMENT_METHODS),
  giftCardCode: z.string().trim().max(40).optional().default(""),
  usePoints: z.boolean().default(false),
  couponCode: z.string().trim().toUpperCase().max(40).optional().default(""),
  notes: z.string().trim().max(500).optional().default(""),
  saveAddress: z.boolean().default(false),
  marketingOptIn: z.boolean().default(false),
  idempotencyKey: z.string().min(16).max(64),
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

export const quoteSchema = z.object({
  email: z.string().max(254).optional().default(""),
  postalCode: z.string().max(12).optional().default(""),
  country: z.enum(COUNTRY_CODES).optional().default("IN"),
  shippingMethod: z.string().max(40).optional().default("standard"),
  paymentMethod: z.enum(PAYMENT_METHODS).optional().default("razorpay"),
  giftCardCode: z.string().trim().max(40).optional().default(""),
  usePoints: z.boolean().optional().default(false),
  couponCode: z.string().trim().toUpperCase().max(40).optional().default(""),
  // "Email me about drops and offers" ticked: also allows one cart reminder if they don't finish.
  marketingOptIn: z.boolean().optional().default(false),
});
export type QuoteInput = z.infer<typeof quoteSchema>;

export const ORDER_STATUS_LABEL: Record<string, string> = {
  PENDING_PAYMENT: "Awaiting payment",
  PLACED: "Order placed",
  PAYMENT_CONFIRMED: "Payment confirmed",
  PROCESSING: "Processing",
  PACKED: "Packed",
  SHIPPED: "Shipped",
  IN_TRANSIT: "In transit",
  OUT_FOR_DELIVERY: "Out for delivery",
  DELIVERED: "Delivered",
  DELAYED: "Delayed",
  DELIVERY_FAILED: "Delivery failed",
  CANCELLED: "Cancelled",
  RETURNED: "Returned",
  REFUNDED: "Refunded",
};

/** Happy-path order of statuses, used for the tracking timeline. */
export const TIMELINE = ["PLACED", "PAYMENT_CONFIRMED", "PROCESSING", "PACKED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
