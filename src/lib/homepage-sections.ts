// Homepage section types the owner can add in Admin → Homepage.

export const SECTION_TYPES = ["HERO", "CATEGORIES", "FRANCHISES", "PRODUCT_RAIL", "COLLECTIONS", "PROMO_BANNER", "REVIEWS", "RECENTLY_VIEWED", "VALUE_PROPS", "NEWSLETTER"] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

export const SECTION_LABELS: Record<SectionType, string> = {
  HERO: "Hero banners",
  CATEGORIES: "Shop by category",
  FRANCHISES: "Shop by anime",
  PRODUCT_RAIL: "Product rail",
  COLLECTIONS: "Featured collections",
  PROMO_BANNER: "Promo banner",
  REVIEWS: "Customer reviews",
  RECENTLY_VIEWED: "Recently viewed",
  VALUE_PROPS: "Shipping / returns highlights",
  NEWSLETTER: "Newsletter signup",
};

export const RAIL_SOURCES = ["trending", "bestsellers", "new", "limited", "top_rated", "deals", "featured"] as const;

export const RAIL_SOURCE_LABELS: Record<(typeof RAIL_SOURCES)[number], string> = {
  trending: "Trending now",
  bestsellers: "Best sellers",
  new: "Newest first",
  limited: "Limited editions",
  top_rated: "Top rated",
  deals: "Biggest discounts",
  featured: "Featured products",
};
