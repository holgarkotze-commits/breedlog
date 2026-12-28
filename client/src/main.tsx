import { createRoot } from "react-dom/client";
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
  // Save the public manual on install, including iOS on first standalone launch.
  // Never make a missing PDF a condition for installing the offline shell.
  const keepManual = async () => {
    try {
      await navigator.serviceWorker.ready;
      await Promise.all([
        import("./pages/Help"),
        fetch("/guide/za/BREEDLOG-manual.pdf").then(response => response.blob()),
      ]);
    } catch { /* Retry on the next connected launch. */ }
  };
  window.addEventListener("appinstalled", keepManual);
  window.addEventListener('load', async () => {
    try {
      await registerBreedLogServiceWorker();
      if (isInstalledBreedLogRuntime()) void keepManual();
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
