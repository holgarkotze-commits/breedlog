import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { LegalDialog, SupportDialog } from "./FlockDialogs";
import { GuideDownloads } from "./GuideDownloads";
import { TourDialog } from "./TourDialog";
import { ArrowRight, Pause, Play } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FlockLogo } from "./ui/logo";

const topics = [
  {
    id: "lambing", title: "Lambing", summary: "Match lambs to their dams.",
    line: "Which lamb goes", accent: "with which ewe?",
    text: "Record the ewe and her lambs together at birth. When it’s time to wean, you can look up the family by tag.",
  },
  {
    id: "growth", title: "Growth", summary: "Follow weight changes.",
    line: "Which lambs are", accent: "gaining weight?",
    text: "Add each weight as the lamb comes off the scale. Compare it with earlier records without searching through notebooks.",
  },
  {
    id: "health", title: "Health", summary: "Look up the last treatment.",
    line: "When was she", accent: "last treated?",
    text: "Find the ewe by tag and check her treatment history. Add today’s record while she’s still in the pen.",
  },
];

function StartFree({ compact = false }: { compact?: boolean }) {
  return (
    <Link className="flock-start" href="/auth/register" state={{ landing: window.location.search }}>
      {compact ? "Start free" : "Start my free flock book"} <ArrowRight aria-hidden="true" />
    </Link>
  );
}

export function FlockLanding({ covered = false }: { covered?: boolean }) {
  const [selected, setSelected] = useState(() => {
    const topic = new URLSearchParams(window.location.search).get("topic");
    return topics.find(t => t.id === topic);
  });

  const [paused, setPaused] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [hover, setHover] = useState(false);
  const touch = useRef<number | null>(null);
  const index = selected ? topics.indexOf(selected) + 1 : 0;

  useEffect(() => {
    if (paused || hover || covered) return;
    const timer = window.setInterval(() => {
      if (document.hidden || document.querySelector('[role="dialog"]')) return;
      setSelected(previous => previous ? topics[topics.indexOf(previous) + 1] : topics[0]);
    }, 7500);
    return () => window.clearInterval(timer);
  }, [paused, hover, covered]);

  function chooseTopic(topic?: typeof topics[number]) {
    setPaused(true);
    const url = new URL(window.location.href);
    if (topic) url.searchParams.set("topic", topic.id);
    else url.searchParams.delete("topic");
    window.history.replaceState(window.history.state, "", url);
    setSelected(topic);
  }

  return (
    <div className="flock-page">
      <div className="flock-wrap">
        <header className="flock-header">
          <button type="button" aria-label="BREEDLOG home" onClick={() => chooseTopic()}><FlockLogo /></button>
          <nav aria-label="Get started">
            <TourDialog />
            <Dialog key={covered ? "covered" : "landing"}>
              <DialogTrigger className="flock-guide">How it works</DialogTrigger>
              <DialogContent className="flock-dialog">
                <DialogTitle>Your first day with BREEDLOG</DialogTitle>
                <DialogDescription>Start online, then take your records out to the flock.</DialogDescription>
                <ol>
                  <li><strong>Create your free account.</strong> Save your recovery code and sign in on the device you’ll take into the field.</li>
                  <li><strong>Add a ewe by tag.</strong> Link her lambs, record weights and log treatments as you go.</li>
                  <li><strong>Keep going offline.</strong> Open the app before leaving coverage. Reconnect and check that your changes have synced before signing out.</li>
                </ol>
                <p>Free includes 30 active animals on one device. Inactive history stays on file and frees up a slot. Printing and exports are Premium features. Paid checkout is closed. Ask BREEDLOG, the read-only AI assistant, is unavailable on Free.</p>
                <StartFree />
              </DialogContent>
            </Dialog>
            <Link href="/auth/login" state={{ landing: window.location.search }}>Sign in</Link>
            <StartFree compact />
          </nav>
        </header>
        <main>
          <section className="flock-hero" aria-labelledby="flock-heading"
            aria-roledescription="carousel"
            onFocus={e => { if (e.target.matches(":focus-visible") && !e.target.closest(".flock-controls")) setPaused(true); }}
            onTouchStart={e => { touch.current = e.touches[0].clientX; }}
            onTouchEnd={e => {
              if (touch.current === null) return;
              const change = touch.current - e.changedTouches[0].clientX;
              touch.current = null;
              if (Math.abs(change) > 60) {
                const slides = [undefined, ...topics];
                const next = (index + (change > 0 ? 1 : -1) + slides.length) % slides.length;
                chooseTopic(slides[next]);
              }
            }}>
            <div className="flock-copy">
              <div aria-live={paused ? "polite" : "off"} aria-atomic="true">
                <h1 id="flock-heading">{selected?.line ?? "Know your flock."}<br /><span>{selected?.accent ?? "Even offline."}</span></h1>
                <p>{selected?.text ?? "Record lambing, weights and treatments right in the field. Your records sync when you’re back online."}</p>
              </div>
              <div className="flock-actions">
                <StartFree />
                <TourDialog hero />
              </div>
              <small>30 active animals <span>·</span> No card required</small>
              <GuideDownloads variant="landing" />
            </div>
            <figure className="flock-preview" onPointerEnter={e => { if (e.pointerType === "mouse") setHover(true); }} onPointerLeave={() => setHover(false)}>
              <div className="flock-slides">
                <div role="img" className="flock-phones" aria-hidden={!!selected} aria-label="Illustration of the BREEDLOG dashboard, growth analysis and report" />
                {topics.map(t => <div key={t.id} role="img" className="flock-photo" aria-label={t.title + " in the field"}
                  aria-hidden={selected !== t} style={{ backgroundImage: `url(/brand/${t.id}.webp)` }} />)}
              </div>
              <figcaption>
                <div className="flock-controls" role="group" aria-label="Choose a design">
                  {[undefined, ...topics].map((t,i) => <button key={i} aria-label={t?.title ?? "Overview"} aria-pressed={index === i}
                    onClick={() => chooseTopic(t)} onFocus={() => setPaused(true)}><span /></button>)}
                  <button aria-label={paused ? "Play slideshow" : "Pause slideshow"} onClick={() => { setHover(false); setPaused(!paused); }}>
                    {paused ? <Play size={16} /> : <Pause size={16} />}
                  </button>
                </div>
                {selected ? selected.summary : "Product preview · Reports and AI aren’t included in Free"}
              </figcaption>
            </figure>
          </section>
          <div className="flock-topics" role="group" aria-label="Explore flock records">
            {topics.map(topic => (
              <button type="button" key={topic.id} aria-pressed={selected === topic}
                onClick={() => {
                  chooseTopic(selected === topic ? undefined : topic);
                  if (window.matchMedia("(max-width: 760px)").matches) {
                    document.getElementById("flock-heading")?.scrollIntoView({ block: "start" });
                  }
                }}>
                <span aria-hidden="true" className={`flock-icon flock-${topic.id}`} />
                <span><strong>{topic.title}</strong>{topic.summary}</span>
              </button>
            ))}
          </div>
        </main>
        <footer>
          <strong>STITCH WORX</strong>
          <LegalDialog kind="terms" label="Terms" />
          <LegalDialog kind="privacy" label="Privacy" />
          <SupportDialog />
        </footer>
      </div>
    </div>
  );
}
