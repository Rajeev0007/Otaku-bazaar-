import { chromium } from "@playwright/test";
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto("http://localhost:3000/login?next=%2Fadmin%2Fsettings");
// Make a 3s animated clip (original art: drifting glowing orbs) with MediaRecorder.
const b64 = await p.evaluate(async () => {
  const c = document.createElement("canvas"); c.width = 960; c.height = 540; const g = c.getContext("2d");
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm" }); const parts = [];
  rec.ondataavailable = (e) => parts.push(e.data); rec.start();
  const t0 = performance.now();
  await new Promise((res) => { const f = () => { const t = (performance.now() - t0) / 1000;
    const gr = g.createLinearGradient(0, 0, 960, 540); gr.addColorStop(0, "#1b0f3a"); gr.addColorStop(1, "#3a0f2a"); g.fillStyle = gr; g.fillRect(0, 0, 960, 540);
    for (let i = 0; i < 14; i++) { const x = (i * 97 + t * 60 * (1 + (i % 3))) % 1000 - 20, y = 270 + Math.sin(t * 1.5 + i) * 180; const r = g.createRadialGradient(x, y, 0, x, y, 70); r.addColorStop(0, i % 2 ? "#ff7eb6" : "#8b5cf6"); r.addColorStop(1, "transparent"); g.fillStyle = r; g.beginPath(); g.arc(x, y, 70, 0, 7); g.fill(); }
    if (t < 3) requestAnimationFrame(f); else res(); }; f(); });
  rec.stop(); await new Promise((r) => (rec.onstop = r));
  const buf = new Uint8Array(await new Blob(parts).arrayBuffer()); let s = ""; for (const x of buf) s += String.fromCharCode(x); return btoa(s);
});
const video = Buffer.from(b64, "base64"); console.log("webm bytes", video.length);
await p.getByLabel("Email", { exact: true }).fill("admin@otakubazaar.test");
await p.getByLabel("Password", { exact: true }).fill("OtakuDemo123");
await p.getByRole("button", { name: "Sign in" }).click();
await p.getByText("Live wallpaper (your own background)").waitFor();
await p.locator('input[type="file"][accept^="video/mp4"]').setInputFiles({ name: "bg.webm", mimeType: "video/webm", buffer: video });
await p.getByText(/Background uploaded/).waitFor();
await p.getByLabel("Show this background on the store").check();
await p.getByRole("button", { name: "Save settings" }).click();
await p.getByText("Settings saved").waitFor();
await p.locator("text=Live wallpaper").scrollIntoViewIfNeeded();
await p.screenshot({ path: "/projects/sandbox/shots/bg-admin.png" });
for (const theme of ["classic", "sakura"]) {
  await p.goto(`http://localhost:3000/?theme=${theme}`, { waitUntil: "networkidle" });
  await p.waitForTimeout(1500);
  const st = await p.evaluate(() => { const v = document.querySelector("[data-live-background] video"); return v ? { playing: !v.paused && v.readyState >= 2, t: v.currentTime } : null; });
  console.log(theme, "video:", JSON.stringify(st));
  await p.screenshot({ path: `/projects/sandbox/shots/bg-${theme}.png` });
}
await p.goto("http://localhost:3000/shop", { waitUntil: "networkidle" }); await p.waitForTimeout(800);
await p.screenshot({ path: "/projects/sandbox/shots/bg-shop.png" });
await b.close();
