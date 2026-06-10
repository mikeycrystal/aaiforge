import index from "./ui/index.html";
import { echo } from "./echo.ts";

const server = Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  routes: {
    "/": index,
    "/api/health": () => Response.json({ ok: true }),
    "/api/echo": {
      POST: async (req) => {
        const body = await req.json().catch(() => ({}));
        const text = (body as { text?: unknown })?.text;
        if (typeof text !== "string") return Response.json({ error: "text must be a string" }, { status: 400 });
        return Response.json(echo(text));
      },
    },
  },
});
console.log(JSON.stringify({ msg: "listening", port: server.port }));
