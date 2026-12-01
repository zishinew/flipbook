"""Small Tk front-end: pick the .flp, tweak titles, render."""
from __future__ import annotations

import os
import queue
import subprocess
import sys
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from . import audio as A
from . import flp
from . import plan as planmod
from .__main__ import default_out, load_settings, save_settings

KIND_LABEL = {"playlist": "playlist", "pianoroll": "piano roll", "waveform": "sample"}


class App:
    def __init__(self, root: tk.Tk, project: str | None):
        self.root = root
        self.q: queue.Queue = queue.Queue()
        self.plan = None
        self.plan_path = None          # set when a saved plan was opened: render saves back to it
        self.rows = []
        self.busy = False
        st = load_settings()
        root.title("FLP → Tutorial Video")
        root.geometry("820x900")
        root.configure(bg="#fcfcfc")
        style = ttk.Style()
        try:
            style.theme_use("aqua" if sys.platform == "darwin" else "clam")
        except tk.TclError:
            pass

        pad = {"padx": 10, "pady": 4}
        top = ttk.Frame(root)
        top.pack(fill="x", **pad)
        self.v_proj = tk.StringVar(value=project or "")
        self.v_stems = tk.StringVar()
        self.v_hook = tk.StringVar(value=st["hook"])
        self.v_credits = tk.StringVar(value=st["credits"])
        self.v_loop = tk.StringVar(value=st["loop_credit"])
        self.v_fps = tk.IntVar(value=int(st.get("fps", 60)))
        self.v_gap = tk.DoubleVar(value=float(st.get("gap", 0.4)))
        self.v_accent = tk.StringVar()
        self.v_pic = tk.StringVar()
        self.v_pic_word = tk.StringVar()

        def row(r, label, var, browse=None, hint=None, choices=None):
            ttk.Label(top, text=label).grid(row=r, column=0, sticky="w", pady=3)
            if choices is not None:
                ttk.Combobox(top, textvariable=var, values=choices, width=56).grid(row=r, column=1, sticky="we", pady=3)
            else:
                ttk.Entry(top, textvariable=var, width=58).grid(row=r, column=1, sticky="we", pady=3)
            if browse:
                ttk.Button(top, text="Browse…", command=browse).grid(row=r, column=2, padx=4)
            if hint:
                ttk.Label(top, text=hint, foreground="#888").grid(row=r + 1, column=1, sticky="w")

        row(0, "FL project (.flp)", self.v_proj, self.pick_project)
        row(1, "Stems folder", self.v_stems, self.pick_stems,
            "optional · FL: File ▸ Export ▸ WAV, tick “Split mixer tracks” (auto-found next to the .flp or in a 'stems' folder)")
        row(3, "Hook text", self.v_hook, choices=list(A.voice_lines().keys()))
        row(4, "Credits", self.v_credits, hint="shown under “beat preview” and “final beat!”, e.g. @you + @collab")
        row(6, "Loop credit", self.v_loop, hint="shown as “original loop by …” when the project has the original sample")
        row(8, "Key words", self.v_accent,
            hint="hook words in their own font, colour and stronger boil, commas between (blank: the word after “make”)")
        row(10, "Hook picture", self.v_pic, self.pick_pic, hint="optional transparent png that pops in on a word")
        row(12, "  …on the word", self.v_pic_word)
        fr = ttk.Frame(top)
        fr.grid(row=14, column=1, sticky="w", pady=4)
        ttk.Label(fr, text="Frame rate").pack(side="left")
        ttk.Radiobutton(fr, text="60", variable=self.v_fps, value=60).pack(side="left", padx=6)
        ttk.Radiobutton(fr, text="30 (faster render)", variable=self.v_fps, value=30).pack(side="left")
        ttk.Label(fr, text="     Gap between clips (s)").pack(side="left")
        ttk.Spinbox(fr, from_=0.0, to=2.0, increment=0.05, textvariable=self.v_gap, width=5).pack(side="left", padx=4)
        top.columnconfigure(1, weight=1)

        bar = ttk.Frame(root)
        bar.pack(fill="x", **pad)
        ttk.Button(bar, text="1 · Read project & build scenes", command=self.build).pack(side="left")
        ttk.Button(bar, text="or Open plan…", command=self.open_plan).pack(side="left", padx=(6, 0))
        self.render_btn = ttk.Button(bar, text="2 · Render video", command=self.render, state="disabled")
        self.render_btn.pack(side="left", padx=8)
        self.open_btn = ttk.Button(bar, text="Show video", command=self.reveal, state="disabled")
        self.open_btn.pack(side="left")

        self.v_plan_label = tk.StringVar(value="")
        ttk.Label(root, textvariable=self.v_plan_label, foreground="#888").pack(anchor="w", padx=10)
        ttk.Label(root, text="Scenes  (edit titles; use “ / ” for a line break; bars are FL Studio's numbers)").pack(
            anchor="w", padx=10)
        holder = ttk.Frame(root)
        holder.pack(fill="both", expand=True, padx=10)
        self.canvas = tk.Canvas(holder, height=300, highlightthickness=0, bg="#fcfcfc")
        sb = ttk.Scrollbar(holder, orient="vertical", command=self.canvas.yview)
        self.scenes = ttk.Frame(self.canvas)
        self.scenes.bind("<Configure>", lambda e: self.canvas.configure(scrollregion=self.canvas.bbox("all")))
        self.canvas.create_window((0, 0), window=self.scenes, anchor="nw")
        self.canvas.configure(yscrollcommand=sb.set)
        self.canvas.pack(side="left", fill="both", expand=True)
        sb.pack(side="right", fill="y")

        self.prog = ttk.Progressbar(root, mode="determinate", maximum=1.0)
        self.prog.pack(fill="x", padx=10, pady=6)
        self.log = tk.Text(root, height=9, bg="#f4f4f4", relief="flat", font=("Menlo", 11))
        self.log.pack(fill="both", padx=10, pady=(0, 10))
        self.out_path = None
        root.after(100, self.poll)
        if project and project.lower().endswith(".json"):
            root.after(200, lambda: self.open_plan(project))
        elif project:
            root.after(200, self.build)

    # ---------------------------------------------------------------- utils
    def say(self, *msg):
        self.q.put(("log", " ".join(str(m) for m in msg)))

    def poll(self):
        try:
            while True:
                kind, val = self.q.get_nowait()
                if kind == "log":
                    self.log.insert("end", val + "\n")
                    self.log.see("end")
                elif kind == "prog":
                    self.prog["value"] = val
                elif kind == "done":
                    self.busy = False
                    self.render_btn["state"] = "normal"
                    if val:
                        self.out_path = val
                        self.open_btn["state"] = "normal"
                        self.reveal()
                elif kind == "error":
                    self.busy = False
                    self.render_btn["state"] = "normal"
                    messagebox.showerror("Render failed", val)
        except queue.Empty:
            pass
        self.root.after(100, self.poll)

    def pick_project(self):
        p = filedialog.askopenfilename(filetypes=[("FL Studio project", "*.flp")],
                                       initialdir=os.path.expanduser("~/prod/wip") if os.path.isdir(
                                           os.path.expanduser("~/prod/wip")) else None)
        if p:
            self.v_proj.set(p)
            self.build()

    def pick_pic(self):
        p = filedialog.askopenfilename(filetypes=[("Image", "*.png *.webp *.gif *.jpg *.jpeg")])
        if p:
            self.v_pic.set(p)

    def pick_stems(self):
        d = filedialog.askdirectory()
        if d:
            self.v_stems.set(d)

    # ---------------------------------------------------------------- plan
    def build(self):
        path = self.v_proj.get().strip()
        if not path or not os.path.exists(path):
            messagebox.showwarning("No project", "Pick an .flp file first.")
            return
        try:
            proj = flp.load(path)
        except Exception as e:      # noqa: BLE001
            messagebox.showerror("Could not read project", str(e))
            return
        self.plan = planmod.make_plan(proj, hook=self.v_hook.get(), credits=self.v_credits.get(),
                                      loop_credit=self.v_loop.get(), fps=self.v_fps.get(),
                                      stem_dir=self.v_stems.get().strip() or None, gap=self.v_gap.get())
        self.plan_path = None
        self.v_plan_label.set("new plan from the project (saved next to it when you render)")
        v = A.find_voice(self.v_hook.get())
        self.say(f"intro voice: {os.path.basename(v)}" if v else
                 f"no voice line matches “{self.v_hook.get()}” - the intro will be silent "
                 "(drop an mp3 named like the hook into fltut/voices)")
        if self.plan.get("missing_samples"):
            self.say("missing samples, sections left out: " + ", ".join(self.plan["missing_samples"]))
        self.say(flp.describe(proj).split("\n")[0])
        stems = self.v_stems.get().strip() or None
        files = A.find_stem_files(proj, stems)
        if files:
            m, master = A.match_stems(proj, files)
            self.say(f"stems: {len(files)} files → {len(m)} channels matched" + (", master found" if master else ""))
        else:
            plugins = [c.name for c in proj.channels.values() if c.kind == "plugin"]
            if plugins:
                self.say("no stems found: samples/loops render from your files, but plugin channels "
                         f"({', '.join(plugins[:4])}{'…' if len(plugins) > 4 else ''}) get a placeholder synth. "
                         "Export stems from FL for the real sound.")
        self.fill_scenes()

    def open_plan(self, path: str | None = None):
        """Open a saved plan (the .json written next to every render, or one edited by hand) and
        edit it here, keeping everything the scene list doesn't show."""
        path = path or filedialog.askopenfilename(filetypes=[("Tutorial plan", "*.json")])
        if not path:
            return
        try:
            pl = planmod.load(path)
        except (OSError, ValueError) as e:
            messagebox.showerror("Could not open plan", str(e))
            return
        if not pl.get("scenes") or not pl.get("project"):
            messagebox.showerror("Could not open plan", "That file isn't a tutorial plan.")
            return
        self.plan, self.plan_path = pl, path
        self.v_proj.set(pl["project"])
        self.v_stems.set(pl.get("stems") or "")
        self.v_fps.set(int(pl.get("fps", 60)))
        self.v_gap.set(float(pl.get("gap", 0.4)))
        first = pl["scenes"][0]
        if first.get("intro_text"):
            self.v_hook.set(first["intro_text"])
        credit = next((s.get("subtitle") for s in pl["scenes"]
                       if s["kind"] == "playlist" and s.get("audio") == "mix" and s.get("subtitle")), None)
        if credit:
            self.v_credits.set(credit)
        acc = first.get("hook_accent") or ""
        self.v_accent.set(", ".join(acc) if isinstance(acc, list) else acc)
        pics = first.get("hook_images") or []
        self.v_pic.set(pics[0].get("path", "") if pics else "")
        self.v_pic_word.set(pics[0].get("word", "") if pics else "")
        self.v_plan_label.set(f"plan: {path}  (render saves your changes back to it)")
        self.say(f"opened {os.path.basename(path)}: {len(pl['scenes'])} scenes")
        self.fill_scenes()

    def fill_scenes(self):
        for w in self.scenes.winfo_children():
            w.destroy()
        self.rows = []
        hdr = ["use", "title", "starts at bar", "bars", "view"]
        for c, h in enumerate(hdr):
            ttk.Label(self.scenes, text=h, foreground="#888").grid(row=0, column=c, sticky="w", padx=4)
        for i, s in enumerate(self.plan["scenes"]):
            use = tk.BooleanVar(value=not s.get("skip"))
            title = tk.StringVar(value=s["title"].replace("\n", " / "))
            bars = tk.IntVar(value=int(s["bars"]))
            has_start = "start_bar" in s
            start = tk.StringVar(value=f"{float(s['start_bar']) + 1:g}" if has_start else "")
            ttk.Checkbutton(self.scenes, variable=use).grid(row=i + 1, column=0, padx=4)
            ttk.Entry(self.scenes, textvariable=title, width=46).grid(row=i + 1, column=1, sticky="we", padx=4, pady=2)
            sp = ttk.Spinbox(self.scenes, from_=1, to=999, textvariable=start, width=5)
            sp.grid(row=i + 1, column=2, padx=4)
            if not has_start:          # a sample scene plays from the sample's start
                sp.state(["disabled"])
            ttk.Spinbox(self.scenes, from_=1, to=64, textvariable=bars, width=4).grid(row=i + 1, column=3, padx=4)
            ttk.Label(self.scenes, text=KIND_LABEL.get(s["kind"], s["kind"])).grid(row=i + 1, column=4, sticky="w")
            self.rows.append((use, title, bars, start if has_start else None))
        self.render_btn["state"] = "normal"

    def collect(self) -> dict:
        pl = dict(self.plan)
        scenes = []
        for s, (use, title, bars, start) in zip(self.plan["scenes"], self.rows):
            s = dict(s)
            if use.get():
                s.pop("skip", None)
            else:
                s["skip"] = True
            s["title"] = title.get().replace(" / ", "\n")
            s["bars"] = max(1, int(bars.get()))
            if start is not None:
                try:
                    fl_bar = float(start.get())
                    s["start_bar"] = int(fl_bar - 1) if fl_bar.is_integer() else fl_bar - 1
                except ValueError:
                    pass                                                # left as it was
            if s["kind"] == "playlist" and s.get("audio") == "mix":      # preview + final carry credits
                s["subtitle"] = self.v_credits.get()
            if s.get("intro_text") is not None:
                hook = self.v_hook.get()
                if hook != s["intro_text"] or not s.get("intro_voice"):
                    s["intro_voice"] = A.find_voice(hook)
                    s.pop("intro_word_times", None)                     # hand-set timings were for the old line
                s["intro_text"] = hook
                acc = [w.strip() for w in self.v_accent.get().split(",") if w.strip()]
                if acc:
                    s["hook_accent"] = acc[0] if len(acc) == 1 else acc
                else:
                    s.pop("hook_accent", None)
                pic, word = self.v_pic.get().strip(), self.v_pic_word.get().strip()
                if pic and word:
                    old = (s.get("hook_images") or [{}])[0]
                    s["hook_images"] = [{"word": word, "path": pic, "size": int(old.get("size", 260))}]
                else:
                    s.pop("hook_images", None)
            scenes.append(s)
        pl["scenes"] = scenes
        pl["fps"] = self.v_fps.get()
        pl["gap"] = float(self.v_gap.get())
        if self.v_stems.get().strip():
            pl["stems"] = self.v_stems.get().strip()
        return pl

    # ---------------------------------------------------------------- render
    def render(self):
        if self.busy or not self.plan:
            return
        pl = self.collect()
        save_settings({"hook": self.v_hook.get(), "credits": self.v_credits.get(),
                       "loop_credit": self.v_loop.get(), "fps": self.v_fps.get(), "gap": float(self.v_gap.get())})
        if self.plan_path:                     # an opened plan: save the edits back, video next to it
            planmod.save(pl, self.plan_path)
            out = os.path.splitext(self.plan_path)[0] + ".mp4"
        else:
            out = default_out(pl["project"])
            planmod.save(pl, os.path.splitext(out)[0] + ".json")
        self.plan = pl
        self.busy = True
        self.render_btn["state"] = "disabled"
        self.prog["value"] = 0

        def work():
            from .render import render
            try:
                render(pl, out, log=self.say, progress=lambda f: self.q.put(("prog", f)))
                self.q.put(("done", out))
            except Exception as e:     # noqa: BLE001
                self.say("error:", e)
                self.q.put(("error", str(e)))

        threading.Thread(target=work, daemon=True).start()

    def reveal(self):
        if self.out_path and os.path.exists(self.out_path):
            if sys.platform == "darwin":
                subprocess.run(["open", "-R", self.out_path])
            elif sys.platform.startswith("win"):
                subprocess.run(["explorer", "/select,", self.out_path])


def run(project: str | None = None):
    root = tk.Tk()
    App(root, project)
    root.lift()
    root.attributes("-topmost", True)
    root.after(600, lambda: root.attributes("-topmost", False))
    root.mainloop()
