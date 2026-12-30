import { GuideDownloads } from "./GuideDownloads";
import { FlockLogo } from "./ui/logo";
import { Link } from "wouter";
import { ArrowRight, MonitorSmartphone, Tags } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export function TrialWelcome() {
  return (
    <main className="flock-account grid min-h-[100dvh] place-items-center px-3 py-5 sm:p-8">
      <Card className="rugged-card w-full max-w-4xl">
        <header className="relative isolate overflow-hidden border-b border-border bg-[#030a16] px-5 py-6 sm:px-9 sm:py-8">
          {/* Show only the ewe and lambs from the right side of the campaign artwork. */}
          <div aria-hidden="true" className="absolute inset-y-0 right-0 -z-10 w-[45%] bg-[url('/brand/lambing.webp')] bg-right bg-no-repeat [background-size:230%_auto] [mask-image:linear-gradient(to_right,transparent,#000_25%)]" />
          <div className="w-[56%]">
            <FlockLogo />
            <h1 className="mt-4 text-2xl font-bold leading-tight tracking-tight sm:text-4xl">
              Your flock book <span>is ready.</span>
            </h1>
          </div>
        </header>
        <div className="grid md:grid-cols-2">
          <section className="p-5 sm:p-9">
            <h2 className="text-xl font-bold">Add your first animal</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Your private register starts empty. Open it and select Add Animal to record your first tag.
            </p>
            <Button asChild className="rugged-btn mt-5 min-h-12 w-full whitespace-normal text-base" data-testid="button-trial-add-animals">
              <Link href="/animals">Open animal register <ArrowRight aria-hidden /></Link>
            </Button>
            <p className="mt-3 text-sm text-muted-foreground">Free account · No card required</p>
            <h2 className="mt-6 font-bold">Free field guides</h2>
            <GuideDownloads />
          </section>
          <aside className="border-t border-border p-5 sm:p-9 md:border-l md:border-t-0">
            <section aria-labelledby="free-includes">
              <h2 id="free-includes" className="text-xl font-bold">Included on Free</h2>
              <ul className="mt-4 space-y-3 text-sm leading-5">
                <li className="flex gap-3">
                  <Tags aria-hidden className="size-5 shrink-0 text-primary" />
                  <div>
                    <strong>30 active animals</strong>
                    <p className="mt-1 text-muted-foreground">Mark an animal as sold or culled to free a slot and keep its history.</p>
                  </div>
                </li>
                <li className="flex gap-3">
                  <MonitorSmartphone aria-hidden className="size-5 shrink-0 text-primary" />
                  <strong>One signed-in device at a time</strong>
                </li>
              </ul>
            </section>
            <p className="mt-5 border-t border-border pt-4 text-sm leading-5 text-muted-foreground">
              Printing and exporting records require Premium. Paid checkout is closed. AI is unavailable on Free.
            </p>
            <Button asChild variant="outline" className="mt-4 min-h-11 w-full" data-testid="button-trial-settings">
              <Link href="/settings">Review settings <ArrowRight aria-hidden /></Link>
            </Button>
            <p className="mt-4 text-xs text-muted-foreground">Made for sheep farmers by STITCH WORX</p>
          </aside>
        </div>
      </Card>
    </main>
  );
}
