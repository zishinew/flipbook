import { BoilFilters } from "@/components/Boil";
import { Closing } from "@/components/Closing";
import { Details } from "@/components/Details";
import { Hero } from "@/components/Hero";
import { Looks } from "@/components/Looks";
import { Reveal } from "@/components/Reveal";
import { Ribbon } from "@/components/Ribbon";
import { Shell } from "@/components/Shell";
import { Story } from "@/components/Story";

export default function Home() {
  return (
    <Shell>
      <BoilFilters />
      <main>
        <Hero />
        <Ribbon />
        <Story />
        <LooksSection />
        <Details />
      </main>
      <Closing />
    </Shell>
  );
}

function LooksSection() {
  return (
    <section id="looks" className="border-t border-hair px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1240px]">
        <Reveal>
          <h2 className="text-[40px] leading-[1.02] font-semibold tracking-[-0.045em] text-ink sm:text-[60px]">
            Your colour.
            <br />
            Your style.
          </h2>
        </Reveal>
        <Reveal delay={120} className="mt-14">
          <Looks />
        </Reveal>
      </div>
    </section>
  );
}
