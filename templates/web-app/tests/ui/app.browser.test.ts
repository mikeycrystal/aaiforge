import { test, expect, beforeAll, afterAll } from "bun:test";
import { startServer, type Server } from "../api/boot.ts";
import type { Browser } from "playwright";

const RUN = process.env.BROWSER === "1";
let srv: Server;
let browser: Browser;

beforeAll(async () => {
  if (!RUN) return;
  const { chromium } = await import("playwright");
  srv = await startServer();
  browser = await chromium.launch({ args: ["--no-sandbox"] });
});
afterAll(async () => {
  if (!RUN) return;
  await browser?.close();
  srv?.stop();
});

test.skipIf(!RUN)("real browser: page renders status and title", async () => {
  const page = await browser.newPage();
  await page.goto(srv.baseUrl + "/");
  await page.getByTestId("status").waitFor();
  expect(await page.getByTestId("status").textContent()).toBe("Server is up.");
  expect(await page.locator("h1").textContent()).toBe("Web App");
  await page.close();
});
