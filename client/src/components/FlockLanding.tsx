import { useState } from "react";
import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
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
    <Link className="flock-start" href="/auth/register">
      {compact ? "Start free" : "Start my free flock book"} <ArrowRight aria-hidden="true" />
    </Link>
  );
}

export function FlockLanding() {
  const [selected, setSelected] = useState(() => {
    const topic = new URLSearchParams(window.location.search).get("topic");
    return topics.find(t => t.id === topic);
  });

  function chooseTopic(topic?: typeof topics[number]) {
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
            <Dialog>
              <DialogTrigger className="flock-guide">How it works</DialogTrigger>
              <DialogContent className="flock-dialog">
                <DialogTitle>Your first day with BREEDLOG</DialogTitle>
                <DialogDescription>Start online, then take your records out to the flock.</DialogDescription>
                <ol>
                  <li><strong>Create your free account.</strong> Save your recovery code and sign in on the device you’ll take into the field.</li>
                  <li><strong>Add a ewe by tag.</strong> Link her lambs, record weights and log treatments as you go.</li>
                  <li><strong>Keep going offline.</strong> Open the app before leaving coverage. Reconnect and check that your changes have synced before signing out.</li>
                </ol>
                <p>Free includes 30 active animals on one device. Inactive history stays on file and frees up a slot. Printing and exports are Premium features. Paid plans and AI are not yet available.</p>
                <StartFree />
              </DialogContent>
            </Dialog>
            <Link href="/auth/login">Sign in</Link>
            <StartFree compact />
          </nav>
        </header>
        <main>
          <section className="flock-hero" aria-labelledby="flock-heading">
            <div className="flock-copy">
              <div aria-live="polite" aria-atomic="true">
                <h1 id="flock-heading">{selected?.line ?? "Know your flock."}<br /><span>{selected?.accent ?? "Even offline."}</span></h1>
                <p>{selected?.text ?? "Record lambing, weights and treatments right in the field. Your records sync when you’re back online."}</p>
              </div>
              <StartFree />
              <small>30 active animals <span>·</span> No card required</small>
            </div>
            <figure className="flock-preview">
              <div role="img" className="flock-phones" aria-label="BREEDLOG product illustration with a sample flock dashboard, growth analysis and animal report" />
              <figcaption>Product preview · Reports and AI aren’t included in Free</figcaption>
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
          <Link href="/legal/terms">Terms</Link>
          <Link href="/legal/privacy">Privacy</Link>
          <a href="mailto:support@stitchworx.net">Support</a>
        </footer>
      </div>
    </div>
  );
}
