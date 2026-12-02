import Image from "next/image";
import { Reveal } from "./Reveal";

const CARDS: { title: string; body: string; img: number; boil?: boolean; focus?: string }[] = [
  {
    title: "A hook up front",
    body: "Type what you'd say and pick a voice. It's read over the first shot.",
    img: 0,
  },
  {
    title: "The drop comes first",
    body: "The video opens on the best part of the beat, so people stay for the rest.",
    img: 1,
  },
  {
    title: "Cut to the music",
    body: "The camera punches in on every kick.",
    img: 7,
  },
  {
    title: "A hand-drawn wobble",
    body: "Text and lines boil a little, as if they were drawn frame by frame.",
    img: 3,
    boil: true,
    focus: "50% 44%",
  },
  {
    title: "Memes on the beat",
    body: "Drop in a meme and it lands on the beat, sound and all.",
    img: 4,
    focus: "50% 66%", // the meme sits low in the frame
  },
];

/** What's in every video, as cards with a frame from the glacier tutorial peeking up from the bottom. */
export function Details() {
  return (
    <section className="px-5 py-28 sm:px-8 sm:py-36">
      <div className="mx-auto max-w-[1240px]">
        <Reveal>
          <h2 className="mx-auto max-w-[720px] text-center text-[32px] leading-[1.1] font-semibold tracking-[-0.02em] text-balance text-ink sm:text-[44px]">
            The bits you&apos;d normally spend all night editing.
          </h2>
        </Reveal>

        <div className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-6">
          {CARDS.map((c, i) => (
            <Reveal
              key={c.title}
              delay={(i % 3) * 80}
              className={`relative flex flex-col overflow-hidden rounded-[28px] bg-field ${c.focus ? "lg:h-[440px]" : "h-[440px]"} ${
                i < 3 ? "lg:col-span-2" : "lg:col-span-3"
              } ${i === 4 ? "md:col-span-2 lg:col-span-3" : ""}`}
            >
              <div className="px-7 pt-7">
                <h3 className="text-[20px] leading-[1.2] font-semibold tracking-[-0.01em] text-ink">{c.title}</h3>
                <p className="mt-1.5 max-w-[340px] text-[15px] leading-[1.45] text-muted">{c.body}</p>
              </div>
              {/* a phone's worth of frame in the small cards; the wide ones zoom in on what the card is about */}
              <div
                className={`relative mx-auto mt-8 shrink-0 overflow-hidden rounded-[26px] bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_20px_40px_-24px_rgba(0,0,0,0.3)] ${
                  c.focus ? "mb-7 aspect-video w-[min(84%,470px)] rounded-[20px] lg:mt-auto" : "aspect-[9/16] w-[210px]"
                }`}
              >
                <Image
                  src={`/media/frames/${c.img}.jpg`}
                  alt=""
                  fill
                  sizes={c.focus ? "470px" : "210px"}
                  className={`object-cover ${c.boil ? "boil" : ""}`}
                  style={{ objectPosition: c.focus ?? "50% 50%" }}
                />
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
