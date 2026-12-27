import { StrictMode, Component } from "react";
import type { ReactNode, ErrorInfo } from "react";
import { createRoot } from "react-dom/client";
import { notifyManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { App } from "./app.tsx";
import { AtlasControllerContext, createAtlasController } from "./interaction-api.ts";
import type { AtlasController } from "./interaction-api.ts";
import "./style.css";

const atlasController = createAtlasController();
atlasController.registerHandlers({
  "app.reload": () => {
    window.location.reload();
  },
});
window.treeAtlas = {
  version: atlasController.version,
  getState: atlasController.getState,
  describe: atlasController.describe,
  dispatch: atlasController.dispatch,
  subscribe: atlasController.subscribe,
  waitFor: atlasController.waitFor,
  actions: atlasController.actions,
};

class ErrorBoundary extends Component<
  { children: ReactNode; controller: AtlasController },
  { failed: boolean }
> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(error: Error, _info: ErrorInfo): void {
    /* No telemetry or location logging. */
    this.props.controller.updateState((current) => ({
      ...current,
      phase: "fatal",
      fatalError: error.message || "Unexpected application error.",
    }));
  }
  override render(): ReactNode {
    return this.state.failed ? (
      <main className="fatal">
        <h1>Something went wrong</h1>
        <p>Your link is still in the address bar. Reload to try again.</p>
        <button
          onClick={() => {
            void this.props.controller.dispatch({ type: "app.reload" }, { source: "human" });
          }}
        >
          Reload Tree Atlas
        </button>
      </main>
    ) : (
      this.props.children
    );
  }
}

if (import.meta.env.VITE_INVENTORY_API === "1") notifyManager.setScheduler(queueMicrotask);
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnWindowFocus: false } },
});
const root = document.getElementById("root");
if (root === null) throw new Error("Application mount point is missing.");
createRoot(root).render(
  <StrictMode>
    <AtlasControllerContext.Provider value={atlasController}>
      <ErrorBoundary controller={atlasController}>
        <QueryClientProvider client={queryClient}>
          <App />
        </QueryClientProvider>
      </ErrorBoundary>
    </AtlasControllerContext.Provider>
  </StrictMode>,
);
