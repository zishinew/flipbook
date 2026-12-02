import { BoilFilters } from "@/components/Boil";
import { Closing } from "@/components/Closing";
import { Details } from "@/components/Details";
import { Hero } from "@/components/Hero";
import { Looks } from "@/components/Looks";
import { Reveal } from "@/components/Reveal";
import { Ribbon } from "@/components/Ribbon";
import { Shell } from "@/components/Shell";
import { Stats } from "@/components/Stats";
import { Story } from "@/components/Story";
import { ZiovaSection } from "@/components/ZiovaSection";

export default function Home() {
  return (
    <Shell>
      <BoilFilters />
      <main>
        <Hero />
        <Ribbon />
        <Story />
        <LooksSection />
        <Stats />
        <Details />
        <ZiovaSection />
        <Specs />
      </main>
      <Closing />
    </Shell>
  );
}

function LooksSection() {
  return (
    <section id="looks" className="border-t border-hair px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1240px]">
        <Reveal className="grid gap-6 lg:grid-cols-[1.1fr_1fr] lg:items-end">
          <h2 className="text-[40px] leading-[1.02] font-semibold tracking-[-0.045em] text-ink sm:text-[60px]">
            Your colour.
            <br />
            Your style.
          </h2>
          <p className="max-w-[460px] text-[17px] leading-[1.55] text-muted lg:justify-self-end lg:pb-2">
            Pink on white is the default. Pick any colour and one of four styles, and every block, note, waveform and petal is
            drawn to match. The deep shade and the pale tint follow along.
          </p>
        </Reveal>
        <Reveal delay={120} className="mt-14">
          <Looks />
        </Reveal>
      </div>
    </section>
  );
}

const SPECS: [string, string][] = [
  ["Video", "1080 × 1920 · 30 or 60 fps · H.264 MP4 with AAC · final or draft quality"],
  ["Reads", "FL Studio projects (.flp), tested on FL Studio 2026 · split mixer-track stems if you export them"],
  ["Scenes", "Hook and beat preview · a piano roll per instrument · sample view for loops · drums · final beat"],
  ["Looks", "Six colours or any colour · filled, outline, tint or mono · boil on or off"],
  ["Needs", "macOS 14 or later · Python 3.10+ with numpy and Pillow · ffmpeg"],
];

function Specs() {
  return (
    <section id="specs" className="px-5 pt-28 sm:px-8 sm:pt-36">
      <div className="mx-auto grid max-w-[1240px] gap-10 lg:grid-cols-[300px_1fr]">
        <Reveal>
          <h2 className="text-[28px] font-semibold tracking-[-0.035em] text-ink">The fine print</h2>
        </Reveal>
        <dl className="border-t border-ink">
          {SPECS.map(([k, v], i) => (
            <Reveal key={k} delay={i * 60} className="grid gap-1 border-b border-hair py-5 sm:grid-cols-[140px_1fr] sm:gap-6">
              <dt className="text-[14px] font-semibold text-ink">{k}</dt>
              <dd className="text-[15px] leading-[1.55] text-muted">{v}</dd>
            </Reveal>
          ))}
        </dl>
      </div>
    </section>
  );
}
