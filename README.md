# Flipbook

Turns an FL Studio project into a vertical (1080×1920, 60 fps) "how to make beats like" video in your style:
a white page in your #ff2d6f with your site's type (Geist), FL views (playlist, piano roll, sample view), dithered
sakura, and an original "bloom" visualizer (mirrored spectrum with a dithered reflection and petals that lift
off on hits).

Timing follows the reference: the intro card plays your voice line alone, the beat rises under its last
moment and the playlist springs in (same bounce curve as the reference, measured frame by frame). Each clip
then fades picture and sound out together, a short silent blank gap follows, and the next clip cuts in with
its audio starting on its first frame. The final beat springs in after a shorter gap and fades out slowly.

It reads the `.flp` directly: tempo, channels, patterns and notes, the playlist arrangement, and mixer routing.
From that it builds the scenes on its own:

| scene | view | audio |
|---|---|---|
| hook card + **beat preview** (+ credits, sakura) | voice line, then scrolling playlist + visualizer | voice, then full mix, busiest 8 bars |
| **original loop by …** | sample view | the unused source sample in the project |
| **flipped and processed** | sample view | the loop clip, solo |
| **serum 2 lead** (one per instrument, up to 4) | piano roll, keys light up | that channel, solo |
| **hard hitting drums + atmospheric sounds** | playlist, drum/fx tracks only | drums + fx, solo |
| **final beat!** (+ credits) | playlist + visualizer | full mix, 12 bars, slow fade out |

That's the **tutorial**, one of three kinds of video (`"type"` in the plan, `fltut plan --type`, or **Kind**
at the top of Look & settings, which plans the scenes again from the same part of the song):

- **Tutorial**: the table above.
- **Build-up**: the hook, then the same bars over and over with one sound added each time (loops, then each
  instrument as it comes in, then the drums), no gaps, into the whole beat. Each layer is `"stack": true`
  (it plays everything the scene before it plays, plus its own sounds) and `"seamless": true`; the levels
  rise layer by layer up to the full beat.
- **Showcase**: the hook, then the playlist of the part of the song, the whole beat playing.

They're only starting points: every scene can be changed, added or taken out, so a showcase can become a
tutorial, or a "how to" with labels and the camera aimed at what you're talking about.

## Why it's an app, not a plugin on the master

A VST/FL plugin on the master only receives the summed audio. FL doesn't give plugins the notes, patterns,
the arrangement, or per-channel audio, so it can't build these scenes. This tool reads the project file instead.

## Use it

**In a browser** (Windows or Mac, in Chrome or Edge): open the site's `/app` page and drop your project
folder, or FL's *File ▸ Export ▸ Project data files* zip. It first asks what kind of video (tutorial, build-up,
showcase) and which bars of the song (the drop it found, in a pink window over the playlist), then opens on the
video planned from them, in the same editor as the Mac app: **Look & settings** and **Part of the song** at the top of the list, then the
intro and the scenes in the order they play (the ones left out folded under them). Each scene has four tabs,
Picture, Sound, In & out and Extras (decorations, reactions, overlays; not the footage clips); the intro has
Words, Voice, Into the drop and Extras. Press play under the preview and the scene (or the hook into the drop)
is made as a quick 720p, 30 fps clip that plays right there with sound, starting while the rest is still being
drawn once the drawing will stay ahead. Listen plays the whole soundtrack.
The plan is kept in the browser, and saves and opens as JSON (Look & settings ▸ Plan file). **Make my video**
makes the MP4 right there; nothing is uploaded.
It's this same renderer, run by Pyodide in the page (`fltut/web.py`; the page side is
`site/lib/web-render.ts`, `site/public/flipbook-worker.js` and `site/components/editor/`), with the browser
decoding the audio and video and encoding the MP4. On a Mac, the app:

1. **Optional, for the real sound:** in FL, *File ▸ Export ▸ Wave file*, and leave it saving next to the `.flp`
   (FL's default) or in a `stems` folder there. It's found automatically. Tick **Split mixer tracks** for videos that
   play sounds on their own (tutorial, build-up); a showcase only plays the whole beat, so the plain export
   (`<project>.wav`) is enough. Without an export, samples, drums and loops still render from your own files, and
   VST channels (Serum etc.) get a placeholder synth.
2. Open **Flipbook** (a native Mac app, source in `mac/`). `./make_mac_app.sh` builds it and installs it
   as `/Applications/Flipbook.app`, replacing the one there, so Spotlight finds it (`FLIPBOOK_APP=/path/Flipbook.app`
   installs it somewhere else; an open Flipbook keeps running until you reopen it). Run `mac/make_signing_cert.sh`
   once first: it makes a signing certificate on your Mac, so macOS remembers that Flipbook may read your
   Downloads (or Desktop, Documents) folder instead of asking again after every rebuild. The first time it
   opens, a guide walks through what to do in FL Studio and then in Flipbook, and the first project you open
   gets a short tour of the editor; both show once, and *Help ▸ Flipbook Guide* / *Tour the Editor* bring
   them back. It opens on **Projects**: your recent plans as covers (the hook as the preview
   last drew it, else a frame of the rendered video, which plays when you rest the pointer on it). **New
   project** (⌘N) takes an `.flp` and plans the scenes from the drop it finds: each instrument, loop and
   the drums from those bars. Four instruments are in the video; the rest of the ones in those bars come too, left out (click
   their eye to put one in). **Open…** (⌘O) takes a saved plan (`.json`);
   dropping either anywhere on the window or on the icon works too. Search (⌘F, Return opens the first
   match), sort by Recent or Name, arrow keys and Return to open, Delete to take one off the list,
   right-click for Show in Finder / Play the Video. A plan that moved asks you to find it. *File ▸ Open
   Recent* has the same list. **Projects** in the top bar (or ⇧⌘W) closes the plan and goes back there,
   asking to save first if it changed.
3. A new project first asks what kind of video and which bars (the drop it found, in a pink window over the
   playlist: drag it or its edges, play it with space), then opens the editor on the video planned from them;
   **Part of the song** (top of the sidebar) shows the whole playlist with a pink window over the bars
   (drag it or its edges, play it with space) and moves your scenes to the bars you pick, keeping every
   edit: a scene still on the planned bars follows the new plan, one you set stays put if it still fits,
   and anything timed in beats (aims, reactions, overlays) stays on the same music.
   - **Sidebar** (left): the project, **Look & settings**, **Part of the song**, then the video: the
     intro and the scenes in it, numbered, each with what you hear and how long (an icon says playlist,
     piano roll or sample). Scenes left out fold away under **Left out** at the bottom. The one you're on
     turns white with a pink edge. ↑ ↓ move through them, Delete removes a scene. Drag to reorder,
     **Add scene** at the bottom for a playlist, piano roll or sample scene, right-click to duplicate,
     delete, play or listen from there. Hover a scene for its eye to leave it out (or put it back). Hover
     any setting for what it does. Drag the hairlines between the columns to resize them.
   - **Top bar:** Projects, Listen (⌘L), the preview column (⌥⌘P) and **Make my video** (⌘R).
   - **Each scene:** title and credit, the part of the song (drag the pink window over a mini FL playlist,
     drag its edge for the length), then four tabs. **Picture:** what it shows (playlist, piano roll
     pattern or sample waveform; flat or camera look, tracks shown; a camera's angles or the whole
     playlist, a new angle every so many bars, how close, and its moves, each with its own window to drag); the playhead, bars on screen and room
     under the title fold under *Fine-tune* (a pink dot when one is changed), and *Sizes* and *Colours* give
     this scene its own title, credit and screen size and colour (the video's until changed). A piano roll follows the
     sounds you tick: each sound brings the pattern it plays in those bars, unticking it takes that pattern
     away, and moving the bars swaps in the pattern that plays there (**Show another pattern** stacks a
     second one under the first; in JSON, `"patterns": [5, 6]`). **Sound:** what it plays (full mix, or
     tick the exact sounds, grouped drums / melodies / loops / FX) and its **volume** (dB on top of the
     automatic level match: by perceived loudness (LUFS), the full beat at -19 and a single sound, an
     instrument, the drums or a sample, 2.5 LU under it). Each sound has a **▶** that plays it on its own
     from where it first comes in (the first one takes a few seconds to prepare, then they're instant;
     with mixer-track stems, a sound sharing an insert with others plays with them). Sounds that don't
     play in the scene's bars are greyed, with the bar they first play at on hover; ticking one moves the
     bars to where it first plays (the start of its 4-bar phrase). `fltut sounds <flp> [--stems DIR]`
     makes the same previews and prints them as JSON. **In & out:** build / drop / cut, silence, fade,
     carrying straight on from the scene before, drop FX and build-up FX; **Build-up** (*Over the scene
     before*) plays it over everything the scene before plays, with no gap. **Extras:** visualizers (the
     playlist's waveform box, its size and colour, and any number more of six kinds; see Visualizers below), the playlist's
     sakura (and its colour), reactions (memes with their sound) and overlays (GIFs, videos and drawn loops over the
     scene; see Overlays below). The whole scene as JSON is in the scene's ⋯ menu.
   - **Intro:** the hook, then tabs: **Words**, a table of its words (when each appears, the key word, the
     word the picture pops in on), then the key word's font and colour, the words' size and colour, and the picture and its size;
     **Voice**, the line (with play), its volume and effects, and the EQ folded under them; **Into the
     drop**, how many beats the beat fades in for before the drop; **Extras**, visualizers and overlays
     over the hook (until the drop unless you give it a length).
   - **Look & settings:** anything wrong first (missing samples), then the kind of video (see above), then the look (colour: six to pick from
     or any colour; style: Filled, Outline, Tint or Mono; hand-drawn wobble; the mascot; *Sizes*, folded:
     the title, credit, screen and waveform box for the whole video; *Colours*, folded: the hook, title,
     credit, screen, waveform box and sakura each in their own colour; *Audio files*, folded: each audio file on
     the playlist in its own colour), the sound (master chain, the silence
     between scenes, fades folded), the video file (where it saves, 30/60 fps, final or draft), the
     project's files (.flp, stems folder), and **Save as my defaults**: new projects start with this page's
     kind of video, look, sizes, colours, sound and video settings (*Forget my defaults* goes back to Flipbook's). The web app keeps
     its defaults in the browser.
   - **Preview** (the column on the right; ⌥⌘P hides it): the scene you're editing as it will look in the
     video, redrawn a moment after each change. Drag the line under it to move through the scene (bar and
     beat; the intro counts seconds up to the drop). **▶** plays it right there with sound: it makes a
     quick video of the scene (720p, 30 fps, a rougher boil, a lighter motion blur, the fastest encoder; the
     intro stops two bars after the drop) and plays it in the frame while the rest is still being drawn, once
     the drawing will stay ahead (usually under a second). It has its own line to scrub, even while it's still being drawn (a
     spot not drawn yet waits for it), and a mute button.
     Pressed again before it starts, it stops. A second after you stop editing, the clip of what you're
     looking at is made in the background (on two cores; any edit stops it), so ▶ usually starts at once.
     The clip is kept until you change the scene, so playing it again is instant; an edit puts the picture back. Behind the picture,
     `fltut stills` stays running and answers JSON requests on stdin (see `fltut/preview.py`); a plan with
     `"quick": true` renders the same way from the command line.
4. **Listen** (⌘L) mixes the whole soundtrack in a few seconds and plays it from the selected scene, with
   the scenes laid out under it to click through. **Make my video** (⌘R) saves the plan and renders the
   full video with a progress bar. The first time, it asks where to save the MP4; the plan remembers it,
   so later renders go to the same file. **Make Video As…** (⇧⌘R, or right-click Make my video) picks
   another place, and so does *Saves to* in Look & settings. ⌘S saves the plan.

The old Tk window is still there as `python3 -m fltut gui` if the Mac app can't be built.

**Your master chain on everything.** FL's split-mixer-track stems come off the inserts, before the
master's effects, so a drums-only section used to be the raw, peaky stems next to your mastered, clipped
full mix. The renderer now fits your master (how hard it drives into its clipper, and its ceiling) by
comparing the summed stems with `…_Master.wav`, and runs every soloed sound through it, like soloing it in
FL with the master on. The fit is cached until the project or exports change, and needs the split stems (a
plain export of the whole beat has nothing to fit against). Off for the whole plan with
`"master": false`, or per scene (Settings / a scene's Sound section in the app). It copies the clipping and
limiting, not EQ or stereo effects on the master.

Command line:

```bash
python3 -m fltut make ~/prod/wip/flower/flower.flp --credits "@yearofziova + @_sen0wya_" --loop-credit "@_sen0wya_"
python3 -m fltut info  project.flp          # what was read + planned scenes
python3 -m fltut plan  project.flp          # write the plan JSON only, edit it, then:
python3 -m fltut plan  project.flp --section 17-32   # instruments, loops and drums from bars 17-32 (the drop)
python3 -m fltut plan  project.flp --type buildup    # tutorial (default), buildup or showcase
python3 -m fltut render "project tutorial.json"
python3 -m fltut render plan.json --audio-only --out x.wav   # just the soundtrack
python3 -m fltut inspect project.flp --json               # what the Mac app offers as choices
python3 -m fltut song project.flp                         # the whole song as one .wav (the section picker plays it)
python3 -m fltut voice plan.json --out x.wav              # just the intro voice, through its effects
python3 -m fltut voice plan.json --spectrum               # its spectrum going into the EQ (JSON)
```

Plan JSON knobs per scene: `title`, `subtitle`, `start_bar`, `bars`, `audio` (`"mix"`, `"sample"`, or a list of
channel indexes), `tracks`, `visible_bars` (zoom), `flower`, `visualizer`, `enter` (`"cut"` or `"pop"`), `gap`,
`fade_out`, `skip`, `style` (`"cam"`, `"3d"`), `shot_bars`, `cam_zoom`, `cam_between`, `aims` (see below), `view_zoom`, `view_y`, `playhead`, `title_gap`, `ring_out`, `seamless`, `stack`,
`drop_fx`, `drop_fx_bar`, `gain_db` (the scene's volume on top of the automatic level match), `master` (false: skip the master chain),
`reactions` (`[{"name", "at", "beats", "enter", "db", "where", "rotate", "image", "sound", "size", "duck"}]`, see below; `"reaction": "name"` for one, a bar in),
`overlays` (`[{"src", "x", "y", "w", "at", "beats", "enter", "blend", "opacity", "rotate", "flip", "speed", "feather", "wobble", "seed", "bars", "off"}]`, see below; the visualizers are in it too); on the first scene `intro_overlays` (the same, over the hook), `hook_accent` (the key word, or a list of them; `[]` for none; unset: the word after "make"), `hook_images` (`[{"word", "path",
"size"}]`: a picture that pops in beside a word as it's sung), `intro_word_times` (seconds into the voice file
each word starts, when the automatic timing isn't exact; automatic timing listens to the line with the Mac's own on-device
dictation model, so each word appears when it's actually said and spoken words that aren't in the hook show nothing;
`python3 -m fltut words plan.json` prints what it heard), `intro_text`, `intro_voice`, `voice_db`, `hook_font`, `hook_color`; the pre-drop (the song before the first scene,
fading in under the hook): `pre_roll` (seconds of it), `drop_gap` (seconds from the end of the voice to the drop; without it,
just enough for the song to come in under the voice's tail), `pre_curve` (the fade's shape: 1 straight, under 1 loud early,
1.6 by default), `pre_db` (the level it starts from; none is silence), `pre_duck` (dB it dips under the voice). A pre-drop
longer than the voice and gap starts the song first and brings the voice in over it. And the voice effects (run in this
order): `voice_pitch` (semitones, decimals are cents) with `voice_pitch_tape` (true: the speed moves with it),
`voice_crush` (bitcrush 0..1), `voice_crush_on` (`"stutter"`: crush only the stutter hits), `voice_stutter` (how many
hits of the line's start play before it, on the beat; the first word glitches in on each), `voice_stutter_beats` (each
hit, in beats, any value: 0.25 is a 16th, 0.375 a dotted 16th), then `voice_eq`, the graph EQ's bands:
`[{"type": "lowcut"|"lowshelf"|"bell"|"highshelf"|"highcut", "hz", "db", "q", "on"}]` (cuts are 24 dB/oct; a cut's
q above 0.71 adds resonance). The app draws its curve with the same filters the render uses. Global: `fps`, `gap` (silent blank
between clips, default 0.4 s), `fade` (0.3 s), `fade_in`, `font`, `boil`, `master`, `x264_preset`, `crf`,
`workers` (how many processes draw the video: all but two cores, at most 8, by default; 1 draws in one process),
`peek_eye` (false: no peeking mascot), `peek_size` (Ziova's width, 300 px), `accent` (the video's colour, hex,
default `"#ff2d6f"`), `look` (`"filled"`, `"outline"`, `"tint"` or `"mono"`).

**Sizes**: `title_scale` (0.5 to 2), `credit_scale` (0.5 to 2), `screen_scale` (the playlist, piano roll or
waveform, 0.6 to 1.4), `box_scale` (the waveform box under it, 0.4 to 1.9) and `hook_scale` (the intro's words,
0.5 to 1.5). 1 is the usual size. Set at the top of the plan they size the whole video; a scene's own value wins
for that scene (`hook_scale` is read from the top or the first scene). The 3D look keeps its own layout.

**Colours**: `colors` gives a part of the page its own colour, `{"hook", "title", "credit", "screen", "box",
"flower": "#rrggbb"}` (`screen` is the playlist, piano roll or waveform with its playhead and what's playing;
`flower` the sakura by the title and the hook's). At the top of the plan it colours the whole video; a scene's own
`colors` wins for that scene. Unset, a part is in `accent`. Each part gets the deep shade and tints worked out from
its colour, as `accent` does; the hook's key word is a lighter tint of the hook's colour unless `hook_color` is
set. In the mono look a part with its own colour is drawn filled in it. A label, preset or visualizer overlay
takes `"color"` the same way (not your own files or the footage clips). `style.inked` draws each part in its colour.
`clip_colors` (top of the plan) colours clips by name, `{"<clip name>": "#rrggbb"}`: each audio file's clips in
its own colour, say, so the stems from one beat stand apart from another's. It holds in the flat and camera
playlists, up close too; unset, a clip is in the screen's colour (`views.clip_colours`).

**Speed**: the video is cut into 2-second parts that forked processes draw and encode at the same time, then
joined without re-encoding (`render._render_parallel`). Every frame depends only on its time, so a part can start
anywhere: the glacier tutorial (1:40 at 60 fps) renders in about 3 minutes on an M4 instead of 18. numpy is kept
on one thread (`fltut/__init__.py`), because Apple's Accelerate hangs in forked processes otherwise.

**The look**: your colours, #ff2d6f (your site's accent and your pfp) on white, with #d4134c for the
playhead and sounding notes, and your site's type (Geist: the intro hook at 720, the osunn wordmark's weight; every title
and credit after it at a regular 420). Everything boils like it's hand-drawn: every frame is redrawn 3 ways and cycled at 10 fps, with
dry-brush specks in the ink (`fltut/boil.py`, `"boil": false` in the plan turns it off). The hook's key
word, **BEATS**, is set in caps in Got Heroin (`~/Library/Fonts/Got_Heroin.ttf`) in a lighter pink and
boils harder and faster than the rest (`hook_font` / `hook_color` on the first scene; defaults in
`fltut/style.py`).

**Colour and style**: `accent` swaps the pink for any colour (the deep shade, the pale tint and the key word's
lighter tint are worked out from it), and `look` changes how the blocks (clips, notes, the waveform, the
visualizer) are drawn: **filled**, solid with what's in them cut out in white (the default); **outline**, just
their edges with what's in them drawn in the colour, and the hook outlined too; **tint**, pale blocks with what's in
them in the colour; **mono**, black ink with the colour only on what's playing (the playhead, the notes that sound,
the keys pressed) and on the key word, the petals and the overlays. `style.set_look` sets both for everything drawn;
`render.Ctx` calls it with the plan, so renders and the preview agree.

**The beat preview** lands like a drop: the hook plays, the beat fades in over 2 beats (`pre_roll`) and hits
full volume exactly on the first frame of the preview (`"enter": "drop"`), with the song's own drop FX
(stadium riser, car crash: `drop_fx`, lifted from the bar they land on in the song, `drop_fx_bar`) landing on
it too. It's filmed by a camera (`"style": "cam"`): close, angled shots, a new one every 2 bars
(`shot_bars`), whip and zoom slam into each, a punch on every kick and a tilt on every clap, timed from the
notes. The playhead sits at the very left (`"playhead": 0.03`), the title has room above the playlist
(`title_gap`), and the visualizer is the pink box with the white waveform under it. Angles are in
`fltut/camview.py`.

**Camera moves**: a camera scene shows either its usual **Angles** (a new one every so many bars, 0.5 to 16;
**How close**, 50 to 200%: `"cam_zoom"`, 0.5 to 2) or the **Whole playlist** (`"cam_between": "all"`): every
track and the scene's bars, straight on, the bars squeezed together the way FL zooms out, the playhead going
across. Its **Moves** zoom in on one pattern, or out to the whole playlist, for a while: drag a move's pink
window over the scene's bars to when it's on, as an overlay's. A move **whips** there (a quick cut at an angle,
like the camera's own) or **glides** (a smooth zoom, straight on, taking so many beats, centred on each edge of
its window), and **Closer** sets how close it gets on a pattern. On a pattern the camera follows the clip
just ahead of the playhead; a glide follows clips a bar or less apart as one, so it doesn't hop. For an album
transition, hold the whole playlist and add a glide in on each part. In JSON: `"aims": [{"track", "all"
(true: the whole playlist), "at" (beats from the scene's start), "beats" (8), "zoom" (1; 0.5 to 2), "glide"
(beats; 0 or unset: a whip), "bar", "off", "names"}]`.

The **flat** look has **Moves** too: it zooms straight in on a track for a while (twice as close at 100%,
**Closer** up to four times), whipping or gliding there the same way, and back out. It closes in on the
playhead, which stays where it was, with the track brought to the **Zoom height**. Up close the strips are drawn again
at that size, so notes and waveforms stay sharp instead of being blown up. **Names on the clips**
(`"names": true`) puts each clip's name in a strip along its top while it's in close, drawn like its notes
(cut out of the clip), the notes moved down out of the way; a name stays in view along a long clip and isn't
shown on one too short to hold it whole. At rest the flat look is just as it was (`fltut/zoomview.py`),
unless **How close** holds it in (`"view_zoom"`, 1 to 4): fewer tracks, bigger, round the playhead and the
**Zoom height** (`"view_y"`, 0 the top track's top edge to 1 the bottom one's bottom edge; the middle unset),
which stays put on the page, so the track there stays whole. Moves zoom in from there.
Audio clips show their waveform as FL does, mirrored and as tall as the clip, scaled to the clip's own loudest
so a quiet stem reads as plainly as a loud one, at any row size and up close (`views.clip_wave`).

**Drums into the final beat**: the drums scene ends on a drop the song builds into (its own risers,
transitions, crashes and rolls, found by name), and the final beat follows with `"seamless": true`: no gap,
no fade, the drums keep playing at the same level and the rest of the beat comes in. The build-up channels
are listed in the drums scene's `"ring_out"`; their tails ring on over the start of the final so the cut
lands like the drop.

**Reactions**: a meme and its sound effect on a scene, like a reaction to the sound that just came in
(each scene's **Reactions** in the app: pick one, drag its pink window on the scene's bars to when it's up (the song's bars, as in FL),
how it **Comes in**, its volume, where it sits and how it's turned; **Play** previews the sound). The sound is mixed in at -6 dBFS peak plus `db`, with the music dipping 3 dB under
it (`duck`); the picture pops in on it with an overshoot and a tilt, holds while it plays and pops out, boiling
on its own. `enter` `"slide"` slides it in from the nearest side of the frame and back out; `"cut"` has it just
there. `beats` holds it that long instead of the sound's length (dragging the window's end sets it). It goes under the FL picture (in the biggest empty space below it for as long as it's up, shrunk
to fit if that's tight), so it never covers the notes. Each one is a little different: a bit bigger or smaller, pushed toward the left or right,
higher or lower in the space, tilted its own way. `where` puts it in the middle, top, left or right instead, or `[x, y]`: its middle
just there, as fractions of the frame (**Where I put it** in the app, or drag it about on the preview). `size` is its
longer side in px (540 is the usual), just that instead of a little bigger or smaller its own way (**Size**, or drag its
corner on the preview). `rotate` turns it to that many degrees, clockwise,
instead of its own lean. `at` is in beats from the start of the scene's music (4 = bar 2). The library is
`fltut/assets/reactions/`: a `.wav` and a picture (`.png`, `.jpg`, `.webp`, `.gif`) with the same name; drop in a
pair to add one. `image` / `sound` on a reaction use your own file instead.

**Overlays**: your own GIFs, videos and pictures, labels, or a preset, laid over a scene where you put them (each scene's
**Overlays** tab, and the intro's). **Add a label or overlay** offers **Label** first: your own words in the titles'
type, boiling with the page, starting where the preview is, in one of three looks (plain pink, white on a pink
box, dark) and any colour, any number of lines (a long one fills its line and wraps on its own, as in a text
box), centred or to the left or right, sized by dragging its corner and made wider or narrower by dragging its
side or with **Width** (`{"src": "label", "text", "style": "plain" | "box" | "ink", "align": "center" | "left" | "right", "size", "width"}`, size 1 = the titles' size; width: how far its lines run, a fraction of the frame's width, 0.63 when unset; no `w`). Then the presets, drawn in the page's pink and boiling like
it: **Sakura** (the dithered flower, spinning), **Falling petals**, **Sparkles**, **Hearts** and **Music notes**
(drifting up), **Confetti**, **Circle it**, **Arrow** and **Underline** (they draw themselves on, for pointing at a
part of the FL picture), **Burst** (lines that pop out on every beat) and **Record** (a spinning vinyl); the three
blossom clips from `fltut/assets/footage` (**Pink blossoms**, **White blossoms**, **Sakura branch**, in the page's
grade, across the top with their edges melting into the page); and **Your own GIF, video or picture…**
(`.gif .webp .png .apng .jpg`, `.mp4 .mov .m4v .webm`; a `.webm` or `.mov` keeps its see-through parts).
Pick one in the list to set it up: where its middle goes and its size (or drag it about on the preview, and drag
the pink square at its corner to size it; it snaps to the middle), when it's up (**When**: the scene's bars as a
small FL playlist with the overlay's stretch in a pink window; drag it, or its edges to when it comes in and goes,
snapping to beats; its right edge at the scene's end keeps it up to the end; bars are the song's, as in FL; over
the hook it's seconds in and until the drop or a number of beats), how it comes in and goes (pop, fade, slide in from the
nearest side, cut), blend (multiply: white goes see-through; screen: black does), opacity, turn, mirror, speed,
soft edges, **Boil with the page** for your own files (drawn under the page's wobble), **Shuffle** for the
presets made of many little things, the eye to leave one out. Clicking one on the preview picks it. They're drawn
over the page after its boil (under the peeking mascot and the reactions) and fade out with the scene. Videos are
decoded once into `~/.cache/fltut/overlays` (their first 12 seconds, looped, at most 30 fps and 720 px; the cache
keeps under 4 GB). See `fltut/overlays.py`.

**Visualizers**: drawings that move with the scene's music (not the reactions' sounds), in the page's colour and
look, boiling with the page. Each scene's **Extras** tab has them first: the playlist's **Waveform box** under it,
dropping in with the scene, then **Add a visualizer**, as many as you like, of six kinds: **Waveform box** (the
same box, anywhere), **Bars** (the spectrum, lows on the left), **Mirrored bars** (both ways from a middle line,
lows in the middle), **Waveform line** (the wave itself, like a scope), **Ring** (bars round a circle that swells
on the kick) and **Blocks** (columns of squares that light up). They're overlays (`"src": "viz_bars"`...), so they're
placed, sized, timed, turned and dragged about the same way; on top, their **Kind** and how many **Bars**
(columns for the blocks, `"bars"`). A new one goes over the title, else under the playlist, wherever another
isn't. See `fltut/visualizers.py`.

**The peeking mascot, Ziova**: the eye from your logo (yearofziova's `eye-lids-2` over `eye-iris-3`, in
`fltut/assets/eye/`) is a watermark that turns up now and then (every 11 to 19 seconds): it peeks in from an edge, blinks (the site's blink), bobs and boils. It
comes in already looking at what's playing (the notes, the playlist, the hook), darts its pupil from spot to spot
on it, sometimes looks at you, looks at you before it goes, glances the way out and slides out, then peeks in
somewhere else. Before drawing, each peek's spot is checked against
what the video shows for that whole stretch, so it only goes where nothing is drawn. It stays out of the lower
right and the bottom, where Shorts/Reels/TikTok put their buttons and caption (`fltut/mascot.py`).
In Settings > Video > Mascot, **Your own** swaps Ziova for your own picture or GIF (`.png .gif .webp .apng
.jpg`; a PNG with a see-through background looks best, and see-through margins are trimmed), for all your
projects: Flipbook keeps a copy in `~/Library/Application Support/Flipbook/Mascot/`, so moving the original
changes nothing (outside the app, put one picture there). It peeks, bobs, leans and boils the same way, a GIF
plays, and it squishes a little where Ziova blinks; only Ziova has a pupil to follow what's playing. It's
sized to cover as much of the page as Ziova at the same size. Whether it peeks and its size stay per project.

**The spinning flower** is your own sakura (`fltut/assets/sakura.png`), sized, placed and spun
(~99°/s clockwise) to match the reference. Replace the file to change it.

**Audio clips and samples play like FL**: each channel's time-stretch length and pitch knob are read from
the project, so transitions, tags and loops that FL stretches to the project tempo land exactly where FL puts
them. A clip cut from the middle of a stretched sample starts where FL's does: its offset is in the sample's own
time, stretched with it (`audio.clip_start`). Scene windows start on phrase boundaries; "final beat!" starts on the hardest drop and lands exactly
on the bar where the drum clip's loop would restart.

**Intro voice lines** live in `fltut/voices/`. The hook text picks the file whose name ends with it
(`miku how to make beats like.mp3` → "how to make beats like"). Drop in another mp3 to add a hook.

Needs Python 3.10+ with `numpy` and `Pillow`, plus `ffmpeg` (`brew install ffmpeg`). Tested on FL Studio 2026
(26.1.x) projects.
