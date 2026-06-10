import { test, expect, beforeAll, afterAll } from "bun:test";
import { startServer, type Server } from "../contract/boot.ts";
const RUN = process.env.BROWSER === "1"; // set BROWSER=1 in CI/Docker where chromium can launch
let srv: Server; let browser: any;
beforeAll(async () => { if (!RUN) return; const { chromium } = await import("playwright"); srv = await startServer(4813); browser = await chromium.launch({ args: ["--no-sandbox"] }); });
afterAll(async () => { if (!RUN) return; await browser?.close(); srv?.stop(); });
test.skipIf(!RUN)("real-browser: Echo shows echo + length", async () => {
  const page = await browser.newPage();
  await page.goto(srv.baseUrl + "/");
  await page.getByRole("textbox", { name: "Text" }).fill("hello");
  await page.getByRole("button", { name: "Echo" }).click();
  await page.getByTestId("echo").waitFor();
  expect(await page.getByTestId("echo").textContent()).toBe("hello");
  expect(await page.getByTestId("length").textContent()).toBe("5");
  await page.close();
});
