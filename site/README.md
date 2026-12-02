# Flipbook website

The landing page for Flipbook: Next.js (App Router), React, TypeScript and Tailwind v4.

```bash
cd site
npm install
npm run dev      # http://localhost:3000
npm run build    # production build
```

- `app/page.tsx`: the page, section by section.
- `components/Stage.tsx`: the hero shot, an iPhone (`IPhone.tsx`) playing the real rendered glacier
  tutorial in front of the editor recreated in HTML (`AppWindow.tsx`); clicking a scene jumps there.
- `components/SectionPicker.tsx`: the "which part of the song" window, draggable.
- `components/Story.tsx`: how it works, pinned while you scroll: each step plays on a MacBook
  (`MacBook.tsx`), recorded in the Mac app (opening glacier.flp, picking the drop, rendering), with
  the pointer drawn over the recordings.
  The clips are in `public/media/how/`; re-record them if the app's screens change.
- `components/Scenes.tsx`: every scene of the glacier tutorial, as a row you scroll sideways.
- `components/Looks.tsx`: one piano-roll scene rendered by `fltut` in every colour and style.
- `components/Details.tsx`: what's in every video, three cards with a frame from the tutorial.

The look follows Mobbin's: white, soft grey panels with round corners, pill buttons, headlines
in two tones (the point in ink, the rest in grey) and plain copy. Pink is the accent, not the
background.
- `public/media/`: the compressed reel (720×1280, 30 fps), its poster, storyboard frames and the
  look stills. They come from `examples/glacier.mp4` and `fltut.preview.Previewer`; re-make them if
  the renderer's look changes.
