# Flipbook website

The landing page for Flipbook: Next.js (App Router), React, TypeScript and Tailwind v4.

```bash
cd site
npm install
npm run dev      # http://localhost:3000
npm run build    # production build
```

- `app/page.tsx`: the page, section by section.
- `components/Demo.tsx`: the editor recreated in HTML, playing the real rendered glacier tutorial;
  the sidebar follows the video and clicking a scene jumps there.
- `components/SectionPicker.tsx`: the "which part of the song" window, draggable.
- `components/Looks.tsx`: one piano-roll scene rendered by `fltut` in every colour and style.
- `components/Ziova.tsx`: the eye from `fltut/assets/eye`, with the socket from `fltut/mascot.py`.
- `public/media/`: the compressed reel (720×1280, 30 fps), its poster, storyboard frames and the
  look stills. They come from `examples/glacier.mp4` and `fltut.preview.Previewer`; re-make them if
  the renderer's look changes.
