import AppKit
import AVFoundation
import SwiftUI
import UniformTypeIdentifiers

/// one of fltut/overlays.py's presets, and where it starts out (keep in step with PRESETS there)
struct OverlayPreset: Identifiable {
    let name: String
    let label: String
    let symbol: String
    var w: Double
    var x: Double
    var y: Double
    /// height / width
    var aspect: Double
    var blend = "normal"
    var enter = "pop"
    var feather = 0.0
    var clip = false
    /// made of many little things placed at random: "Shuffle" places them again
    var particles = false
    /// a visualizer (fltut/visualizers.py): drawn from the music
    var viz = false
    /// a visualizer's bars by default, and how many it can have (0: none to set)
    var count = 0
    var counts: ClosedRange<Double> = 2...128
    var id: String { name }

    static let all: [OverlayPreset] = [
        .init(name: "label", label: "Label", symbol: "textformat", w: 0.3, x: 0.5, y: 0.72, aspect: 0.3),
        .init(name: "sakura", label: "Sakura", symbol: "camera.macro", w: 0.3, x: 0.8, y: 0.14, aspect: 1),
        .init(name: "petals", label: "Falling petals", symbol: "leaf", w: 1, x: 0.5, y: 0.5, aspect: 16 / 9, enter: "fade", particles: true),
        .init(name: "sparkles", label: "Sparkles", symbol: "sparkles", w: 0.5, x: 0.5, y: 0.3, aspect: 1, particles: true),
        .init(name: "hearts", label: "Hearts", symbol: "heart.fill", w: 0.28, x: 0.78, y: 0.7, aspect: 1.5, particles: true),
        .init(name: "notes", label: "Music notes", symbol: "music.note", w: 0.28, x: 0.22, y: 0.7, aspect: 1.5, particles: true),
        .init(name: "confetti", label: "Confetti", symbol: "party.popper", w: 1, x: 0.5, y: 0.5, aspect: 16 / 9, enter: "fade", particles: true),
        .init(name: "circle", label: "Circle it", symbol: "circle", w: 0.55, x: 0.5, y: 0.45, aspect: 0.62, enter: "fade"),
        .init(name: "arrow", label: "Arrow", symbol: "arrow.up.right", w: 0.34, x: 0.3, y: 0.62, aspect: 0.5, enter: "fade"),
        .init(name: "underline", label: "Underline", symbol: "underline", w: 0.55, x: 0.5, y: 0.56, aspect: 0.2, enter: "fade"),
        .init(name: "burst", label: "Burst", symbol: "rays", w: 0.5, x: 0.5, y: 0.45, aspect: 1, enter: "cut"),
        .init(name: "vinyl", label: "Record", symbol: "record.circle", w: 0.26, x: 0.8, y: 0.84, aspect: 1),
        .init(name: "blossoms", label: "Pink blossoms", symbol: "film", w: 1.2, x: 0.5, y: 0.13, aspect: 406.0 / 720,
              blend: "multiply", enter: "fade", feather: 0.3, clip: true),
        .init(name: "white_blossoms", label: "White blossoms", symbol: "film", w: 1.2, x: 0.5, y: 0.13, aspect: 406.0 / 720,
              blend: "multiply", enter: "fade", feather: 0.3, clip: true),
        .init(name: "sakura_clip", label: "Sakura branch", symbol: "film", w: 1.2, x: 0.5, y: 0.13, aspect: 406.0 / 720,
              blend: "multiply", enter: "fade", feather: 0.3, clip: true),
        .init(name: "viz_wave", label: "Waveform box", symbol: "waveform", w: 560.0 / 1080, x: 0.5, y: 0.17, aspect: 170.0 / 560,
              enter: "fade", viz: true),
        .init(name: "viz_bars", label: "Bars", symbol: "chart.bar.fill", w: 0.62, x: 0.5, y: 0.17, aspect: 0.4,
              enter: "fade", viz: true, count: 24, counts: 4...96),
        .init(name: "viz_mirror", label: "Mirrored bars", symbol: "align.vertical.center.fill", w: 0.72, x: 0.5, y: 0.17, aspect: 0.32,
              enter: "fade", viz: true, count: 32, counts: 6...128),
        .init(name: "viz_line", label: "Waveform line", symbol: "waveform.path", w: 0.72, x: 0.5, y: 0.17, aspect: 0.26,
              enter: "fade", viz: true),
        .init(name: "viz_ring", label: "Ring", symbol: "sun.max", w: 0.34, x: 0.5, y: 0.16, aspect: 1,
              viz: true, count: 48, counts: 12...128),
        .init(name: "viz_blocks", label: "Blocks", symbol: "square.grid.3x3.fill", w: 0.46, x: 0.5, y: 0.17, aspect: 0.6,
              enter: "fade", viz: true, count: 12, counts: 3...32),
    ]

    static func named(_ src: String) -> OverlayPreset? { all.first { $0.name == src } }

    /// where your own file starts out
    static let file = OverlayPreset(name: "", label: "", symbol: "photo", w: 0.5, x: 0.5, y: 0.5, aspect: 1)
}

extension Dictionary where Key == String, Value == JSON {
    /// an overlay's preset (or the defaults for a file of your own)
    var overlayBase: OverlayPreset { OverlayPreset.named(str("src") ?? "") ?? .file }

    var overlayTitle: String {
        let src = str("src") ?? ""
        if src == "label" {
            let t = (str("text") ?? "").split(separator: "\n").joined(separator: " ")
            return t.isEmpty ? "Label" : "\u{201C}\(t)\u{201D}"
        }
        return OverlayPreset.named(src)?.label ?? (src as NSString).lastPathComponent
    }

    var isLabel: Bool { str("src") == "label" }
}

/// a scene's (or the hook's) overlays, read from and written to the plan
struct OverlayList {
    let d: Binding<Dict>
    let key: String

    var items: [Dict] {
        d.wrappedValue[key]?.array?.compactMap { $0.object ?? $0.string.map { ["src": .string($0)] } } ?? []
    }

    func store(_ list: [Dict]) {
        if list.isEmpty { d.wrappedValue.removeValue(forKey: key) } else { d.wrappedValue[key] = .array(list.map { .object($0) }) }
    }

    /// the scene's start in the song, in beats: times show in the song's bars, like FL's playlist
    var zero: Double { (d.wrappedValue.num("start_bar") ?? 0) * 4 }
    /// how long the scene is, in bars
    var bars: Double { max(0.25, d.wrappedValue.num("bars") ?? 8) }
    /// it plays a stretch of the song (not a sample on its own)
    var placed: Bool { d.wrappedValue.num("start_bar") != nil }

    func update(_ i: Int, _ f: (inout Dict) -> Void) {
        var list = items
        guard list.indices.contains(i) else { return }
        f(&list[i])
        store(list)
    }
}

func round4(_ v: Double) -> Double { (v * 10000).rounded() / 10000 }
/// to a tenth of a percent: what dragging on the preview can place
func round3(_ v: Double) -> Double { (v * 1000).rounded() / 1000 }

// MARK: the tab

/// GIFs, videos and the presets over a scene (or the hook): pick one to set where it goes and when;
/// drag it about on the preview. The visualizers are in the same list, shown in their own section
struct OverlaysSection: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>
    /// "overlays", or "intro_overlays" on the hook
    let key: String
    /// what the preview calls it: "intro" or the scene's id
    let target: String
    var hook = false
    /// the visualizers (true) or everything else
    var viz = false
    private let stills = Stills.shared

    var body: some View {
        let list = OverlayList(d: d, key: key)
        let items = Array(list.items.enumerated()).filter { $0.element.overlayBase.viz == viz }
        EditorSection(title: "") {
            if items.isEmpty {
                Text(viz ? "Bars, rings and waves that move with the music. Add as many as you like, then drag them about on the preview."
                     : hook ? "Labels, GIFs, videos and drawn loops over the hook. Add one, then drag it about on the preview."
                     : "Labels, GIFs, videos and drawn loops over this scene, like the sakura. Add one, then drag it about on the preview.")
                    .font(Theme.font(12)).foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            VStack(alignment: .leading, spacing: 0) {
                ForEach(items, id: \.offset) { i, o in
                    OverlayRow(list: list, i: i, o: o, target: target, hook: hook)
                    Rectangle().fill(Theme.hair).frame(height: 1)
                }
            }
            .animation(Motion.snappy, value: stills.picked[target])
            AddOverlayMenu(empty: items.isEmpty, viz: viz) { add(list, $0) }
                .padding(.top, items.isEmpty ? 0 : 4)
        }
    }

    private func add(_ list: OverlayList, _ src: String) {
        let base = OverlayPreset.named(src) ?? .file
        var all = list.items
        var o: Dict = ["src": .string(src), "x": .number(base.x), "y": .number(base.y), "w": .number(base.w)]
        if src == "label" {                                    // (as wide as its words: no "w")
            o = ["src": .string(src), "text": .string("your words"), "x": .number(base.x), "y": .number(base.y)]
            // where you're looking: the clip where it is, else where you moved the picture to, else the
            // scene's start (not the picture's own moment in the middle: a label there missed the start)
            let pp = PanePlayer.shared
            let now = pp.showing && pp.target == target ? pp.time : Stills.shared.chosen[target]
            if !hook, let at = now, let beat = studio.info?.beatSeconds, beat > 0 {
                let b = (at / beat * 4 + 1e-6).rounded(.down) / 4      // to the 16th (up by then)
                if b > 0 { o["at"] = .number(b) }
            }
        }
        if OverlayPreset.named(src) == nil, let n = all.last?.num("x"), all.last?.overlayBase.name == "" {
            o["x"] = .number(round4(min(0.8, n + 0.08)))           // (a second file doesn't land exactly on the first)
        }
        if base.viz {
            let s = d.wrappedValue
            o["y"] = .number(vizSpot(all, base, under: !hook && (s.str("kind") ?? "playlist") == "playlist" && s.flag("visualizer") == true))
        }
        all.append(o)
        list.store(all)
        withAnimation(Motion.snappy) { stills.picked[target] = all.count - 1 }
    }
}

/// where a new visualizer goes: its own spot over the title, else under the playlist, unless another
/// visualizer (or the waveform box under the playlist: under) is there; else just under the last one
func vizSpot(_ items: [Dict], _ base: OverlayPreset, under: Bool) -> Double {
    func tall(_ w: Double, _ p: OverlayPreset) -> Double { w * p.aspect * 1080 / 1920 }
    let h = tall(base.w, base)
    var boxes: [(x: Double, y: Double, w: Double, h: Double)] = items.compactMap { o in
        let p = o.overlayBase
        guard p.viz, o.flag("off") != true else { return nil }
        let w = o.num("w") ?? p.w
        return (o.num("x") ?? p.x, o.num("y") ?? p.y, w, tall(w, p))
    }
    let lastY = boxes.last?.y ?? base.y
    if under { boxes.append((0.5, 0.85, 560.0 / 1080, 170.0 / 1920)) }
    let free = { (y: Double) in boxes.allSatisfy { abs($0.y - y) >= ($0.h + h) / 2 || abs($0.x - base.x) >= ($0.w + base.w) / 2 } }
    for y in [base.y, 0.86] where free(y) { return y }
    return round4(min(0.95, lastY + 0.04))
}

/// "Add an overlay": the presets, the clips, and a file of your own. viz: "Add a visualizer": the kinds
struct AddOverlayMenu: View {
    var empty: Bool
    var viz = false
    let add: (String) -> Void

    var body: some View {
        Menu {
            if viz {
                ForEach(OverlayPreset.all.filter(\.viz)) { p in
                    Button { add(p.name) } label: { Label(p.label, systemImage: p.symbol) }
                }
            } else {
                Button { add("label") } label: { Label("Label", systemImage: "textformat") }
                Section("Drawn in the pink") {
                    ForEach(OverlayPreset.all.filter { !$0.clip && !$0.viz && $0.name != "label" }) { p in
                        Button { add(p.name) } label: { Label(p.label, systemImage: p.symbol) }
                    }
                }
                Section("Clips") {
                    ForEach(OverlayPreset.all.filter(\.clip)) { p in
                        Button { add(p.name) } label: { Label(p.label, systemImage: p.symbol) }
                    }
                }
                Divider()
                Button { if let p = chooseOverlayFile() { add(p) } } label: {
                    Label("Your own GIF, video or picture…", systemImage: "folder")
                }
            }
        } label: {
            Label(empty ? (viz ? "Add a visualizer" : "Add a label or overlay") : "Add another", systemImage: "plus")
        }
        .menuStyle(.borderlessButton).fixedSize().font(Theme.font(13))
    }
}

func chooseOverlayFile() -> String? {
    let p = NSOpenPanel()
    var types: [UTType] = [.gif, .png, .jpeg, .webP, .image, .movie, .mpeg4Movie, .quickTimeMovie]
    if let webm = UTType(filenameExtension: "webm") { types.append(webm) }
    p.allowedContentTypes = types
    p.message = "A GIF, a video (.mp4 .mov .webm) or a picture. A .webm or .mov keeps its see-through parts."
    return p.runModal() == .OK ? p.url?.path : nil
}

/// one overlay: a line with its name and when it's up; picked, everything about it
private struct OverlayRow: View {
    @Environment(Studio.self) private var studio
    let list: OverlayList
    let i: Int
    let o: Dict
    let target: String
    let hook: Bool
    @State private var hover = false
    private let stills = Stills.shared

    var body: some View {
        let picked = stills.picked[target] == i
        let off = o.flag("off") == true
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 12) {
                OverlayThumb(src: o.str("src") ?? "")
                    .opacity(off ? 0.4 : 1)
                VStack(alignment: .leading, spacing: 3) {
                    Text(o.overlayTitle).font(Theme.font(13, .medium)).foregroundStyle(off ? Theme.faint : Theme.ink)
                        .lineLimit(1).truncationMode(.middle)
                    if gone {
                        Text("Can\u{2019}t find this file").font(Theme.font(11, .medium)).foregroundStyle(Theme.pinkDeep)
                    } else {
                        Text(caption).font(Theme.font(11)).foregroundStyle(Theme.faint).monospacedDigit()
                    }
                }
                Spacer(minLength: 8)
                if gone {
                    Button("Choose again…") { if let p = chooseOverlayFile() { list.update(i) { $0["src"] = .string(p) } } }
                        .buttonStyle(.text).font(Theme.font(12, .semibold))
                }
                Button { list.update(i) { if off { $0.removeValue(forKey: "off") } else { $0["off"] = .bool(true) } } } label: {
                    Image(systemName: off ? "eye.slash" : "eye").font(.system(size: 12))
                }
                .buttonStyle(.quiet).opacity(hover || off ? 1 : 0)
                .help(off ? "Show it again" : "Leave it out of the video (it stays here)")
                Button { remove() } label: { Image(systemName: "xmark").font(.system(size: 11, weight: .semibold)) }
                    .buttonStyle(.quiet).opacity(hover || picked ? 1 : 0)
                    .help(o.overlayBase.viz ? "Remove this visualizer" : "Remove this overlay")
            }
            .padding(.vertical, 9).padding(.horizontal, 10)
            .background { Rectangle().fill(picked ? Theme.field : hover ? Theme.rail : Color.white.opacity(0.001)) }
            .overlay(alignment: .leading) { if picked { Rectangle().fill(Theme.pink).frame(width: 2) } }
            .contentShape(Rectangle())
            .onTapGesture { pick(!picked) }
            .onHover { h in withAnimation(Motion.quick) { hover = h } }
            if picked {
                OverlayControls(list: list, i: i, o: o, target: target, hook: hook)
                    .padding(.leading, 10).padding(.top, 16).padding(.bottom, 20)
                    .transition(.reveal)
            }
        }
    }

    /// its file was moved or deleted
    private var gone: Bool {
        let src = o.str("src") ?? ""
        return !src.isEmpty && OverlayPreset.named(src) == nil && !FileManager.default.fileExists(atPath: src)
    }

    private var caption: String {
        let beat = studio.info?.beatSeconds ?? 0.5
        let at = o.num("at") ?? 0, song = list.zero + at
        let start = hook ? String(format: "from %.1f s", at * beat)
            : "bar \(Int(song / 4) + 1), beat \(String(format: "%g", song.truncatingRemainder(dividingBy: 4) + 1))"
        let n = o.num("beats") ?? 0
        let stays = n > 0 ? "for \(String(format: "%g", n)) beats" : hook ? "until the drop" : "to the end"
        return "\(start) · \(stays)"
    }

    private func pick(_ on: Bool) {
        withAnimation(Motion.snappy) { stills.picked[target] = on ? i : nil }
        guard on else { return }
        // the preview goes to a moment it's up, if it isn't up now: the clip, while it's showing
        let beat = studio.info?.beatSeconds ?? 0.5
        let pp = PanePlayer.shared
        if !hook, pp.showing, pp.target == target {
            let s = (o.num("at") ?? 0) * beat, n = o.num("beats") ?? 0
            if pp.time < s || (n > 0 && pp.time >= s + n * beat) { pp.seek(min(s + 0.4, max(0, pp.duration - 0.05))) }
        } else if let b = stills.boxes.first(where: { $0.i == i }), stills.shown == target, !b.on {
            stills.scrub(target, to: (o.num("at") ?? 0) * beat + 0.4)
        }
    }

    private func remove() {
        var all = list.items
        guard all.indices.contains(i) else { return }
        all.remove(at: i)
        withAnimation(Motion.snappy) {
            list.store(all)
            if let p = stills.picked[target] { stills.picked[target] = p == i ? nil : p > i ? p - 1 : p }
        }
    }
}

/// everything about the picked overlay
private struct OverlayControls: View {
    @Environment(Studio.self) private var studio
    let list: OverlayList
    let i: Int
    let o: Dict
    let target: String
    let hook: Bool

    var body: some View {
        let base = o.overlayBase
        let src = o.str("src") ?? ""
        let file = OverlayPreset.named(src) == nil
        let beat = studio.info?.beatSeconds ?? 0.5
        VStack(alignment: .leading, spacing: 14) {
            if o.isLabel {
                Field(label: "Words", help: "A new line starts a new line") {
                    TextField("Your words", text: Binding(get: { o.str("text") ?? "" }, set: { v in list.update(i) { $0["text"] = .string(v) } }),
                              axis: .vertical)
                        .textFieldStyle(.plain).font(Theme.font(14)).lineLimit(1...5).returnStartsNewLine()
                        .padding(.horizontal, 8).padding(.vertical, 6)
                        .background(Rectangle().fill(Theme.field))
                        .frame(maxWidth: 300)
                }
                Field(label: "Look") {
                    Segments(selection: text("style", "plain"), options: [("plain", "Plain"), ("box", "Box"), ("ink", "Dark")])
                }
                Field(label: "Align", help: "Its lines, against each other") {
                    Segments(selection: text("align", "center"), options: [("left", "Left"), ("center", "Centre"), ("right", "Right")])
                }
            }
            if base.viz {
                Field(label: "Kind") {
                    FlatPicker(selection: Binding(get: { src }, set: { v in
                        list.update(i) { $0["src"] = .string(v); $0.removeValue(forKey: "bars") }
                    }), options: OverlayPreset.all.filter(\.viz).map { ($0.name, $0.label) }, width: 200)
                }
                if base.count > 0 {
                    Field(label: base.name == "viz_blocks" ? "Columns" : "Bars", help: "How many") {
                        ValueSlider(value: count(base), range: base.counts, step: 1, defaultValue: Double(base.count),
                                    format: { "\(Int($0))" })
                    }
                }
            }
            if !file && !base.clip && !(o.isLabel && o.str("style") == "ink") {    // (drawn ones: not your files or footage)
                Field(label: "Colour") {
                    AccentPicker(hex: Binding(get: { o.str("color") }, set: { v in
                        let page = studio.top.str("accent") ?? VideoLook.defaultAccent
                        list.update(i) { if let v, v.lowercased() != page.lowercased() { $0["color"] = .string(v) } else { $0.removeValue(forKey: "color") } }
                    }), size: 16, fallback: studio.top.str("accent") ?? VideoLook.defaultAccent,
                                 resetHelp: "Back to the video's colour", presets: PartColor.presets)
                }
            }
            Field(label: "Left – right", help: "Slide it across the frame. Or drag it on the preview.") {
                ValueSlider(value: num("x", base.x, scale: 100), range: -25...125, step: 0.5, defaultValue: base.x * 100,
                            format: { where_($0, "left", "right") })
            }
            Field(label: "Up – down", help: "Slide it up or down the frame. Or drag it on the preview.") {
                ValueSlider(value: num("y", base.y, scale: 100), range: -25...125, step: 0.5, defaultValue: base.y * 100,
                            format: { where_($0, "top", "bottom") })
            }
            if o.isLabel {
                Field(label: "Size", help: "100% is the titles' size. Or drag its corner on the preview.") {
                    ValueSlider(value: num("size", 1, scale: 100), range: 20...400, step: 5, defaultValue: 100, unit: "%")
                }
                Field(label: "Width", help: "How far its lines run before they wrap, in % of the frame's width. Or drag its side on the preview.") {
                    ValueSlider(value: num("width", Self.labelWidth, scale: 100), range: 10...100, step: 1,
                                defaultValue: Self.labelWidth * 100, unit: "%")
                }
            } else {
                Field(label: "Size", help: "Its width, in % of the frame's width. Or drag its corner on the preview.") {
                    ValueSlider(value: num("w", base.w, scale: 100), range: 3...200, step: 1, defaultValue: base.w * 100, unit: "%")
                }
            }
            if hook {
                Field(label: "Starts", help: "Seconds into the hook") {
                    NumberField(value: Binding(get: { (o.num("at") ?? 0) * beat }, set: { v in
                        list.update(i) { if v <= 0 { $0.removeValue(forKey: "at") } else { $0["at"] = .number(round4(v / beat)) } }
                    }), range: 0...60, step: 0.1, unit: "s", width: 48)
                }
            } else {
                let from = list.zero / 4, to = from + list.bars
                let s = min(to - 0.25, from + (o.num("at") ?? 0) / 4)
                let n = o.num("beats") ?? 0
                let e = n > 0 ? min(to, s + n / 4) : to
                Field(label: "When", help: "Drag the pink window to when it's up, or its edges to when it comes in and goes, as in FL's playlist") {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("\(barSpot(s)) \u{2192} \(e >= to - 1e-6 ? "the end" : barSpot(e).lowercased())")
                            .font(Theme.font(13)).monospacedDigit()
                        TimeMap(info: list.placed ? studio.info : nil, from: from, to: to,
                                start: s, end: e, playhead: previewBar(target, from: from, to: to, beat: beat),
                                change: { setWindow($0, $1, from: from, to: to) },
                                settled: reveal)
                    }
                }
            }
            if hook {
                let n = o.num("beats") ?? 0
                Field(label: "Stays") {
                    HStack(spacing: 10) {
                        Segments(selection: Binding(get: { n > 0 }, set: { v in
                            list.update(i) { if v { $0["beats"] = .number(8) } else { $0.removeValue(forKey: "beats") } }
                        }), options: [(false, "Until the drop"), (true, "For")])
                        if n > 0 {
                            NumberField(value: Binding(get: { n }, set: { v in list.update(i) { $0["beats"] = .number(max(0.25, v)) } }),
                                        range: 0.25...512, step: 1, unit: "beats", width: 44)
                                .transition(.opacity)
                        }
                    }
                    .animation(Motion.quick, value: n > 0)
                }
            }
            Field(label: "Comes in", help: "How it comes in and goes: pops in with a bounce, fades, slides in from the nearest side, or just cuts") {
                Segments(selection: text("enter", base.enter), options: [("pop", "Pop"), ("fade", "Fade"), ("slide", "Slide"), ("cut", "Cut")])
            }
            if !base.viz && !o.isLabel {
                Field(label: "Blend", help: "Multiply: white goes see-through (drawings on white paper). Screen: black goes see-through (sparkles and light on black).") {
                    Segments(selection: text("blend", base.blend), options: [("normal", "Normal"), ("multiply", "Multiply"), ("screen", "Screen")])
                }
            }
            Field(label: "Opacity") {
                ValueSlider(value: num("opacity", 1, scale: 100), range: 0...100, step: 1, defaultValue: 100, unit: "%")
            }
            Field(label: "Turn", help: "Degrees, clockwise") {
                HStack(spacing: 16) {
                    ValueSlider(value: num("rotate", 0), range: -180...180, step: 1, defaultValue: 0, unit: "°")
                    Toggle("Mirror", isOn: Binding(get: { o.flag("flip") == true }, set: { v in
                        list.update(i) { if v { $0["flip"] = .bool(true) } else { $0.removeValue(forKey: "flip") } }
                    }))
                    .toggleStyle(.square).font(Theme.font(12)).foregroundStyle(Theme.muted)
                }
            }
            if !base.viz && !o.isLabel {
                Field(label: "Speed", help: "How fast it plays") {
                    ValueSlider(value: num("speed", 1), range: 0.25...3, step: 0.05, defaultValue: 1, format: { String(format: "%.2g×", $0) })
                }
                Field(label: "Soft edges", help: "Its edges fade into the page over this much of its shorter side") {
                    ValueSlider(value: num("feather", base.feather, scale: 100), range: 0...50, step: 1, defaultValue: base.feather * 100, unit: "%")
                }
            }
            if file {
                Field(label: "Wobble", help: "Drawn under the page's hand-drawn wobble, so it boils like everything else") {
                    Toggle("Boil with the page", isOn: Binding(get: { o.flag("wobble") == true }, set: { v in
                        list.update(i) { if v { $0["wobble"] = .bool(true) } else { $0.removeValue(forKey: "wobble") } }
                    }))
                    .toggleStyle(.square).font(Theme.font(13))
                }
            }
            HStack(spacing: 14) {
                if file {
                    Button("Other file…") { if let p = chooseOverlayFile() { list.update(i) { $0["src"] = .string(p) } } }
                    Text(src).font(Theme.font(11)).foregroundStyle(Theme.faint).lineLimit(1).truncationMode(.head)
                } else if base.particles {
                    Button("Shuffle") { list.update(i) { $0["seed"] = .number((o.num("seed") ?? 0) + 1) } }
                        .help("Place its \(base.label.lowercased()) again, differently")
                }
                Button("Duplicate") {
                    var all = list.items
                    var c = o
                    c["x"] = .number(round4((o.num("x") ?? base.x) + 0.05))
                    c["y"] = .number(round4((o.num("y") ?? base.y) + 0.03))
                    all.insert(c, at: i + 1)
                    list.store(all)
                    withAnimation(Motion.snappy) { Stills.shared.picked[target] = i + 1 }
                }
            }
            .buttonStyle(.text).font(Theme.font(12))
            .padding(.leading, Theme.labelWidth + 16)
        }
    }

    /// where along the frame, in words: "middle", "left 20", "right 35"... (off the edge past 0 and 100)
    private func where_(_ v: Double, _ lo: String, _ hi: String) -> String {
        let d = v - 50
        if abs(d) < 0.25 { return "middle" }
        return "\(d < 0 ? lo : hi) \(Int(abs(d).rounded()))"
    }

    /// it's up from `s` to `e` (the song's bars); to the scene's end, it stays to the end
    private func setWindow(_ s: Double, _ e: Double, from: Double, to: Double) {
        list.update(i) { o in
            let at = round4((s - from) * 4)
            if at <= 0 { o.removeValue(forKey: "at") } else { o["at"] = .number(at) }
            if e >= to - 1e-6 { o.removeValue(forKey: "beats") } else { o["beats"] = .number(max(0.25, round4((e - s) * 4))) }
        }
    }

    /// after a drag: the preview goes to a moment it's up, if it isn't up now
    private func reveal() {
        let beat = studio.info?.beatSeconds ?? 0.5
        let s = (o.num("at") ?? 0) * beat, n = o.num("beats") ?? 0
        revealPreview(target, from: s, to: n > 0 ? s + n * beat : nil)
    }

    /// a number of the overlay's; its default leaves the key out
    /// how far a label's lines run when it has no width of its own (fltut's Label.WRAP, over the frame)
    static let labelWidth = 0.63

    private func num(_ k: String, _ def: Double, scale: Double = 1) -> Binding<Double> {
        Binding(get: { (o.num(k) ?? def) * scale }, set: { v in
            let x = v / scale
            list.update(i) { if abs(x - def) < 1e-9 && !["x", "y", "w"].contains(k) { $0.removeValue(forKey: k) } else { $0[k] = .number(round4(x)) } }
        })
    }

    /// a visualizer's bars; its kind's own number leaves the key out
    private func count(_ base: OverlayPreset) -> Binding<Double> {
        Binding(get: { o.num("bars") ?? Double(base.count) }, set: { v in
            let n = v.rounded()
            list.update(i) { if Int(n) == base.count { $0.removeValue(forKey: "bars") } else { $0["bars"] = .number(n) } }
        })
    }

    private func text(_ k: String, _ def: String) -> Binding<String> {
        Binding(get: { o.str(k) ?? def }, set: { v in list.update(i) { if v == def { $0.removeValue(forKey: k) } else { $0[k] = .string(v) } } })
    }
}

/// a small square picture of an overlay: the preset's symbol in pink, your file's first frame
struct OverlayThumb: View {
    let src: String
    @State private var image: NSImage?

    var body: some View {
        ZStack {
            Rectangle().fill(Theme.field)
            if let p = OverlayPreset.named(src) {
                Image(systemName: p.symbol).font(.system(size: 15, weight: .medium)).foregroundStyle(Theme.pink)
            } else if let image {
                Image(nsImage: image).resizable().aspectRatio(contentMode: .fill)
            } else {
                Image(systemName: "photo").font(.system(size: 14)).foregroundStyle(Theme.faint)
            }
        }
        .frame(width: 38, height: 38)
        .clipped()
        .task(id: src) { image = await Self.load(src) }
    }

    static func load(_ src: String) async -> NSImage? {
        guard OverlayPreset.named(src) == nil, FileManager.default.fileExists(atPath: src) else { return nil }
        let ext = (src as NSString).pathExtension.lowercased()
        if ["gif", "png", "jpg", "jpeg", "webp", "apng"].contains(ext) { return NSImage(contentsOfFile: src) }
        let g = AVAssetImageGenerator(asset: AVURLAsset(url: URL(fileURLWithPath: src)))
        g.appliesPreferredTrackTransform = true
        g.maximumSize = CGSize(width: 120, height: 120)
        guard let cg = try? await g.image(at: .zero).image else { return nil }
        return NSImage(cgImage: cg, size: .zero)
    }
}

// MARK: on the preview

/// the overlays' boxes over the preview: pick one, drag it to move it, drag its corner to size it (and a
/// label's side to make its lines run further); and the reactions up in it, to drag about and size by their corner
struct OverlayHandles: View {
    @Environment(Studio.self) private var studio
    let target: String
    @AppStorage("sceneTab.v2") private var sceneTab: SceneTab = .picture
    @AppStorage("introTab.v2") private var introTab: IntroTab = .words
    @State private var drag: Grab?
    /// a reaction being dragged (or sized, by its corner)
    @State private var moving: Held?
    /// the reaction under the pointer, for its corner
    @State private var over: Int?
    @State private var hover = false
    private let stills = Stills.shared

    private struct Grab {
        var i: Int
        var resize: Bool
        var x: Double, y: Double, w: Double
        /// a label's side: how far its lines run
        var side = false
        var moved = false
        /// a label's size when the drag started
        var base: Double?
    }

    struct Box {
        let i: Int
        let src: String
        let x: Double, y: Double, w: Double
        let rect: CGRect
    }

    struct ReactionSpot {
        let i: Int
        let x: Double, y: Double
        /// its box (fractions of the frame) and its longer side (px), as big as it is now
        let w: Double, h: Double, size: Double
        let rect: CGRect
    }

    private struct Held {
        let spot: ReactionSpot
        let resize: Bool
        var moved = false
    }

    private var list: OverlayList? {
        if target == "intro" { return OverlayList(d: studio.introBinding, key: "intro_overlays") }
        guard let id = UUID(uuidString: target) else { return nil }
        return OverlayList(d: studio.scene(id), key: "overlays")
    }

    var body: some View {
        GeometryReader { g in
            let size = g.size
            let boxes = self.boxes(size)
            let spots = self.spots(size)
            let picked = stills.picked[target]
            ZStack(alignment: .topLeading) {
                Color.clear
                ForEach(spots, id: \.i) { r in
                    let held = moving?.spot.i == r.i
                    Rectangle()
                        .strokeBorder(held ? Theme.pink : Theme.ink.opacity(over == r.i ? 0.4 : hover ? 0.22 : 0), lineWidth: 1)
                        .frame(width: max(1, r.rect.width), height: max(1, r.rect.height))
                        .offset(x: r.rect.minX, y: r.rect.minY)
                    if held || over == r.i {
                        Rectangle().fill(Theme.pink).frame(width: 8, height: 8)
                            .offset(x: r.rect.maxX - 4, y: r.rect.maxY - 4)
                    }
                }
                ForEach(boxes, id: \.i) { b in
                    let on = b.i == picked
                    Rectangle()
                        .strokeBorder(on ? Theme.pink : Theme.ink.opacity(hover ? 0.22 : 0), lineWidth: 1)
                        .frame(width: max(1, b.rect.width), height: max(1, b.rect.height))
                        .offset(x: b.rect.minX, y: b.rect.minY)
                    if on {
                        Rectangle().fill(Theme.pink).frame(width: 8, height: 8)
                            .offset(x: b.rect.maxX - 4, y: b.rect.maxY - 4)
                        if b.src == "label" {
                            Capsule().fill(Theme.pink).overlay(Capsule().strokeBorder(.white, lineWidth: 1))
                                .frame(width: 6, height: min(20, max(10, b.rect.height * 0.4)))
                                .offset(x: b.rect.maxX - 3, y: b.rect.midY - min(20, max(10, b.rect.height * 0.4)) / 2)
                        }
                    }
                }
                if let (x, y) = dragged(boxes, spots) {
                    if abs(x - 0.5) < 1e-6 {                 // on the middle: a guide down it
                        Rectangle().fill(Theme.pink.opacity(0.6)).frame(width: 1, height: size.height).offset(x: size.width / 2)
                    }
                    if abs(y - 0.5) < 1e-6 {
                        Rectangle().fill(Theme.pink.opacity(0.6)).frame(width: size.width, height: 1).offset(y: size.height / 2)
                    }
                }
            }
            .frame(width: size.width, height: size.height, alignment: .topLeading)
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0)
                .onChanged { v in changed(v, size, boxes, spots) }
                .onEnded { _ in ended() })
            .onHover { h in withAnimation(Motion.quick) { hover = h } }
            .onContinuousHover { phase in cursor(phase, size, boxes, spots) }
        }
    }

    /// what's being moved and where it is now, for the guides
    private func dragged(_ boxes: [Box], _ spots: [ReactionSpot]) -> (Double, Double)? {
        if let m = moving, m.moved, !m.resize, let r = spots.first(where: { $0.i == m.spot.i }) { return (r.x, r.y) }
        if let d = drag, d.moved, !d.resize, let b = boxes.first(where: { $0.i == d.i }) { return (b.x, b.y) }
        return nil
    }

    private var scene: Binding<Dict>? {
        guard target != "intro", let id = UUID(uuidString: target) else { return nil }
        return studio.scene(id)
    }

    /// the reactions up in the picture: where each sits and how big, from the plan where it has its own (so
    /// it follows the drag before the picture catches up), else as the preview drew it
    private func spots(_ size: CGSize) -> [ReactionSpot] {
        guard let scene, stills.shown == target else { return [] }
        let list = ReactionsSection.items(scene.wrappedValue)
        return stills.reactions.compactMap { b in
            guard list.indices.contains(b.i) else { return nil }
            let o = list[b.i]
            var x = b.x, y = b.y
            let own = o["where"]?.doubles.flatMap { $0.count == 2 ? $0 : nil }
            if let own { (x, y) = (own[0], own[1]) }
            let drawn = b.size ?? ReactionsSection.usual
            var k = 1.0                                // its size now, against the picture's
            if let n = o.num("size"), drawn > 0, let px = b.px, px > 0 { k = own != nil ? n / drawn : n / px }
            let w = b.w * k, h = b.h * k
            let r = CGRect(x: (x - w / 2) * size.width, y: (y - h / 2) * size.height, width: w * size.width, height: h * size.height)
            return ReactionSpot(i: b.i, x: x, y: y, w: w, h: h, size: drawn * k, rect: r)
        }
    }

    /// a reaction's corner (to size it) or the reaction (to move it) at p; never over the picked overlay's handles
    private func reaction(at p: CGPoint, _ boxes: [Box], _ spots: [ReactionSpot]) -> (ReactionSpot, corner: Bool)? {
        if onHandle(p, boxes) { return nil }
        if let r = spots.last(where: { hypot(p.x - $0.rect.maxX, p.y - $0.rect.maxY) < 12 }) { return (r, true) }
        if let r = spots.last(where: { $0.rect.contains(p) }) { return (r, false) }
        return nil
    }

    /// on the picked overlay's corner or a label's side
    private func onHandle(_ p: CGPoint, _ boxes: [Box]) -> Bool {
        guard let sel = stills.picked[target], let b = boxes.first(where: { $0.i == sel }) else { return false }
        return hypot(p.x - b.rect.maxX, p.y - b.rect.maxY) < 12 || onSide(p, b)
    }

    private func boxes(_ size: CGSize) -> [Box] {
        guard let list else { return [] }
        return list.items.enumerated().compactMap { i, o in
            guard o.flag("off") != true else { return nil }
            let base = o.overlayBase
            let src = o.str("src") ?? ""
            let x = o.num("x") ?? base.x, y = o.num("y") ?? base.y
            var w = o.num("w") ?? base.w
            var h = w * ratio(src, base)
            if o.isLabel { (w, h) = labelSize(i, o) }
            let r = CGRect(x: (x - w / 2) * size.width, y: (y - h / 2) * size.height, width: w * size.width, height: h * size.height)
            return Box(i: i, src: src, x: x, y: y, w: w, rect: r)
        }
    }

    /// a label's width and height (fractions of the frame): as the preview drew it, else a guess from its words
    private func labelSize(_ i: Int, _ o: Dict) -> (Double, Double) {
        if stills.shown == target, let b = stills.boxes.first(where: { $0.i == i }), b.w > 0 {
            if let d = drag, d.side, d.i == i, let w = o.num("width") { return (w, b.h) }   // (its side, as it's dragged)
            return (b.w, b.h)
        }
        let k = o.num("size") ?? 1
        let lines = (o.str("text") ?? "").split(separator: "\n", omittingEmptySubsequences: false)
        let longest = Double(lines.map(\.count).max() ?? 1)
        return (longest * 0.52 * 62 * k / 1080, (Double(max(1, lines.count)) * 1.23 - 0.2) * 62 * k / 1920)
    }

    /// its height over its width, both as fractions of the frame (from the preview, else the preset's shape)
    private func ratio(_ src: String, _ base: OverlayPreset) -> Double {
        stills.ratios[src] ?? base.aspect * 1080 / 1920
    }

    private func changed(_ v: DragGesture.Value, _ size: CGSize, _ boxes: [Box], _ spots: [ReactionSpot]) {
        guard let list else { return }
        if drag == nil, moving == nil, let (r, corner) = reaction(at: v.startLocation, boxes, spots) {   // (they're on top)
            withAnimation(Motion.snappy) { stills.picked[target] = nil; sceneTab = .extras }
            moving = Held(spot: r, resize: corner)
        }
        if var m = moving {
            if !m.moved && hypot(v.translation.width, v.translation.height) < 2 { return }
            m.moved = true
            moving = m
            guard let scene else { return }
            let r = m.spot
            if m.resize {                                      // its corner: bigger or smaller, about its middle
                let W = Double(size.width), H = Double(size.height)
                let dx: Double = 2 * abs(Double(v.location.x) - r.x * W) / max(1, r.w * W)
                let dy: Double = 2 * abs(Double(v.location.y) - r.y * H) / max(1, r.h * H)
                let f = max(dx, dy)
                ReactionsSection.resize(scene, r.i, size: r.size * f, x: r.x, y: r.y)
            } else {
                var x = r.x + v.translation.width / size.width
                var y = r.y + v.translation.height / size.height
                if abs(x - 0.5) < 0.015 { x = 0.5 }            // snaps to the middle
                if abs(y - 0.5) < 0.009 { y = 0.5 }
                ReactionsSection.move(scene, r.i, x: x, y: y, drawn: r.size)
            }
            return
        }
        if drag == nil {
            let p = v.startLocation
            if let sel = stills.picked[target], let b = boxes.first(where: { $0.i == sel }),
               hypot(p.x - b.rect.maxX, p.y - b.rect.maxY) < 12 {
                drag = Grab(i: sel, resize: true, x: b.x, y: b.y, w: b.w)
            } else if let sel = stills.picked[target], let b = boxes.first(where: { $0.i == sel }), onSide(p, b) {
                drag = Grab(i: sel, resize: true, x: b.x, y: b.y, w: b.w, side: true)
            } else if let b = boxes.last(where: { $0.rect.contains(p) }) ?? boxes.first(where: { $0.i == stills.picked[target] && $0.rect.insetBy(dx: -6, dy: -6).contains(p) }) {
                pick(b.i)
                drag = Grab(i: b.i, resize: false, x: b.x, y: b.y, w: b.w)
            } else {
                drag = Grab(i: -1, resize: false, x: 0, y: 0, w: 0)
            }
        }
        guard var g = drag, g.i >= 0 else { return }
        if !g.moved && hypot(v.translation.width, v.translation.height) < 2 { return }
        g.moved = true
        drag = g
        if g.side {                                            // a label's lines: as far as its side
            let w: Double = min(1, max(0.1, 2 * abs(Double(v.location.x) - g.x * Double(size.width)) / Double(size.width)))
            list.update(g.i) { $0["width"] = .number((w * 100).rounded() / 100) }
        } else if g.resize, list.items.indices.contains(g.i), list.items[g.i].isLabel {   // a label: its words bigger
            if drag?.base == nil { drag?.base = list.items[g.i].num("size") ?? 1 }
            let w = 2 * abs(v.location.x - g.x * size.width) / size.width
            let k = min(4, max(0.2, (drag?.base ?? 1) * w / max(g.w, 1e-3)))
            list.update(g.i) { $0["size"] = .number((k * 20).rounded() / 20) }
        } else if g.resize {
            let src = list.items.indices.contains(g.i) ? list.items[g.i].str("src") ?? "" : ""
            let r = ratio(src, list.items.indices.contains(g.i) ? list.items[g.i].overlayBase : .file)
            let cx = g.x * size.width, cy = g.y * size.height
            let w1 = 2 * abs(v.location.x - cx) / size.width
            let w2 = 2 * abs(v.location.y - cy) / size.height / max(r, 1e-3)
            let w = min(2, max(0.03, max(w1, w2)))
            list.update(g.i) { $0["w"] = .number(round3(w)) }
        } else {
            var x = g.x + v.translation.width / size.width
            var y = g.y + v.translation.height / size.height
            if abs(x - 0.5) < 0.015 { x = 0.5 }                // snaps to the middle
            if abs(y - 0.5) < 0.009 { y = 0.5 }
            list.update(g.i) { $0["x"] = .number(round3(x)); $0["y"] = .number(round3(y)) }
        }
    }

    /// on a picked label's right side (not its corner)
    private func onSide(_ p: CGPoint, _ b: Box) -> Bool {
        b.src == "label" && abs(p.x - b.rect.maxX) < 7 && p.y > b.rect.minY - 2 && p.y < b.rect.maxY - 12
    }

    private func ended() {
        if moving != nil { moving = nil; return }
        if let g = drag, g.i < 0 { withAnimation(Motion.snappy) { stills.picked[target] = nil } }
        drag = nil
    }

    private func pick(_ i: Int) {
        withAnimation(Motion.snappy) {
            stills.picked[target] = i
            if target == "intro" { introTab = .extras } else { sceneTab = .extras }
        }
    }

    private func cursor(_ phase: HoverPhase, _ size: CGSize, _ boxes: [Box], _ spots: [ReactionSpot]) {
        guard case .active(let p) = phase else { NSCursor.arrow.set(); if over != nil { over = nil }; return }
        let r = reaction(at: p, boxes, spots)
        if over != r?.0.i { withAnimation(Motion.quick) { over = r?.0.i } }
        if let r {
            (r.corner ? NSCursor.crosshair : NSCursor.openHand).set()
        } else if let sel = stills.picked[target], let b = boxes.first(where: { $0.i == sel }), hypot(p.x - b.rect.maxX, p.y - b.rect.maxY) < 12 {
            NSCursor.crosshair.set()
        } else if let sel = stills.picked[target], let b = boxes.first(where: { $0.i == sel }), onSide(p, b) {
            NSCursor.resizeLeftRight.set()
        } else if boxes.contains(where: { $0.rect.contains(p) }) {
            NSCursor.openHand.set()
        } else {
            NSCursor.arrow.set()
        }
    }
}
