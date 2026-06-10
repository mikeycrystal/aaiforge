import { test, expect, beforeAll, afterAll } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { readFileSync } from "node:fs";
import { startServer, type Server } from "../contract/boot.ts";
let srv: Server;
beforeAll(async () => {
  srv = await startServer(4812);
  GlobalRegistrator.register({ url: srv.baseUrl });
  document.body.innerHTML = readFileSync("src/ui/index.html", "utf8").match(/<body>([\s\S]*)<\/body>/)![1].replace(/<script[\s\S]*?<\/script>/g, "");
  await import("../../src/ui/app.ts");
});
afterAll(async () => { srv?.stop(); await GlobalRegistrator.unregister(); });
const td = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent;
test("user flow: type -> Echo -> echo+length render", async () => {
  (document.querySelector("#input") as HTMLTextAreaElement).value = "hello";
  (document.querySelector("#echo") as HTMLElement).click();
  await (window as any).happyDOM.waitUntilComplete();
  expect(td("echo")).toBe("hello"); expect(td("length")).toBe("5");
});
test("contract handles exist by role/name", () => {
  expect(document.querySelector("button")?.textContent).toBe("Echo");
  expect((document.querySelector("#input") as HTMLElement)?.getAttribute("aria-label")).toBe("Text");
});
