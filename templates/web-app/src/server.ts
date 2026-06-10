import { Elysia } from "elysia";
import index from "./ui/index.html";

const api = new Elysia({ prefix: "/api" })
  .get("/health", () => ({ ok: true }));

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  routes: { "/": index },
  fetch: (req) => api.handle(req),
});

console.log(JSON.stringify({ msg: "listening", port: server.port }));
