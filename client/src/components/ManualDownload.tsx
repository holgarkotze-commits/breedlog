import { Download } from "lucide-react";
import { useState } from "react";
import { detectRuntimePlatform } from "@/lib/runtime-updates";
import { saveFileInNativeDownloads } from "@/lib/native-file-save";

const filename = "BREEDLOG-manual.pdf";
const manualPath = "/guide/za/" + filename;

export function ManualDownload() {
  const [notice, setNotice] = useState("");
  return <>
    <a className="inline-flex items-center gap-2 text-sm text-primary underline" href={manualPath} download
      onClick={async e => {
        const platform = detectRuntimePlatform();
        if (platform !== "windows" && platform !== "android") return;
        e.preventDefault();
        try {
          const response = await fetch(manualPath);
          if (!response.ok) throw Error();
          const file = new File([await response.blob()], filename, { type: "application/pdf" });
          if (platform === "windows" && await saveFileInNativeDownloads(file, filename, file.type)) {
            setNotice("Manual saved to Downloads.");
          } else if (navigator.canShare?.({ files: [file] })) {
            await navigator.share({ files: [file] });
          } else {
            window.open("https://breedlog.stitchworx.net" + manualPath, "_blank", "noopener,noreferrer");
          }
        } catch (error) {
          if (!(error instanceof Error && error.name === "AbortError")) setNotice("Could not save the PDF. Open Help & Info to read the chapters.");
        }
      }}>
      <Download size={16} /> Download manual (PDF)
    </a>
    {notice && <p role="status">{notice}</p>}
  </>;
}
