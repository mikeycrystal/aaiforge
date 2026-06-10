export interface Server { baseUrl: string; stop: () => void; }

// Max retry attempts for server startup and health check.
// 80 iterations * 100ms sleep = 8 seconds max wait.
const MAX_RETRIES = 80;

export async function startServer(): Promise<Server> {
  const proc = Bun.spawn(["bun", "src/server.ts"], {
    env: { ...process.env, PORT: "0" },
    stdout: "pipe",
    stderr: "ignore",
  });

  // Read the actual port from server stdout (JSON line with { msg, port })
  const reader = proc.stdout.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let port: number | undefined;

  for (let i = 0; i < MAX_RETRIES; i++) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const nlIdx = buf.indexOf("\n");
    if (nlIdx !== -1) {
      try {
        const info = JSON.parse(buf.slice(0, nlIdx));
        port = info.port;
        break;
      } catch {
        // not valid JSON yet, keep reading
      }
    }
    await Bun.sleep(100);
  }
  reader.releaseLock();

  if (!port) { proc.kill(); throw new Error("server did not report its port"); }

  const baseUrl = `http://127.0.0.1:${port}`;

  // Wait for health endpoint to be ready
  for (let i = 0; i < MAX_RETRIES; i++) {
    try {
      const r = await fetch(baseUrl + "/api/health");
      if (r.ok) return { baseUrl, stop: () => proc.kill() };
    } catch (e: unknown) {
      // Only retry on connection-refused errors, not other failures
      if (e instanceof TypeError && (e.message.includes("ECONNREFUSED") || e.message.includes("ConnectionRefused") || e.message.includes("Unable to connect"))) {
        await Bun.sleep(100);
        continue;
      }
      throw e;
    }
    await Bun.sleep(100);
  }
  proc.kill();
  throw new Error("server did not become healthy");
}
