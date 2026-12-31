// Application entry point: creates the host bridge and mounts FocusPage or WorkbenchPage into the page container.

import { createRoot } from "react-dom/client";
import FocusPage from "./focus/FocusPage";
import WorkbenchPage from "./workbench/WorkbenchPage";
import { createHostBridge, HostBridgeProvider } from "./shared/host/useHostBridge";
import LiveBanner from "./shared/components/LiveBanner";

// Each HTML shell names its page so one React entry can mount either tree. The bridge is connected before the
// preload's DOMContentLoaded boot message can arrive, and keeps messages until the page registers its receiver.
const Page = document.body.dataset.page === "focus" ? FocusPage : WorkbenchPage;
const boot = window.__HX_BOOT__ || { demo: false, live: false };
const bridge = createHostBridge();
bridge.connect();
const container = document.getElementById("app");
if (!container) throw new Error("The page has no #app mount");
const root = createRoot(container);
root.render(
  <HostBridgeProvider bridge={bridge}>
    {boot.live ? <LiveBanner /> : null}
    <Page />
  </HostBridgeProvider>,
);
