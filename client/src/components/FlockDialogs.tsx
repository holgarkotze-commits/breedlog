import { useState } from "react";
import { ChevronLeft, ChevronRight, Download, Mail } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";
import { LEGAL_DOCUMENTS } from "@/content/legal";
import chapters from "@/content/field-guide.json";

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

export function TourDialog() {
  const [index, setIndex] = useState(0);
  const chapter = chapters[index];
  const last = chapters.length - 1;
  function move(to: number) { setIndex(Math.max(0, Math.min(last, to))); }
  return <Dialog onOpenChange={open => { if (open) move(0); }}>
    <DialogTrigger>About BREEDLOG</DialogTrigger>
    <DialogContent className="flock-dialog flock-tour" onOpenAutoFocus={e => {
      e.preventDefault();
      (e.target as HTMLElement).focus();
    }} onKeyDown={e => {
      if (e.target instanceof HTMLSelectElement) return;
      if (e.key === "ArrowLeft") move(index - 1);
      if (e.key === "ArrowRight") move(index + 1);
    }}>
      <DialogTitle>About BREEDLOG</DialogTitle>
      <DialogDescription className="sr-only">Explore real app screens from an example flock. Use the arrow keys or choose a chapter.</DialogDescription>
      <div className="tour-stage">
        <div className="tour-text" aria-live="polite" aria-atomic="true">
          <strong>{chapter.section}</strong>
          <h3>{chapter.title}</h3>
          <p>{chapter.intro}</p>
          {chapter.photo && <figure>
            <img src={`/guide/flock/${chapter.photo.file}`} alt={chapter.photo.alt} />
            <figcaption>{chapter.photo.alt} · {chapter.photo.credit}</figcaption>
          </figure>}
        </div>
        <img key={chapter.id} src={`/guide/${chapter.id}.png`} alt={chapter.alt} width="585" height="1266" />
      </div>
      <div className="tour-controls">
        <button aria-label="Previous slide" disabled={index === 0} onClick={() => move(index - 1)}><ChevronLeft /></button>
        <select aria-label="Choose slide" value={index} onChange={e => move(Number(e.target.value))}>
          {chapters.map((c, i) => <option key={c.id} value={i}>{i+1} / {chapters.length} · {c.section} · {c.title}</option>)}
        </select>
        <button aria-label={index === last ? "Restart tour" : "Next slide"} onClick={() => move(index === last ? 0 : index+1)}>{index === last ? "↺" : <ChevronRight />}</button>
      </div>
      <div className="tour-files">
        <a download href="/guide/za/BREEDLOG-tour.pdf"><Download size={16} /> Presentation (PDF)</a>
        <a download href="/guide/za/BREEDLOG-manual.pdf"><Download size={16} /> User manual (PDF)</a>
      </div>
    </DialogContent>
  </Dialog>;
}
