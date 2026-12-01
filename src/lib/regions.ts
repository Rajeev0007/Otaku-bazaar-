// Address regions. Plain data with no dependencies, so browser code can import it cheaply.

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
