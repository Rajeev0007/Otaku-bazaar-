import { expect, test } from "@playwright/test";
import { createHmac } from "node:crypto";

const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "OtakuDemo123";

// RFC 6238 code from a base32 secret, so the test can act as the authenticator app.
function totp(b32: string, offset = 0) {
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of b32.replace(/\s/g, "")) bits += A.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = createHmac("sha1", key).update(msg).digest();
  const o = h[h.length - 1]! & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

test("pages send a nonce-based CSP and private pages are noindex", async ({ request }) => {
  const home = await request.get("/");
  const csp = home.headers()["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
  expect(csp).not.toContain("'unsafe-inline' https://checkout");
  expect(home.headers()["x-frame-options"]).toBe("DENY");
  const second = await request.get("/");
  expect(second.headers()["content-security-policy"]).not.toBe(csp); // fresh nonce per request
  expect((await request.get("/login")).headers()["x-robots-tag"] ?? (await request.get("/admin", { maxRedirects: 0 })).headers()["x-robots-tag"]).toBeTruthy();
});

test("login refuses an off-site redirect", async ({ page }) => {
  await page.goto("/login?next=%2F%09%2Fevil.example");
  await page.getByLabel("Email", { exact: true }).fill("customer@otakubazaar.test");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/localhost:\d+\/account/);
});

test("staff member turns on two-step sign-in and must enter a code next time", async ({ page }) => {
  const email = "marketing@otakubazaar.test";
  await page.goto("/login?next=%2Faccount%2Fsecurity");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("button", { name: "Turn on two-step sign-in" }).click();
  const key = (await page.locator("span.select-all").innerText()).replace(/\s/g, "");
  await page.getByLabel("6-digit code").fill(totp(key));
  await page.getByLabel("Your password").fill(PASSWORD);
  await page.getByRole("button", { name: "Confirm and turn on" }).click();
  await expect(page.getByText("Save these recovery codes now")).toBeVisible();
  await page.getByRole("button", { name: "I've saved them" }).click();

  await page.context().clearCookies();
  await page.goto("/login?next=%2Fadmin");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/login\/two-step/);
  await page.goto("/admin"); // no session yet
  await expect(page).toHaveURL(/\/login/);
  await page.goto("/login/two-step");
  await page.getByLabel(/6-digit code/).fill(totp(key, 1));
  await page.getByRole("button", { name: "Verify and sign in" }).click();
  await expect(page).toHaveURL(/\/admin/);
});

test("owner uploads a live wallpaper and the store shows it behind the pages", async ({ page }) => {
  // 1×1 PNG stands in for a video here (videos use the same upload and player).
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  await page.goto("/login?next=%2Fadmin%2Fsettings");
  await page.getByLabel("Email", { exact: true }).fill("admin@otakubazaar.test");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Live wallpaper (your own background)")).toBeVisible();
  await page.locator('input[type="file"][accept^="video/mp4"]').setInputFiles({ name: "bg.png", mimeType: "image/png", buffer: png });
  await expect(page.getByText(/Background uploaded/)).toBeVisible();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();

  await page.goto("/");
  const bg = page.locator("[data-live-background] img");
  await expect(bg).toHaveAttribute("src", /\/media\//);
  const res = await page.request.get((await bg.getAttribute("src"))!);
  expect(res.headers()["content-type"]).toBe("image/png");

  // Turn it off again so other tests see the normal store.
  await page.goto("/admin/settings");
  await page.getByLabel("Show this background on the store").uncheck();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved")).toBeVisible();
});
