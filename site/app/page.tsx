import { BoilFilters } from "@/components/Boil";
import { Closing } from "@/components/Closing";
import { Details } from "@/components/Details";
import { Hero } from "@/components/Hero";
import { Looks } from "@/components/Looks";
import { Reveal } from "@/components/Reveal";
import { Scenes } from "@/components/Scenes";
import { Shell } from "@/components/Shell";
import { Story } from "@/components/Story";

export default function Home() {
  return (
    <Shell>
      <BoilFilters />
      <main>
        <Hero />
        <Story />
        <Scenes />
        <LooksSection />
        <Details />
      </main>
      <Closing />
    </Shell>
  );
}

function LooksSection() {
  return (
    <section id="looks" className="px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1240px]">
        <Reveal>
          <h2 className="max-w-[760px] text-[28px] leading-[1.12] font-semibold tracking-[-0.02em] text-ink sm:text-[44px] sm:leading-[1.1]">
            Make it look like you.{" "}
            <span className="text-soft">Pick a colour and a style, and the whole video follows. Try it here.</span>
          </h2>
        </Reveal>
        <Reveal delay={120} className="mt-12">
          <Looks />
        </Reveal>
      </div>
    </section>
  );
}
