export interface Server { baseUrl: string; stop: () => void; }
export async function startServer(port = 4711): Promise<Server> {
  const proc = Bun.spawn(["bun", "src/server.ts"], { env: { ...process.env, PORT: String(port) }, stdout: "ignore", stderr: "ignore" });
  const baseUrl = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(baseUrl + "/api/health"); if (r.ok) return { baseUrl, stop: () => proc.kill() }; } catch {}
    await Bun.sleep(100);
  }
  proc.kill(); throw new Error("server did not become healthy");
}
