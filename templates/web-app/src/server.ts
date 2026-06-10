import { Elysia, t } from "elysia";
import index from "./ui/index.html";
import { echo } from "./echo.ts";

const api = new Elysia({ prefix: "/api" })
  .get("/health", () => ({ ok: true }))
  .post("/echo", ({ body }) => echo(body.text), {
    body: t.Object({ text: t.String() }),
  });

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  routes: {
    "/": index,
  },
  fetch: (req) => api.handle(req),
});

console.log(JSON.stringify({ msg: "listening", port: server.port }));
