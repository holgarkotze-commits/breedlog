import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Expand, RotateCcw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./ui/dialog";
import slides from "@/content/flock-tour.json";
import mark from "@/assets/breedlog-logo-mark.png";
import "./flock-tour.css";

const groups = [...new Set(slides.map(s => s.section))];
const last = slides.length - 1;
const count = (n: number) => String(n).padStart(2, "0");

function TourViewer() {
  const [index, setIndex] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const slide = slides[index];
  const wheel = useRef({ last: 0, distance: 0, advanced: false });
  function move(to: number, smooth = false) {
    const el = track.current;
    if (!el) return;
    const next = Math.max(0, Math.min(last, to));
    const animate = smooth && Math.abs(next - index) === 1 && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({left: next * el.clientWidth, behavior: animate ? "smooth" : "instant"});
    if (!animate) setIndex(next);
  }
  return <DialogContent className="flock-dialog flock-tour" onOpenAutoFocus={e => {
    e.preventDefault();
    (e.target as HTMLElement).focus();
  }} onKeyDown={e => {
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement ||
      !e.currentTarget.contains(e.target as Node)) return;
    const to = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: last }[e.key];
    if (to !== undefined) { e.preventDefault(); move(to, true); }
  }}>
    <div className="tour-heading">
      <img src={mark} alt="" width="32" height="32" />
      <DialogTitle>About BREEDLOG</DialogTitle>
      <span aria-hidden="true">{count(index + 1)} <i>/</i> {slides.length}</span>
    </div>
    <DialogDescription className="sr-only">Swipe, scroll or use the arrow keys to move through the tour. Select a photo or app screen to enlarge it. The flock records are examples.</DialogDescription>
    <div className="tour-track" ref={track} onWheel={e => {
      // Let the browser handle zoom, sideways trackpad gestures and scrolling inside a tall slide.
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
      const stage = e.currentTarget.children[index];
      const w = wheel.current;
      if (e.timeStamp - w.last > 180 || w.distance * e.deltaY < 0) {
        w.distance = 0;
        w.advanced = false;
      }
      w.last = e.timeStamp;
      if (e.deltaY > 0 ? stage.scrollTop + stage.clientHeight < stage.scrollHeight - 1 : stage.scrollTop > 1) {
        w.advanced = true;
        return;
      }
      if (w.advanced) return;
      w.distance += e.deltaY * (e.deltaMode === 0 ? 1 : 32);
      if (Math.abs(w.distance) >= 45) {
        w.advanced = true;
        move(index + Math.sign(w.distance), true);
      }
    }} onScroll={e => {
      const el = e.currentTarget;
      if (el.clientWidth) setIndex(Math.max(0, Math.min(last, Math.round(el.scrollLeft / el.clientWidth))));
    }}>
      {slides.map((s, i) => <article key={s.id} className="tour-stage" aria-hidden={i !== index}
        aria-label={`${i + 1} of ${slides.length}`}>
        {Math.abs(i - index) <= 1 && <>
          <div className="tour-text">
            <strong>{s.section}</strong>
            <h3>{s.title}</h3>
            <p>{s.intro}</p>
            {!s.photo && <aside>{s.tip}</aside>}
          </div>
          {s.photo && <figure>
            <ZoomImage src={`/guide/tour/${s.photo.file}`} alt={s.photo.alt} active={i === index} />
            <figcaption>{s.photo.alt} <span>· {s.photo.credit}</span>
              {s.photo.source && <> · <a tabIndex={i === index ? 0 : -1} href={s.photo.source} target="_blank" rel="noopener noreferrer">Source and licence</a></>}
            </figcaption>
          </figure>}
          <ZoomImage screen src={`/guide/tour/screens/${s.id}.png`} alt={s.alt} active={i === index} />
        </>}
      </article>)}
    </div>
    <div className="tour-nav">
      <div aria-live="polite" aria-atomic="true" className="sr-only">{index+1} of {slides.length}. {slide.title}</div>
      <input type="range" aria-label="Tour progress" min={0} max={last} value={index}
        aria-valuetext={`${index+1} of ${slides.length}, ${slide.title}`}
        onChange={e => move(+e.target.value)} style={{backgroundSize: `${index / last * 100}% 3px, 100% 3px`}} />
      <div className="tour-controls">
        <button aria-label="Previous slide" disabled={index === 0} onClick={() => move(index - 1, true)}><ChevronLeft /></button>
        <select aria-label="Choose slide" value={index} onChange={e => move(Number(e.target.value))}>
          {groups.map(group => <optgroup key={group} label={group}>
            {slides.map((s,i) => s.section === group && <option key={s.id} value={i}>{count(i+1)} · {s.title}</option>)}
          </optgroup>)}
        </select>
        <button aria-label={index === last ? "Restart tour" : "Next slide"} onClick={() => move(index === last ? 0 : index+1,true)}>{index === last ? <RotateCcw /> : <ChevronRight />}</button>
        <div className="tour-files">
          <a download="BREEDLOG-tour.pdf" href="/guide/tour/BREEDLOG-tour.pdf"><Download size={16} /> Tour PDF</a>
          <a download href="/guide/za/BREEDLOG-manual.pdf"><Download size={16} /> Manual PDF</a>
        </div>
      </div>
    </div>
  </DialogContent>;
}

function ZoomImage({src, alt, active, screen = false}: {src:string;alt:string;active:boolean;screen?:boolean}) {
  return <Dialog>
    <DialogTrigger title={screen ? "Enlarge app screen" : "Enlarge photograph"} className={screen ? "tour-screen" : "tour-photo"} tabIndex={active ? 0 : -1}
      aria-label={screen ? "Enlarge app screen" : "Enlarge photograph"}>
      <img src={src} alt={alt} draggable={false} />
      {screen && <span><Expand size={14} aria-hidden />View screen</span>}
    </DialogTrigger>
    <DialogContent className="flock-dialog tour-enlarged">
      <DialogTitle className="sr-only">{screen ? "App screen" : "Photograph"}</DialogTitle>
      <DialogDescription className="sr-only">{alt}</DialogDescription>
      <img src={src} alt={alt} />
    </DialogContent>
  </Dialog>;
}

export function TourDialog() {
  return <Dialog>
    <DialogTrigger>About BREEDLOG</DialogTrigger>
    <TourViewer />
  </Dialog>;
}
