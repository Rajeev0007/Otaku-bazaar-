# Host The Otaku Bazaar on Vercel

**One setting is required: a database. Vercel adds it for you in one click.**
Everything else (email, Google sign-in, social links, business details, products, pages) is set up from the
store's **admin panel** after it's live. No environment variables to type.

## Go-live order (tick each one)

| # | Step | Where | Time |
|---|---|---|---|
| 1 | Merge the launch PR on GitHub | GitHub → Pull requests → #9 → Merge | 1 min |
| 2 | Import the project in Vercel (Framework = Next.js) | §1 below | 2 min |
| 3 | Connect a Neon database, region Singapore | §2 | 3 min |
| 4 | Add `AUTH_SECRET` (32+ random characters), then redeploy. **Never change it later.** | §3b | 2 min |
| 5 | Copy the OWNER SETUP CODE from the build log and create the owner account | §3 | 2 min |
| 6 | Turn on two-step sign-in for your account, then require it for staff | §3b | 3 min |
| 7 | Integrations: Resend email (verify your domain in Resend), Razorpay **test** keys and webhook | §4, Take payments | 15 min |
| 8 | Store settings: support email/phone, business details (legal name, address, GSTIN), grievance officer, social links | Admin → Store settings | 10 min |
| 9 | Pages & policies: replace every `[placeholder]` in all 12 pages, with your accountant/lawyer | Admin → Pages & policies | 1–2 h |
| 10 | Add your real products and photos (or load the demo catalog to test, then remove it) | Admin → Products | — |
| 11 | Place a test order with Razorpay test mode and one with COD; cancel one and check the refund | Storefront | 10 min |
| 12 | Optional: Shiprocket, Google sign-in (add the redirect URI shown in Integrations), GA4/Meta Pixel | Admin → Integrations / Settings | 15 min |
| 13 | Download a backup and test a Neon restore once | Admin → Backup | 10 min |
| 14 | Switch Razorpay to **live** keys after Razorpay activates your account; do one real ₹1–₹10 payment and refund it | Admin → Integrations | 5 min |
| 15 | Add your domain; move Vercel to **Pro** (the Hobby plan is for non-commercial use) | Vercel → Domains / Billing | 10 min |
| 16 | On Pro, turn on **Skew Protection** so tabs opened before a deploy keep working (sign-in, add to cart) | Vercel → Settings → Advanced | 1 min |

The dashboard's **Launch setup** checklist tracks most of these and links to each screen. The business and legal side (GST, policies, trademarks) is in [LAUNCH-CHECKLIST.md](LAUNCH-CHECKLIST.md).

---

## 1. Import the project (once)

1. Sign in at **vercel.com** with GitHub (account **Rajeev0007**).
2. **Add New → Project →** import **Otaku-bazaar-** → **Deploy**. Leave every setting as it is; `vercel.json` handles them.

> Reusing the old project? Settings → Build and Deployment → set **Framework Preset = Next.js** and turn **off** any Build/Install/Output overrides.

## 2. Connect the database (the only required step)

1. Your Vercel project → **Storage** → **Create Database** → **Neon** → Continue.
2. Region **Singapore**, plan **Free** → **Create** → **Connect** to the project (tick Production and Preview).
3. **Deployments** → ⋯ on the latest → **Redeploy**.

The build creates all store tables and default content, and prints a line like:

```
════════════════════════════════════════════════════
  OWNER SETUP CODE: ABCD-EF23
```

## 3. Create the owner account

1. Open your site. It shows **Store setup → Create the owner account**.
2. Copy the **OWNER SETUP CODE** from Vercel → Deployments → latest deployment → **Build Logs** (use the search box).
3. Enter the code, Satyam's name, email and a password → **Create owner account**.

You're taken to **/admin**. The setup code stops working once the owner exists.
Lost the code? Click **Generate a new code** on the setup page; it appears in Vercel → **Logs**.

## 3b. Lock down the admin (5 minutes, strongly recommended)

1. **AUTH_SECRET:** Vercel → Settings → Environment Variables → add `AUTH_SECRET` with 32+ random characters (for example from a password manager) → Redeploy. Do this before you paste any API keys in the admin, and never change it afterwards.
2. **Two-step sign-in:** in the store, open **My account → Sign-in & security → Turn on two-step sign-in**, scan the QR code with Google Authenticator (or any authenticator app), and save the recovery codes somewhere safe.
3. **Require it for staff:** Admin → Store settings → **Admin security** → tick *Require two-step sign-in for all staff* → Save.
4. Optional: add `CRON_SECRET` (any random text) so only Vercel can run the daily clean-up job (`/api/cron/maintenance`, 3:00 AM IST).

## 4. Finish in the admin panel

The dashboard shows a **Launch setup** checklist. Each item links to the right screen:

| Admin page | What you set |
|---|---|
| **Integrations** | **Payments (Razorpay keys + webhook)**, email (Resend), Google sign-in, image storage status |
| **Orders** | Fulfil, mark shipped with tracking number, delivered, cancel and refund; invoices, packing slips, CSV export |
| **Coupons** | % off, ₹ off, free shipping, buy-1-get-1, with limits, dates and category/anime rules |
| **Store settings** | Store name, logo, announcement bar, owner, support email/phone/WhatsApp, **social links**, business details, grievance officer, shipping and tax display, maintenance mode, demo catalog on/off |
| **Pages & policies** | Terms, Privacy, Shipping, Returns, Cancellation, Payment, Grievance, Cookies, Disclaimer, IP, About, Contact |
| **Homepage** | Banners and the order of homepage sections |
| **Categories & anime** | Menu categories and anime collections |
| **Products / Inventory** | Your catalog, photos, variants and stock |
| **Customers, Reviews & Q&A, Newsletter** | Day-to-day operations, CSV exports |
| **Staff & roles** | Give team members access with limited permissions |

## Take payments

1. Cash on delivery works immediately (Store settings → Cash on delivery sets the limit and fee).
2. For UPI, cards, net banking and wallets: **Admin → Integrations → Payments**. Paste your Razorpay **test** Key ID and secret, add the webhook URL shown there in Razorpay with a secret, and save. Place a test order.
3. When Razorpay activates your account, replace them with **live** keys. The checkout shows "TEST MODE" until you do.

## Add a product (works on your phone)

Admin → Products → **Add product**:
1. **Photos:** tap *Add photos* (camera or gallery). Large photos are shrunk automatically.
2. **Basics:** name, category, anime, description.
3. **Price & stock:** price, optional MRP (shows % off), stock. For T-shirts or phone cases choose **Sizes / colours**, tap the sizes and colours, then set the stock for each option (or "Set all").
4. Press **Publish product**. SKU codes are created for you. *More details* (material, tags, SEO…) is optional.

Use **Duplicate** on an existing product to add similar items quickly.

## Ship orders and handle returns

- **Shiprocket (optional):** Admin → Integrations → Shipping. Paste your Shiprocket API user and pickup location name, and add the webhook URL and token shown there in Shiprocket. Each order then gets a **Book courier & ship** button that books the courier, prints the label and keeps tracking updated automatically. Without Shiprocket, type the courier and tracking number on the order page.
- **Returns:** customers request returns, exchanges or replacements from their order page after delivery (within each product's return window). Handle them in Admin → **Returns**: approve → item received (restock) → refund or send the exchange. Prepaid orders are refunded through Razorpay; for cash-on-delivery orders you send the money by UPI/bank and record it.

## Change the look (anime themes)

Admin → Store settings → **Appearance & anime themes**. Pick a default: Classic dark, Classic light, Liquid Glass (frosted glass over slowly moving colour), Black Metal (brushed steel and chrome), Shinobi Sunset (ninja orange, falling leaves), Cursed Energy (violet flames), Sakura Night (cherry blossoms), Neo Tokyo (neon rain) or Manga Ink (comic panels). Click **Preview** to see one before saving. In the same screen, **Opening animation** sets the intro shown when someone arrives (Curtain, Panel split, Ink slash or Fade; once per visit or every page load). Header and footer links are in **Admin → Menus**, and homepage sections can be added or removed in **Admin → Homepage**. You can also let shoppers choose their own theme from the palette button in the header, and switch the animated backgrounds on or off. All artwork is drawn in code (no character images), so it's safe to use commercially.

### Your own live wallpaper

Admin → Store settings → Appearance → **Live wallpaper**: upload a looping MP4/WebM video, a GIF or an image (up to 4 MB), or paste an https link to a bigger file. Set how dark it is, blur, which themes use it, and what phones show (video, a still image, or nothing). Add a still image so visitors on data saver or with animations off still see it. Only use art you made or are licensed to use commercially; official anime clips and most fan wallpapers aren't.

## Customer care, rewards and analytics

- **Help page:** customers write to you from `/support` (also the round help button on every page). Messages arrive in Admin → **Support tickets**; your reply is emailed to them. Add common questions in Admin → **FAQs**.
- **Gift cards:** Admin → **Gift cards** → issue a card. The code is shown once; if you enter the recipient's email it is sent to them.
- **Reward points:** on by default (2 points per ₹100, 1 point = ₹1, use up to 20% of an order). Change or switch off in Store settings → Reward points.
- **Analytics:** Admin → **Analytics** works without any setup. To also use Google Analytics or Meta Pixel, paste the GA4 measurement ID (`G-…`) and/or Pixel ID in Store settings → Analytics & ads. They only load for visitors who accept the cookie banner, which appears once an ID is set.

## Grow and protect the store

- **Abandoned-cart reminders:** Store settings → *Abandoned-cart reminders* → on. One email per cart, sent a few hours after the shopper leaves (you choose how many), only to people who agreed to emails, with an optional coupon and a one-click stop link. Results appear in Analytics.
- **Blog:** Admin → **Blog** → New post. Write in Markdown, add a cover and images, publish now or schedule. Posts appear at `/blog`, in the sitemap and in the RSS feed (`/blog/rss.xml`). Tag a post with an anime slug (e.g. `naruto`) to show matching products under it.
- **Site errors:** Admin → **Site errors** lists errors customers hit (server and browser), grouped, with personal data removed. Super Admins get an email when a new one appears.
- **Backup:** Admin → **Backup** → *Download backup* once a month, and test a Neon restore once (steps on that page).
- **International orders:** Store settings → *International orders*. Pick countries, a flat shipping rate and delivery times. Customers abroad pay online in rupees (no COD). First turn on **International payments** in your Razorpay dashboard. Stripe isn't used: Stripe only accepts Indian businesses by invitation.
- **Load test:** see [LOAD-TEST.md](LOAD-TEST.md).

## Optional

- **Own domain:** Vercel → Settings → **Domains** → Add, then follow the DNS instructions. Links update automatically.
- **Faster images for big catalogs:** Vercel → Storage → Create → **Blob** → connect → redeploy. Until then, photos are stored in the database, which works fine for a small store.
- **Commercial use:** move to Vercel **Pro** once you start selling. The Hobby plan is for non-commercial use.

## Troubleshooting

| What you see | Fix |
|---|---|
| Setup page says "No database is connected" | Do step 2. |
| Setup page says "Redeploy to finish setup" | Deployments → ⋯ → Redeploy. |
| "That setup code is wrong or expired" | Use the code from the **latest** build log, or click "Generate a new code" and check Vercel → Logs. |
| "No entrypoint found" in the build | Framework Preset isn't Next.js (see the note in step 1). |
| Build log shows ✗ on migrations | Check the Neon database is connected to that environment, then redeploy. |
| Emails don't arrive | Admin → Integrations → Email → "Send me a test email". Your domain must be verified in Resend. |
| `/admin` says no access | Sign in with the owner email. |

Health check: `https://your-site/api/health` shows `"status":"ok"` when everything is connected.
