import Image from "next/image";
import { BoilFilters } from "@/components/Boil";
import { Demo } from "@/components/Demo";
import { Arrow, Chevron, GitHub } from "@/components/Icons";
import { Looks } from "@/components/Looks";
import { Mark, Wordmark } from "@/components/Mark";
import { Reveal } from "@/components/Reveal";
import { SectionPicker } from "@/components/SectionPicker";
import { Ziova } from "@/components/Ziova";
import { GET, REPO } from "@/lib/site";

export default function Home() {
  return (
    <>
      <BoilFilters />
      <Nav />
      <main>
        <Hero />
        <Storyboard />
        <Steps />
        <Pick />
        <LooksSection />
        <Mascot />
        <Details />
        <Specs />
        <Closing />
      </main>
      <Footer />
    </>
  );
}

/* ---------- pieces ---------- */

function PinkButton({ href, children, big = false }: { href: string; children: React.ReactNode; big?: boolean }) {
  return (
    <a
      href={href}
      className={`inline-flex items-center gap-2 bg-pink font-medium text-white transition-colors hover:bg-pink-deep ${
        big ? "h-12 px-6 text-[16px]" : "h-9 px-4 text-[14px]"
      }`}
    >
      {children}
    </a>
  );
}

function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="group inline-flex items-center gap-1 text-[16px] font-medium text-pink hover:text-pink-deep">
      {children}
      <Chevron className="size-3.5 transition-transform group-hover:translate-x-0.5" />
    </a>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <div className="text-[13px] font-semibold tracking-[0.14em] text-pink uppercase">{children}</div>;
}

function H2({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return (
    <h2 className={`text-[40px] leading-[1.04] font-semibold tracking-[-0.035em] text-ink sm:text-[56px] ${className}`}>
      {children}
    </h2>
  );
}

function Lede({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <p className={`text-[18px] leading-[1.5] text-muted sm:text-[21px] ${className}`}>{children}</p>;
}

/* ---------- nav ---------- */

function Nav() {
  const links = [
    ["Demo", "#demo"],
    ["How it works", "#how"],
    ["Looks", "#looks"],
    ["Ziova", "#ziova"],
    ["Specs", "#specs"],
  ];
  return (
    <header className="sticky top-0 z-50 border-b border-hair bg-white/80 backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto flex h-14 max-w-[1180px] items-center justify-between px-5 sm:px-8">
        <a href="#top" aria-label="Flipbook">
          <Wordmark size={18} />
        </a>
        <nav className="hidden items-center gap-8 md:flex">
          {links.map(([name, href]) => (
            <a key={href} href={href} className="text-[13.5px] text-muted transition-colors hover:text-ink">
              {name}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-4">
          <a href={REPO} className="hidden text-muted transition-colors hover:text-ink sm:block" aria-label="GitHub">
            <GitHub className="size-[18px]" />
          </a>
          <PinkButton href={GET}>Get Flipbook</PinkButton>
        </div>
      </div>
    </header>
  );
}

/* ---------- hero + the product ---------- */

function Hero() {
  return (
    <section id="top" className="relative overflow-hidden px-5 pt-20 pb-24 sm:px-8 sm:pt-28">
      <div className="mx-auto max-w-[980px] text-center">
        <div className="rise text-[15px] font-medium text-muted" style={{ "--delay": "0ms" } as React.CSSProperties}>
          Flipbook for Mac
        </div>
        <h1
          className="rise boil mt-4 text-[56px] leading-[0.98] font-semibold tracking-[-0.045em] text-ink sm:text-[92px] lg:text-[112px]"
          style={{ "--delay": "80ms" } as React.CSSProperties}
        >
          Your beat,
          <br />
          as a <span className="text-pink">video.</span>
        </h1>
        <p
          className="rise mx-auto mt-7 max-w-[640px] text-[19px] leading-[1.5] text-muted sm:text-[22px]"
          style={{ "--delay": "180ms" } as React.CSSProperties}
        >
          Open an FL Studio project. Flipbook reads the playlist, the patterns and the mixer, and cuts the vertical video of
          how you made it: the hook, every instrument, the drums, the drop.
        </p>
        <div
          className="rise mt-9 flex flex-wrap items-center justify-center gap-x-8 gap-y-4"
          style={{ "--delay": "260ms" } as React.CSSProperties}
        >
          <PinkButton href={GET} big>
            Get Flipbook <Arrow className="size-4" />
          </PinkButton>
          <TextLink href="#demo">Watch the demo</TextLink>
        </div>
        <div className="rise mt-6 text-[13px] text-faint" style={{ "--delay": "320ms" } as React.CSSProperties}>
          macOS 14 or later · 1080 × 1920 · 60 fps
        </div>
      </div>

      <div id="demo" className="rise mx-auto mt-20 max-w-[1180px] scroll-mt-20" style={{ "--delay": "420ms" } as React.CSSProperties}>
        <Demo />
        <p className="mt-5 text-center text-[13px] text-muted">
          The real thing: a 1:36 tutorial Flipbook planned and rendered from one .flp. Click a scene to jump to it,{" "}
          <span className="text-ink">Listen</span> for sound.
        </p>
      </div>
    </section>
  );
}

/* ---------- what it makes ---------- */

const FRAMES = [
  ["Hook", "Your line, voiced, word by word."],
  ["Beat preview", "The drop, filmed by a camera."],
  ["serum 2 chords", "Each instrument, soloed."],
  ["serum 2 main mel", "Its notes light up as they play."],
  ["serum 2 arp", "Piano roll, straight from the pattern."],
  ["serum 2 keys", "Up to four instruments."],
  ["Drums", "Drums and fx, building to the drop."],
  ["Final beat", "Everything, then a slow fade."],
];

function Storyboard() {
  return (
    <section className="border-t border-hair px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1180px]">
        <Reveal className="max-w-[760px]">
          <Eyebrow>What it makes</Eyebrow>
          <H2 className="mt-4">Built from the project, not a screen recording.</H2>
          <Lede className="mt-6">
            Flipbook reads the .flp directly: tempo, channels, patterns and notes, the arrangement, the mixer routing. From
            that it plans every scene, and every scene is drawn fresh, in your colour, at 60 frames a second.
          </Lede>
        </Reveal>
        <Reveal delay={120} className="mt-16">
          <div className="no-scrollbar -mx-5 flex snap-x snap-mandatory overflow-x-auto px-5 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 lg:grid-cols-8">
            {FRAMES.map(([title, note], i) => (
              <figure key={title} className="w-[46vw] shrink-0 snap-start border-l border-hair first:border-l-0 sm:w-auto">
                <div className="relative aspect-[9/16] bg-white">
                  <Image src={`/media/frames/${i}.jpg`} alt={`${title}: a frame from the glacier tutorial`} fill sizes="(min-width: 1024px) 148px, (min-width: 640px) 25vw, 46vw" className="object-cover" />
                </div>
                <figcaption className="px-3 pt-3">
                  <div className="text-[12px] text-faint tabular-nums">{String(i + 1).padStart(2, "0")}</div>
                  <div className="mt-1 text-[13.5px] font-medium text-ink">{title}</div>
                  <div className="mt-0.5 text-[12.5px] leading-snug text-muted">{note}</div>
                </figcaption>
              </figure>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- how it works ---------- */

const STEPS = [
  [
    "Open the project",
    "New project takes your .flp. For the real synth sounds, export split mixer tracks from FL first; Flipbook finds them next to the project.",
  ],
  [
    "Pick the part",
    "It suggests the drop. Drag the window over the bars you want and hear just those bars. The instruments, loops and drums come from there.",
  ],
  [
    "Render",
    "Change anything, or nothing. Render writes the finished MP4, 1080 × 1920 at 60 fps, in a few minutes, split across your Mac's cores.",
  ],
];

function Steps() {
  return (
    <section id="how" className="bg-rail px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1180px]">
        <Reveal className="max-w-[760px]">
          <Eyebrow>How it works</Eyebrow>
          <H2 className="mt-4">One project in. One video out.</H2>
        </Reveal>
        <div className="mt-16 grid border-t border-hair md:grid-cols-3">
          {STEPS.map(([title, body], i) => (
            <Reveal
              key={title}
              delay={i * 100}
              className="border-b border-hair py-8 md:border-b-0 md:border-l md:px-8 md:py-10 md:first:border-l-0 md:first:pl-0"
            >
              <div className="text-[56px] leading-none font-semibold tracking-[-0.04em] text-pink tabular-nums">0{i + 1}</div>
              <h3 className="mt-6 text-[22px] font-semibold tracking-[-0.02em] text-ink">{title}</h3>
              <p className="mt-3 text-[16px] leading-[1.55] text-muted">{body}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

function Pick() {
  return (
    <section id="pick" className="px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1180px]">
        <Reveal className="grid gap-6 lg:grid-cols-[1fr_1fr] lg:items-end">
          <div>
            <Eyebrow>Pick the drop</Eyebrow>
            <H2 className="mt-4">The good part, not the first four bars.</H2>
          </div>
          <Lede className="lg:pb-1.5">
            Your instruments are all in by the drop, so that&apos;s where Flipbook looks first. Move the window and the plan
            follows: four instruments in the video, the rest one click away.
          </Lede>
        </Reveal>
        <Reveal delay={120} className="mt-14">
          <SectionPicker />
        </Reveal>
      </div>
    </section>
  );
}

function LooksSection() {
  return (
    <section id="looks" className="border-t border-hair px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1180px]">
        <Reveal className="max-w-[760px]">
          <Eyebrow>Looks</Eyebrow>
          <H2 className="mt-4">Your colour. Your style.</H2>
          <Lede className="mt-6">
            Pink on white is the default. Pick any colour and one of four styles, and every block, note, waveform and petal
            is drawn to match.
          </Lede>
        </Reveal>
        <Reveal delay={120} className="mt-14">
          <Looks />
        </Reveal>
      </div>
    </section>
  );
}

function Mascot() {
  return (
    <section id="ziova" className="overflow-hidden bg-rail px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto grid max-w-[1180px] items-center gap-14 lg:grid-cols-2">
        <Reveal>
          <Eyebrow>Meet Ziova</Eyebrow>
          <H2 className="mt-4">It&apos;s watching the notes.</H2>
          <Lede className="mt-6">
            Ziova peeks in from the edge of the frame, blinks, bobs, and looks at whatever is playing. Move your pointer;
            it&apos;s looking at you now.
          </Lede>
          <p className="mt-6 max-w-[520px] text-[15px] leading-[1.6] text-muted">
            Bring your own mascot instead: any PNG or GIF. It peeks, bobs and boils the same way, everywhere Ziova would
            have been. Only Ziova&apos;s pupil follows the action.
          </p>
        </Reveal>
        <Reveal delay={120} className="mx-auto w-full max-w-[420px]">
          <Ziova />
        </Reveal>
      </div>
    </section>
  );
}

/* ---------- the details ---------- */

const DETAILS = [
  ["A hook that hits", "Type the line, add a voice. Pitch, bitcrush, a stutter on the beat and a graph EQ. Each word appears as it's said, timed by on-device dictation."],
  ["Lands like a drop", "The beat rises under the hook and hits full on the first frame of the preview, with your song's own risers and crashes landing on it."],
  ["Filmed, not screenshotted", "The beat preview gets close, angled shots, a new one every two bars, with a punch on every kick and a tilt on every clap."],
  ["Your master chain", "Soloed sounds run through a fit of your master's clipper and ceiling, so the drums sound like the drums in your mix."],
  ["Level-matched", "Every scene is matched by perceived loudness. Single sounds sit just under the full beat, never jumping out."],
  ["Hand-drawn boil", "Every frame is redrawn three ways and cycled at 10 fps, with dry-brush specks in the ink. Like this page's headline."],
  ["Reactions and overlays", "Memes with their sound pop in on the beat, in the empty space under the notes. Add GIFs, falling petals, sparkles, or arrows that draw themselves on."],
  ["Fast", "The video is cut into two-second parts that render side by side. A 1:40 tutorial takes about three minutes on an M4."],
];

function Details() {
  return (
    <section className="px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1180px]">
        <Reveal className="max-w-[760px]">
          <Eyebrow>The details</Eyebrow>
          <H2 className="mt-4">Everything a beat video needs. Nothing to keyframe.</H2>
        </Reveal>
        <div className="mt-16 grid border-t border-l border-hair sm:grid-cols-2 lg:grid-cols-4">
          {DETAILS.map(([title, body], i) => (
            <Reveal key={title} delay={(i % 4) * 70} className="border-r border-b border-hair p-7">
              <div className="size-2 bg-pink" />
              <h3 className="mt-5 text-[17px] font-semibold tracking-[-0.01em] text-ink">{title}</h3>
              <p className="mt-2.5 text-[14.5px] leading-[1.55] text-muted">{body}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

const SPECS: [string, string[]][] = [
  ["Video", ["1080 × 1920, vertical", "30 or 60 fps, final or draft quality", "H.264 MP4 with AAC sound"]],
  ["Reads", ["FL Studio projects (.flp), tested on FL Studio 2026", "Split mixer-track stems, if you export them", "Your own samples, loops and drums"]],
  ["Scenes", ["Hook and beat preview", "Piano roll for each instrument, sample view for loops", "Drums, then the final beat"]],
  ["Looks", ["Six colours or any colour", "Filled, outline, tint or mono", "Boil on or off"]],
  ["Needs", ["macOS 14 or later", "Python 3.10+ with numpy and Pillow", "ffmpeg"]],
];

function Specs() {
  return (
    <section id="specs" className="border-t border-hair bg-rail px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1180px]">
        <Reveal>
          <Eyebrow>Specs</Eyebrow>
          <H2 className="mt-4">Tech specs.</H2>
        </Reveal>
        <dl className="mt-14 border-t border-ink">
          {SPECS.map(([k, v], i) => (
            <Reveal key={k} delay={i * 50} className="grid gap-2 border-b border-hair py-6 sm:grid-cols-[220px_1fr]">
              <dt className="text-[15px] font-semibold text-ink">{k}</dt>
              <dd className="grid gap-1.5 text-[15px] text-muted sm:grid-cols-3 sm:gap-6">
                {v.map((x) => (
                  <span key={x}>{x}</span>
                ))}
              </dd>
            </Reveal>
          ))}
        </dl>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="px-5 py-32 text-center sm:px-8 sm:py-44">
      <Reveal className="mx-auto max-w-[900px]">
        <Mark size={64} className="mx-auto" />
        <h2 className="boil mt-10 text-[48px] leading-[1] font-semibold tracking-[-0.045em] text-ink sm:text-[80px]">
          Bounce the beat.
          <br />
          <span className="text-pink">Get the video.</span>
        </h2>
        <div className="mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-4">
          <PinkButton href={GET} big>
            Get Flipbook <Arrow className="size-4" />
          </PinkButton>
          <TextLink href={REPO}>Source on GitHub</TextLink>
        </div>
      </Reveal>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-hair px-5 sm:px-8">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-6 py-10 text-[13px] text-muted sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Wordmark size={15} />
          <span className="text-faint">Made by @yearofziova</span>
        </div>
        <div className="flex items-center gap-6">
          <a href="#demo" className="hover:text-ink">
            Demo
          </a>
          <a href={REPO} className="hover:text-ink">
            GitHub
          </a>
          <span className="text-faint">© 2026</span>
        </div>
      </div>
    </footer>
  );
}
