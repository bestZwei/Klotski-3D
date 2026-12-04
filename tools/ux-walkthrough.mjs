// UX 走查截图：截取移动端/桌面端关键界面状态，便于视觉回归与体验走查。
// 用法：npm run build && npm run walkthrough （截图输出到项目根 walk-*.png）
import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

const url = "http://127.0.0.1:4173/";
const server = spawn("npx", ["vite", "preview", "--port", "4173", "--strictPort"], {
  shell: true,
  stdio: "ignore"
});
await new Promise((r) => setTimeout(r, 4000));

const browser = await chromium.launch({ channel: "chrome", headless: true });

// ---------- 移动端 375x667 ----------
const m = await browser.newPage({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
m.on("pageerror", (err) => console.log("PAGEERROR:", err.message));
await m.goto(url, { waitUntil: "load" });
await m.waitForTimeout(2000);
await m.screenshot({ path: "walk-m1-default.png" }); // HUD + 状态条 + 棋盘
await m.click("#btn-settings");
await m.waitForTimeout(400);
await m.screenshot({ path: "walk-m2-settings.png" }); // 设置底部弹层
await m.click("#level-face");
await m.waitForTimeout(300);
await m.screenshot({ path: "walk-m3-levelmenu.png" }); // 关卡下拉展开
await m.keyboard.press("Escape");
await m.click("#btn-close-settings");
await m.waitForTimeout(300);
await m.click("#btn-mode-gravity");
await m.waitForTimeout(500);
await m.screenshot({ path: "walk-m4-gravity.png" }); // 重力模式 HUD
await m.close();

// ---------- 桌面 1280x800 ----------
const d = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await d.goto(url, { waitUntil: "load" });
await d.waitForTimeout(2000);
await d.click("#btn-settings");
await d.waitForTimeout(400);
await d.screenshot({ path: "walk-d1-settings.png" }); // 桌面右侧抽屉（棋盘避让）
await d.click("#btn-theme");
await d.waitForTimeout(300);
await d.screenshot({ path: "walk-d1b-dark-settings.png" }); // 深色主题 + 抽屉
await d.click("#btn-close-settings");
await d.waitForTimeout(400);
await d.screenshot({ path: "walk-d1c-dark-game.png" }); // 深色主题棋盘
await d.click("#btn-settings");
await d.waitForTimeout(300);
await d.click("#btn-theme"); // 切回浅色，保证后续截图状态一致
await d.waitForTimeout(200);
await d.click("#btn-close-settings");
await d.waitForTimeout(300);
await d.click("#btn-hint");
await d.waitForTimeout(600);
await d.screenshot({ path: "walk-d2-hint.png" }); // 提示状态条
await d.close();

// ---------- 通关结算（?debug-win 走查钩子） ----------
const w = await browser.newPage({ viewport: { width: 1280, height: 800 } });
await w.goto(url + "?debug-win", { waitUntil: "load" });
await w.waitForTimeout(2200);
await w.screenshot({ path: "walk-d3-win.png" });
await w.close();

const wm = await browser.newPage({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
await wm.goto(url + "?debug-win", { waitUntil: "load" });
await wm.waitForTimeout(2200);
await wm.screenshot({ path: "walk-m5-win.png" });
await wm.close();

console.log("walkthrough shots saved");
await browser.close();
if (process.platform === "win32")
  spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
else server.kill();
