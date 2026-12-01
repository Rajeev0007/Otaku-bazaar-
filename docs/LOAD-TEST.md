# Load testing

`npm run load-test -- https://your-store.vercel.app --users 25 --seconds 60`

The script (`scripts/load-test.mjs`) simulates shoppers browsing the store: home → shop → a product → search suggestions → cart. It is read-only and places no orders. Only run it against your own store, ideally a preview deployment or during quiet hours.

## Baseline (1 December 2026)

Production build on one machine (8 CPUs, one Node process, local Postgres), 84 demo products, 20 simultaneous shoppers for 40 seconds:

| Page | p50 | p95 | Errors |
|---|---|---|---|
| Home | 1.2 s | 1.6 s | 0 |
| Shop | 550 ms | 670 ms | 0 |
| Product | 780 ms | 1.1 s | 0 |
| Search suggestions | 32 ms | 194 ms | 0 (some 429s, see below) |
| Cart API | 14 ms | 63 ms | 0 |

That's about 38 requests/second with no server errors. With a single request at a time, the home page renders in 70–95 ms. The extra time under load is 20 shoppers queueing for one process. On Vercel, requests spread over many function instances, so expect numbers close to the single-request figure until the database becomes the limit.

**429 on search is expected here:** search suggestions are rate-limited per visitor IP, and the test sends everything from one IP. Real shoppers each have their own IP.

## What to watch on the live store
- **p95 under 2 s** for pages and **no 5xx errors**. Check Admin → Site errors after a test.
- **Neon:** if pages slow down while the CPU in Vercel stays low, the database is the limit. In Neon, raise the compute size or enable autoscaling, and use the pooled connection string (`-pooler` host) for `DATABASE_URL`.
- **Before a big drop:** run the test against a preview deployment with the drop's products loaded, at about 2× the shoppers you expect at once.
- Menus, homepage sections and store settings are cached for up to a minute per server instance. Admin saves clear the cache on the instance that saved, so other visitors may see a change up to a minute later.

## Browser performance (1 December 2026)

Mid-range phone (Chrome, 4× CPU slowdown), before and after the performance pass:

| Page | Main-thread blocking before → after | Background CPU while idle |
|---|---|---|
| Home (classic) | 137 ms → 141 ms | 25% → 14% |
| Home (Sakura, animated) | 230 ms → 106 ms | 57% → 33% |
| Shop | 324 ms → 110 ms | 8% → 1% |
| Product | 432 ms → 69 ms | 11% → 1% |
| Admin products | 364 ms → 55 ms | 0% |
| Admin orders | 400 ms → 50 ms | 0% |

What changed:
- Links no longer prefetch pages: up to 37 background requests per page before, 0 now.
- The closed cart drawer stopped running its loading animation forever.
- Phones skip the live blur behind the header and tab bar, which was redrawn every frame over animated backgrounds.
- Anime backgrounds run at 30 fps on phones (45 on desktop) at 1× resolution, and ignore address-bar resizes while scrolling.
- Hero speed lines don't animate on phones.
- Product rails re-render only when an arrow appears or disappears, not on every scroll event.
- Database round trips per page dropped. Prisma `relationJoins` loads nested data in one query, and the store no longer re-checks setup on every view. Product page: 25 → 9 queries; admin products: 14 → 4; cart: 7 → 1.
