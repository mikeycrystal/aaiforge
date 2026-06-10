import { test, expect, beforeAll, afterAll } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { startServer, type Server } from "../api/boot.ts";

// UI-local test (*.ui.test.ts) — MAY import src/. Only *.browser.test.ts is extraction-eligible.

// happy-dom must register globals BEFORE React is imported (React reads `window` at load time).
let srv: Server;
beforeAll(async () => {
  srv = await startServer();
  GlobalRegistrator.register({ url: srv.baseUrl });

  // Render the React app into the DOM
  document.body.innerHTML = '<div id="root"></div>';
  const React = await import("react");
  const ReactDOM = await import("react-dom/client");
  const { App } = await import("../../src/ui/App.tsx");
  const { act } = await import("react");
  await act(() => {
    ReactDOM.createRoot(document.getElementById("root")!).render(React.createElement(App));
  });
});
afterAll(async () => { srv?.stop(); await GlobalRegistrator.unregister(); });

test("renders 'Server is up.' in the status element", () => {
  const el = document.querySelector('[data-testid="status"]');
  expect(el?.textContent).toBe("Server is up.");
});

test("renders the app title", () => {
  expect(document.querySelector("h1")?.textContent).toBe("Web App");
});
