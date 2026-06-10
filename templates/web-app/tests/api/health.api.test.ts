import { test, expect, beforeAll, afterAll } from "bun:test";
import { startServer, type Server } from "./boot.ts";

let srv: Server;
beforeAll(async () => { srv = await startServer(); });
afterAll(() => srv?.stop());

test("health returns {ok:true}", async () => {
  const r = await fetch(srv.baseUrl + "/api/health");
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ ok: true });
});

test("root serves the UI shell", async () => {
  const r = await fetch(srv.baseUrl + "/");
  expect(r.status).toBe(200);
  expect(r.headers.get("content-type")).toContain("text/html");
  const html = await r.text();
  expect(html).toContain('<div id="root">');
});
