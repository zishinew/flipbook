import Image from "next/image";
import { Reveal } from "./Reveal";

const CARDS = [
  { title: "A hook", body: "Type a line, pick a voice.", img: 0 },
  { title: "The drop first", body: "Opens on the best part.", img: 1 },
  { title: "On the beat", body: "Punches in on every kick.", img: 7 },
];

/** What's in every video: three cards, each with a frame from the glacier tutorial peeking up. */
export function Details() {
  return (
    <section className="px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1240px]">
        <Reveal>
          <h2 className="text-center text-[32px] leading-[1.1] font-semibold tracking-[-0.02em] text-ink sm:text-[44px]">
            In every video
          </h2>
        </Reveal>

        <div className="mt-14 grid gap-4 md:grid-cols-3">
          {CARDS.map((c, i) => (
            <Reveal key={c.title} delay={i * 80} className="flex h-[420px] flex-col overflow-hidden rounded-[28px] bg-field">
              <div className="px-7 pt-7">
                <h3 className="text-[20px] leading-[1.2] font-semibold tracking-[-0.01em] text-ink">{c.title}</h3>
                <p className="mt-1 text-[15px] text-muted">{c.body}</p>
              </div>
              <div className="relative mx-auto mt-8 aspect-[9/16] w-[210px] shrink-0 overflow-hidden rounded-[26px] bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_20px_40px_-24px_rgba(0,0,0,0.3)]">
                <Image src={`/media/frames/${c.img}.jpg`} alt="" fill sizes="210px" className="object-cover" />
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
