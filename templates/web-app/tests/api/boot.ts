export interface Server { baseUrl: string; stop: () => void; }

// Max retry attempts for health check polling.
// 80 iterations * 100ms sleep = 8 seconds max wait.
const MAX_RETRIES = 80;

// Sequential port allocation — each test file gets a unique port.
let nextPort = 4800;

export async function startServer(port?: number): Promise<Server> {
  const p = port ?? nextPort++;
  const proc = Bun.spawn(["bun", "src/server.ts"], {
    env: { ...process.env, PORT: String(p) },
    stdout: "ignore",
    stderr: "ignore",
  });
  const baseUrl = `http://127.0.0.1:${p}`;

  for (let i = 0; i < MAX_RETRIES; i++) {
    try {
      const r = await fetch(baseUrl + "/api/health");
      if (r.ok) return { baseUrl, stop: () => proc.kill() };
    } catch {
      // Retry — server not up yet
    }
    await Bun.sleep(100);
  }
  proc.kill();
  throw new Error("server did not become healthy");
}
