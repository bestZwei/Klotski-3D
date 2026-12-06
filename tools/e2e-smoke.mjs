import { spawn } from "node:child_process";
import { chromium } from "playwright-core";

const url = process.argv[2] ?? "http://127.0.0.1:4173/";
// 浏览器定位：默认通过 playwright 的 channel 机制自动找到已安装的 Chrome（跨平台），
// 也可用 E2E_CHROME_PATH 环境变量显式指定可执行文件
const launchOptions = process.env.E2E_CHROME_PATH
  ? { executablePath: process.env.E2E_CHROME_PATH, headless: true }
  : { channel: "chrome", headless: true };

let server = null;
async function waitForServer(target, timeoutMs = 15000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(target);
      if (res.ok) return;
    } catch {
      // not ready yet
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`preview server not ready: ${target}`);
}

if (!process.env.E2E_URL) {
  server = spawn("npx", ["vite", "preview", "--port", "4173", "--strictPort"], {
    shell: true,
    stdio: "ignore"
  });
  await waitForServer(url);
}

const browser = await chromium.launch(launchOptions);
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
const errors = [];
page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
page.on("console", (msg) => {
  if (msg.type() === "error" && !msg.text().includes("favicon")) errors.push(`console: ${msg.text()}`);
});

try {
  await page.goto(url, { waitUntil: "load" });
  await page.waitForTimeout(1200);

  // 循环选块按钮：内部块被遮挡时，这是触屏也能用的选中入口
  const beforeSelect = (await page.textContent("#qb-block-name")) || "";
  await page.click("#qb-next-block");
  await page.waitForTimeout(160);
  const afterSelect = (await page.textContent("#qb-block-name")) || "";
  if (!afterSelect || beforeSelect === afterSelect)
    errors.push("block cycle button did not change selection");

  await page.click("#btn-settings");
  await page.waitForTimeout(300);

  // 自绘下拉组件回归检查（面板打开后）：点击 face 能展开菜单，点击选项能关闭菜单
  await page.click("#level-face");
  await page.waitForSelector(".select-shell.open", { timeout: 5000 });
  const menuOptionCount = await page.locator(".select-menu .select-option").count();
  if (menuOptionCount < 1) errors.push(`level menu empty (${menuOptionCount} options)`);
  await page.click(".select-menu .select-option");
  await page.waitForTimeout(200);
  const shellOpen = await page.locator(".select-shell.open").count();
  if (shellOpen !== 0) errors.push("select menu did not close after option click");

  await page.fill("#seed-input", "73Y89Y");
  await page.click("#btn-random");

  await page.waitForFunction(
    () => document.getElementById("status-text")?.textContent?.includes("已生成"),
    null,
    { timeout: 30000 }
  );
  const face = (await page.textContent("#level-face"))?.trim();
  const par = (await page.textContent("#stat-par"))?.trim();
  const statusAfterGen = (await page.textContent("#status-text"))?.trim();

  await page.click("#btn-close-settings");
  await page.waitForTimeout(300);
  await page.click("#btn-hint");
  let statusAfterHint = "";
  try {
    await page.waitForFunction(
      () => document.getElementById("status-text")?.textContent?.includes("提示："),
      null,
      { timeout: 15000 }
    );
    statusAfterHint = (await page.textContent("#status-text"))?.trim();
  } catch {
    statusAfterHint = (await page.textContent("#status-text"))?.trim();
    const disabled = await page.getAttribute("#btn-hint", "disabled");
    errors.push(`hint timeout; disabled=${disabled}`);
  }

  console.log(JSON.stringify({ face, par, statusAfterGen, statusAfterHint, errors }, null, 2));
} finally {
  await browser.close();
  if (server) {
    if (process.platform === "win32") {
      spawn("taskkill", ["/pid", String(server.pid), "/T", "/F"], { stdio: "ignore" });
    } else {
      server.kill();
    }
  }
}
