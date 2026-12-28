import { createRoot } from "react-dom/client";
import { guideIds, guides } from "@shared/guides";
import App from "./App";
import "./index.css";
import { openDatabase } from "./lib/indexeddb";
import {
  isInstalledBreedLogRuntime,
  installNativeApiFetchBridge,
  registerBreedLogServiceWorker,
  shouldRegisterPwaServiceWorker,
} from "./lib/runtime-updates";

installNativeApiFetchBridge();

if ('serviceWorker' in navigator && shouldRegisterPwaServiceWorker()) {
  // Only installed apps prefetch large PDFs. The worker owns the cache even on
  // the first launch before it controls the page. Reconnect retries missing files.
  let installed = isInstalledBreedLogRuntime();
  const keepGuides = async () => {
    if (!installed || !navigator.onLine) return;
    const registration = await navigator.serviceWorker.ready;
    registration.active?.postMessage({ type: "SAVE_GUIDES", paths: guideIds.map(id => guides[id].path) });
    void import("./pages/Help").catch(() => {});
  };
  window.addEventListener("appinstalled", () => { installed = true; void keepGuides(); });
  window.addEventListener("online", keepGuides);
  window.addEventListener('load', async () => {
    try {
      await registerBreedLogServiceWorker();
      void keepGuides();
      console.log('[PWA] Service Worker registered');
    } catch (error) {
      console.error('[PWA] Service Worker registration failed:', error);
    }
  });
}

openDatabase()
  .then(() => console.log('[PWA] IndexedDB initialized'))
  .catch((error) => console.error('[PWA] IndexedDB initialization failed:', error));

createRoot(document.getElementById("root")!).render(<App />);
