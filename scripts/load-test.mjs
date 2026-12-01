#!/usr/bin/env node
// Simple load test (no extra tools needed): node scripts/load-test.mjs https://your-store.vercel.app --users 25 --seconds 60
// Simulates shoppers browsing: home → shop → a product → search suggestions → cart API. Read-only: places no orders.
// Only run it against your own store. Run on a preview deployment or during quiet hours.
const args = process.argv.slice(2);
const base = (args.find((a) => /^https?:\/\//.test(a)) ?? "http://localhost:3000").replace(/\/$/, "");
const opt = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i > -1 ? Number(args[i + 1]) : d;
};
const USERS = opt("users", 20);
const SECONDS = opt("seconds", 30);

const stats = new Map(); // route -> { times: number[], errors: number, statuses: Map }
function rec(name, ms, status, ok) {
  const s = stats.get(name) ?? { times: [], errors: 0, statuses: new Map() };
  s.times.push(ms);
  if (!ok) s.errors++;
  s.statuses.set(status, (s.statuses.get(status) ?? 0) + 1);
  stats.set(name, s);
}

async function hit(name, path) {
  const t = performance.now();
  try {
    const res = await fetch(base + path, { headers: { "user-agent": "otaku-load-test" }, redirect: "manual" });
    const body = await res.text();
    rec(name, performance.now() - t, res.status, res.status < 400);
    return body;
  } catch {
    rec(name, performance.now() - t, "ERR", false);
    return "";
  }
}

let products = [];
async function discover() {
  const html = await hit("discover", "/shop");
  products = [...new Set([...html.matchAll(/href="(\/p\/[a-z0-9-]+)"/g)].map((m) => m[1]))].slice(0, 40);
  if (!products.length) console.warn("No product links found on /shop; product pages will be skipped.");
}

const words = ["naruto", "hoodie", "one piece", "figure", "poster", "jujutsu", "keychain", "demon slayer", "tshirt", "naurto"];
async function shopper(until) {
  while (Date.now() < until) {
    await hit("home /", "/");
    await hit("shop /shop", "/shop?sort=trending");
    if (products.length) await hit("product /p/*", products[Math.floor(Math.random() * products.length)]);
    await hit("search /api/search/suggest", `/api/search/suggest?q=${encodeURIComponent(words[Math.floor(Math.random() * words.length)])}`);
    await hit("cart /api/cart", "/api/cart");
  }
}

const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))] ?? 0;

console.log(`Load test: ${base} with ${USERS} simultaneous shoppers for ${SECONDS}s…`);
await discover();
const started = Date.now();
await Promise.all(Array.from({ length: USERS }, () => shopper(started + SECONDS * 1000)));
const secs = (Date.now() - started) / 1000;

let total = 0;
let errors = 0;
const rows = [];
for (const [name, s] of stats) {
  if (name === "discover") continue;
  s.times.sort((a, b) => a - b);
  total += s.times.length;
  errors += s.errors;
  rows.push({ route: name, requests: s.times.length, "p50 ms": Math.round(pct(s.times, 50)), "p95 ms": Math.round(pct(s.times, 95)), "p99 ms": Math.round(pct(s.times, 99)), errors: s.errors, statuses: [...s.statuses].map(([k, v]) => `${k}×${v}`).join(" ") });
}
console.table(rows);
console.log(`Total ${total} requests in ${secs.toFixed(1)}s = ${(total / secs).toFixed(1)} req/s, errors ${errors} (${((errors / Math.max(1, total)) * 100).toFixed(2)}%)`);
console.log("429 = rate limit working (expected for search when one IP sends a lot). Watch p95 and 5xx.");
process.exitCode = errors / Math.max(1, total) > 0.05 ? 1 : 0;
