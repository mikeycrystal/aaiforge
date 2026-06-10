import { test, expect, beforeAll, afterAll } from "bun:test";
import { startServer, type Server } from "./boot.ts";
let srv: Server;
beforeAll(async () => { srv = await startServer(4811); });
afterAll(() => srv?.stop());
const post = async (b: unknown) => {
  const r = await fetch(srv.baseUrl + "/api/echo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) });
  return { status: r.status, body: await r.json().catch(() => null) as any };
};
test("health returns {ok:true}", async () => { const r = await fetch(srv.baseUrl + "/api/health"); expect(r.status).toBe(200); expect(await r.json()).toEqual({ ok: true }); });
test("400 when text missing", async () => { const { status, body } = await post({}); expect(status).toBe(400); expect(body.error).toBe("text must be a string"); });
test("echo returns text + length", async () => { const { body } = await post({ text: "hello" }); expect(body.echo).toBe("hello"); expect(body.length).toBe(5); });
test("empty text -> length 0", async () => { const { body } = await post({ text: "" }); expect(body.echo).toBe(""); expect(body.length).toBe(0); });
