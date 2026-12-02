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
- `components/Story.tsx`: how it works, the Mac app recorded opening glacier.flp, picking the drop
  and rendering, played on a MacBook (`MacBook.tsx`) with the pointer drawn over the recordings.
  The clips are in `public/media/how/`; re-record them if the app's screens change.
- `components/Looks.tsx`: one piano-roll scene rendered by `fltut` in every colour and style.
- `public/media/`: the compressed reel (720×1280, 30 fps), its poster, storyboard frames and the
  look stills. They come from `examples/glacier.mp4` and `fltut.preview.Previewer`; re-make them if
  the renderer's look changes.
