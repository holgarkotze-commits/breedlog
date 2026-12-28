import { Download } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { detectRuntimePlatform } from "@/lib/runtime-updates";
import { saveFileInNativeDownloads } from "@/lib/native-file-save";
import { guides, guideIds, type Guide } from "@shared/guides";

function recordRequest(guide: Guide) {
  // Installation prefetches and previews never call this. No identity is sent in the payload.
  if (!navigator.onLine) return;
  void fetch("/api/guide-downloads", {
    method: "POST", credentials: "include", keepalive: true,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ guide }),
  }).catch(() => {});
}

export function GuideDownloads({ variant = "default" }: { variant?: "default" | "landing" | "tour" }) {
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  async function download(event: MouseEvent<HTMLAnchorElement>, guide: Guide) {
    const platform = detectRuntimePlatform();
    if (platform === "pwa") {
      recordRequest(guide);
      return;
    }
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setNotice("");
    const { path } = guides[guide];
    const filename = path.substring(path.lastIndexOf("/") + 1);
    try {
      if (platform === "android") {
        // Keep Capacitor out of the browser startup bundle and stream from the APK.
        const { registerPlugin } = await import("@capacitor/core");
        const documents = registerPlugin<{ save(options: {path: string}): Promise<{saved: boolean}> }>("BreedLogGuides");
        if (!(await documents.save({ path })).saved) return;
        setNotice(filename + " saved.");
      } else {
        const response = await fetch(path);
        if (!response.ok) throw Error();
        const pdf = await response.blob();
        if (await pdf.slice(0, 5).text() !== "%PDF-" ||
            !await saveFileInNativeDownloads(pdf, filename, "application/pdf")) throw Error();
        setNotice(filename + " saved to Downloads.");
      }
      recordRequest(guide);
    } catch {
      setNotice("Could not save " + filename + ". Check available space and try again.");
    } finally {
      setSaving(false);
    }
  }

  return <div className={variant === "tour" ? "tour-files" : variant === "landing" ? "flock-downloads" : "flex flex-wrap items-center gap-x-5 gap-y-1 text-sm"}>
    {guideIds.map(id => {
      const { path, label } = guides[id];
      return <a key={id} href={path} download={path.slice(path.lastIndexOf("/") + 1)}
        className={variant === "default" ? "inline-flex min-h-10 items-center gap-2 text-primary underline underline-offset-4" : undefined}
        aria-disabled={saving || undefined} onClick={event => download(event, id)}>
        <Download size={16} aria-hidden />
        {variant === "tour" ? (id === "tour" ? "Tour PDF" : "Manual PDF") : "Download " + label + " (PDF)"}
      </a>;
    })}
    {notice && <span className="text-xs basis-full" role="status">{notice}</span>}
  </div>;
}
