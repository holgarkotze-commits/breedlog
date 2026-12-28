import { Mail } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";
import { LEGAL_DOCUMENTS } from "@/content/legal";

export function LegalDialog({ kind, label }: { kind: "terms" | "privacy"; label: string }) {
  const doc = LEGAL_DOCUMENTS[kind];
  return <Dialog>
    <DialogTrigger type="button">{label}</DialogTrigger>
    <DialogContent className="flock-dialog">
      <DialogTitle>{doc.title}</DialogTitle>
      <DialogDescription>{doc.subtitle} {doc.lastUpdated}</DialogDescription>
      {doc.sections.map(section => <section key={section.heading} className="space-y-2">
        <h3><strong>{section.heading}</strong></h3>
        {section.body.map(line => <p key={line}>{line}</p>)}
      </section>)}
    </DialogContent>
  </Dialog>;
}

export function SupportDialog() {
  const address = "support@stitchworx.net";
  const body = "I need help with…\r\n\r\nDevice and browser…\r\n\r\nWhat happened…\r\n";
  return <Dialog>
    <DialogTrigger>Support</DialogTrigger>
    <DialogContent className="flock-dialog">
      <DialogTitle>BREEDLOG support</DialogTitle>
      <DialogDescription>Tell us which screen you were on and what happened. Include your device and browser. Keep passwords and recovery codes private.</DialogDescription>
      <p>For sign-in help, choose <strong>Forgot password?</strong> on the sign-in screen. For a sync issue, keep your records on this device until you see <strong>All synced</strong>.</p>
      <a className="flock-start" href={`mailto:${address}?subject=BREEDLOG%20support&body=${encodeURIComponent(body)}`} target="_blank" rel="noopener noreferrer"><Mail aria-hidden /> Contact support</a>
      <p className="text-sm">This opens a draft in your email app. If nothing opens, write to <strong className="select-all">{address}</strong>.</p>
      <a download href="/guide/za/BREEDLOG-manual.pdf" className="underline">Download user manual (PDF)</a>
    </DialogContent>
  </Dialog>;
}
