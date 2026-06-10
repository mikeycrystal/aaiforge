const $ = (id: string) => document.getElementById(id)!;
const results = $("results");
$("echo").addEventListener("click", async () => {
  try {
    const res = await fetch("/api/echo", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: ($("input") as HTMLTextAreaElement).value }),
    });
    const d = await res.json();
    if (d?.error) { results.innerHTML = `<p data-testid="error">${d.error}</p>`; return; }
    results.innerHTML = `<p>Echo: <strong data-testid="echo">${d.echo}</strong></p>` +
                        `<p>Length: <strong data-testid="length">${d.length}</strong></p>`;
  } catch { results.innerHTML = `<p data-testid="error">request failed</p>`; }
});
