import { expect, test } from "@playwright/test";

const PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "OtakuDemo123";
async function login(page: import("@playwright/test").Page, email: string, next: string) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("store manager publishes a blog post that shows on /blog, the post page and RSS", async ({ page, request }) => {
  const title = `Naruto drop ${Date.now()}`;
  await login(page, "manager@otakubazaar.test", "/admin/blog/new");
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByLabel("Short summary").fill("New hoodies just landed.");
  await page.getByLabel("Post (Markdown)").fill("## What's new\n\nHeavyweight **hoodies** in three colours.\n\n- Limited run\n- Ships in 48 hours");
  await page.getByLabel("Status").selectOption("published");
  await page.getByLabel(/Tags/).fill("naruto, drops");
  await page.getByRole("button", { name: "Save post" }).click();
  await expect(page.getByText("Post published.")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/blog\/c/);

  await page.goto("/blog");
  await page.getByRole("link", { name: title }).first().click();
  await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "What's new" })).toBeVisible();
  const rss = await request.get("/blog/rss.xml");
  expect(rss.headers()["content-type"]).toContain("rss");
  expect(await rss.text()).toContain(title);
});

test("site errors page lists errors and can mark them fixed", async ({ page, request }) => {
  const res = await request.post("/api/errors", { data: { message: `Error: e2e client error ${Date.now()}`, path: "/shop" }, headers: { origin: "http://localhost:3100" } });
  expect(res.status()).toBe(204);
  await login(page, "admin@otakubazaar.test", "/admin/errors");
  await expect(page.getByRole("heading", { name: "Site errors" })).toBeVisible();
  const marker = `e2e client error ${Date.now()}`;
  await request.post("/api/errors", { data: { message: `Error: ${marker}`, path: "/cart" }, headers: { origin: "http://localhost:3100" } });
  await page.reload();
  const row = page.locator("tr", { hasText: marker });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Mark fixed" }).click();
  await expect(row).toHaveCount(0);
  await page.goto("/admin/errors?show=resolved");
  await expect(page.locator("tr", { hasText: marker })).toBeVisible();
});
