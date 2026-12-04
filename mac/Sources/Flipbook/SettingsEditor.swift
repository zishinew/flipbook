import AppKit
import SwiftUI
import UniformTypeIdentifiers

let flpType = UTType(filenameExtension: "flp") ?? .data

/// the whole video's settings: the look first (what most people change), then the sound, the file
/// it makes, and where the project's files are
struct SettingsEditor: View {
    @Environment(Studio.self) private var studio
    @AppStorage("showFades") private var showFades = false
    @AppStorage("showSizes") private var showSizes = false
    @AppStorage("showColours") private var showColours = false
    @AppStorage("showFileColours") private var showFiles = false
    @State private var template = Template.saved

    var body: some View {
        let t = studio.topBinding
        let s = t.wrappedValue
        VStack(alignment: .leading, spacing: 34) {
            VStack(alignment: .leading, spacing: 10) {
                Text("LOOK & SETTINGS").font(Theme.font(11, .semibold)).tracking(1.2).foregroundStyle(Theme.pink)
                Text(studio.info?.name ?? "Project").font(Theme.font(30, .medium))
                if let i = studio.info {
                    Text("\(Int(i.tempo.rounded())) BPM · \(Int(i.song_bars.rounded(.up))) bars · \(i.channels.count) sounds · \(i.tracks.count) tracks")
                        .font(Theme.font(14)).foregroundStyle(Theme.muted)
                }
                // what's wrong comes first, not at the bottom
                if let m = studio.info?.missing_samples, !m.isEmpty {
                    Text("Missing samples, silent in the video: \(m.joined(separator: ", ")). Export stems or put the samples back.")
                        .font(Theme.font(12.5)).foregroundStyle(Theme.pinkDeep)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let e = studio.infoError {
                    Text(e).font(Theme.font(12.5)).foregroundStyle(Theme.pinkDeep)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            EditorSection(title: "Video") {
                Field(label: "Kind", help: "Plans the scenes again as this kind of video, from the same part of the song. The intro and this page stay.") {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(spacing: 10) {
                            Segments(selection: Binding(get: { studio.videoType }, set: { v in
                                Task { await studio.changeType(v) }
                            }), options: VideoType.all)
                            .disabled(studio.info == nil || studio.busy || studio.replanning)
                            if studio.replanning { ProgressView().controlSize(.mini) }
                        }
                        Text(VideoType.help(studio.videoType)).font(Theme.font(12)).foregroundStyle(Theme.muted)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            EditorSection(title: "Look") {
                Field(label: "Colour", help: "The colour the video is drawn in: titles, clips, notes, the visualizer, the petals. Each part can have its own below.") {
                    AccentPicker(hex: Binding(get: { s.str("accent") }, set: { v in
                        if let v, v.lowercased() != VideoLook.defaultAccent {
                            t.wrappedValue["accent"] = .string(v)
                        } else {
                            t.wrappedValue.removeValue(forKey: "accent")
                        }
                    }), size: 22)
                }
                Field(label: "Style", help: VideoLook.help(s.str("look"))) {
                    Segments(selection: Binding(get: { VideoLook.normal(s.str("look")) }, set: { v in
                        if v == "filled" { t.wrappedValue.removeValue(forKey: "look") } else { t.wrappedValue["look"] = .string(v) }
                    }), options: VideoLook.looks)
                }
                Field(label: "Hand-drawn wobble", help: "Every line wobbles a little, redrawn ten times a second.") {
                    Toggle("On", isOn: t.flag("boil", true)).toggleStyle(.square).font(Theme.font(13))
                }
                Field(label: "Mascot", help: MascotStore.shared.file == nil
                      ? "Ziova, the eye, peeks in from an edge now and then and watches what's playing. Only where nothing is drawn."
                      : "Your mascot peeks in from an edge now and then, only where nothing is drawn.") {
                    VStack(alignment: .leading, spacing: 8) {
                        Toggle("On", isOn: t.flag("peek_eye", true)).toggleStyle(.square).font(Theme.font(13))
                        if t.wrappedValue.flag("peek_eye") ?? true { MascotPicker() }
                    }
                }
                if t.wrappedValue.flag("peek_eye") ?? true {
                    Field(label: "Mascot size") {
                        ValueSlider(value: t.number("peek_size", 300, dropDefault: true), range: 160...520, step: 10,
                                    defaultValue: 300, unit: "px")
                    }
                }
                Folded(title: "Sizes", open: $showSizes, changed: PartSize.all.contains { s[$0.key] != nil }) {
                    ForEach(PartSize.all, id: \.key) { part in
                        Field(label: part.label, help: part.key == PartSize.screen.key ? "The playlist, piano roll or waveform." : nil) {
                            SizeSlider(d: t, part: part)
                        }
                    }
                    Text("A scene can change its own in its Picture and Extras tabs.")
                        .font(Theme.font(11.5)).foregroundStyle(Theme.muted)
                        .padding(.leading, Theme.labelWidth + 16)
                }
                Folded(title: "Colours", open: $showColours, changed: s["colors"] != nil) {
                    ForEach(PartColor.all, id: \.key) { part in
                        Field(label: part.label, help: part.help) {
                            PartColorPicker(d: t, part: part.key, fallback: s.str("accent") ?? VideoLook.defaultAccent)
                        }
                    }
                    Text("Unset, a part is in the colour above. A scene can change its own in its Picture and Extras tabs.")
                        .font(Theme.font(11.5)).foregroundStyle(Theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.leading, Theme.labelWidth + 16)
                }
                let files = studio.info.map(FileColorPicker.files) ?? []
                if !files.isEmpty {
                    Folded(title: "Audio files", open: $showFiles, changed: s["clip_colors"] != nil) {
                        ForEach(files, id: \.self) { name in
                            Field(label: name) { FileColorPicker(d: t, name: name) }
                        }
                        Text("Give a file's clips their own colour, so you can tell them apart. Unset, they're in the screen's colour.")
                            .font(Theme.font(11.5)).foregroundStyle(Theme.muted)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.leading, Theme.labelWidth + 16)
                    }
                }
            }
            EditorSection(title: "Sound") {
                Field(label: "Master chain", help: "Scenes that play only some sounds (the drums, one synth) get your master's clipping too, so they sound finished.") {
                    Toggle("Run everything through my master chain", isOn: t.flag("master", true)).toggleStyle(.square).font(Theme.font(13))
                }
                Field(label: "Between scenes", help: "Silence between one scene and the next. A scene's own In & out tab can change it.") {
                    ValueSlider(value: t.number("gap", 0.4), range: 0...2, step: 0.05, defaultValue: 0.4, unit: "s")
                }
                Folded(title: "Fades", open: $showFades, changed: (s.num("fade") ?? 0.3) != 0.3 || (s.num("fade_in") ?? 0.05) != 0.05) {
                    Field(label: "Fade out") {
                        ValueSlider(value: t.number("fade", 0.3), range: 0...2, step: 0.05, defaultValue: 0.3, unit: "s")
                    }
                    Field(label: "Fade in") {
                        ValueSlider(value: t.number("fade_in", 0.05), range: 0...1, step: 0.01, defaultValue: 0.05, unit: "s")
                    }
                }
            }
            EditorSection(title: "The video file") {
                Field(label: "Saves to", help: "Where Make my video saves the MP4.") {
                    PathRow(path: studio.chosenVideoURL?.path, empty: "Asked the first time") { chooseVideo(studio) }
                }
                Field(label: "Frame rate") {
                    Segments(selection: t.number("fps", 60), options: [(30.0, "30 fps"), (60.0, "60 fps")])
                }
                Field(label: "Quality", help: "Draft encodes much faster, for checking.") {
                    Segments(selection: Binding(get: { s.str("x264_preset") == "veryfast" ? "draft" : "final" }, set: { v in
                        if v == "draft" {
                            t.wrappedValue["x264_preset"] = .string("veryfast")
                            t.wrappedValue["crf"] = .number(21)
                        } else {
                            t.wrappedValue.removeValue(forKey: "x264_preset")
                            t.wrappedValue.removeValue(forKey: "crf")
                        }
                    }), options: [("final", "Final"), ("draft", "Draft")])
                }
            }
            EditorSection(title: "New projects") {
                let mine = Template.of(s)
                Field(label: "Defaults", help: "New projects start as this kind of video, with this page\u{2019}s look, sizes, sound and video settings.") {
                    HStack(spacing: 14) {
                        Button(template == mine ? "Saved as your defaults" : "Save as my defaults") {
                            Template.save(mine)
                            withAnimation(Motion.snappy) { template = mine }
                        }
                        .buttonStyle(FlatButtonStyle()).disabled(template == mine)
                        if template != nil {
                            Button("Forget my defaults") {
                                Template.save(nil)
                                withAnimation(Motion.snappy) { template = nil }
                            }
                            .buttonStyle(.text).font(Theme.font(12))
                        }
                    }
                }
            }
            EditorSection(title: "Project files") {
                Field(label: "FL project") {
                    PathRow(path: s.str("project"), empty: "None") { chooseProject(studio) }
                }
                Field(label: "Stems folder", help: "FL's File > Export > Wave, with \u{201C}Split mixer tracks\u{201D}. Left empty, it's found next to the project.") {
                    PathRow(path: s.str("stems"), empty: "Found automatically", clear: s.str("stems") == nil ? nil : {
                        t.wrappedValue.removeValue(forKey: "stems")
                        Task { await studio.inspect() }
                    }) { chooseStems(studio) }
                }
            }
        }
        .onDisappear { ColorPanelLink.shared.detach() }
    }
}

/// the parts of the page whose size can be set: "<part>_scale" in the plan (every scene) or in a
/// scene (just it), over the usual size (fltut/views.py SIZES)
enum PartSize {
    struct Part {
        let key: String
        let label: String
        let range: ClosedRange<Double>               // percent
    }
    static let hook = Part(key: "hook_scale", label: "Hook", range: 50...150)
    static let title = Part(key: "title_scale", label: "Title", range: 50...200)
    static let credit = Part(key: "credit_scale", label: "Credit", range: 50...200)
    static let screen = Part(key: "screen_scale", label: "Screen", range: 60...140)
    static let box = Part(key: "box_scale", label: "Waveform box", range: 40...190)
    static let all = [hook, title, credit, screen, box]
}

/// the parts of the page that can have their own colour: "colors": {"<part>": "#rrggbb"} in the plan
/// (every scene) or in a scene (just it); unset, the video's colour (fltut/views.py COLOR_PARTS)
enum PartColor {
    struct Part {
        let key: String
        let label: String
        var help: String? = nil
    }
    static let hook = Part(key: "hook", label: "Hook", help: "The hook's words. The key word is a lighter shade of it, unless it has its own.")
    static let title = Part(key: "title", label: "Title")
    static let credit = Part(key: "credit", label: "Credit")
    static let screen = Part(key: "screen", label: "Screen", help: "The playlist, piano roll or waveform, its playhead and what's playing.")
    static let box = Part(key: "box", label: "Waveform box")
    static let flower = Part(key: "flower", label: "Sakura", help: "The flower next to the title, and the hook's.")
    static let all = [hook, title, credit, screen, box, flower]
    /// the look's colours, and black
    static let presets = VideoLook.presets + [("#1d1d1f", "Black")]

    /// what a part is drawn in when a scene doesn't set it: the video's colour for it, else the video's colour
    static func video(_ top: Dict, _ key: String) -> String {
        top["colors"]?.object?.str(key) ?? top.str("accent") ?? VideoLook.defaultAccent
    }
}

/// a part's own colour (in `d`'s "colors"); at `fallback` (what it's drawn in anyway) the key is left out
struct PartColorPicker: View {
    let d: Binding<Dict>
    let part: String
    let fallback: String

    var body: some View {
        AccentPicker(hex: Binding(get: { d.wrappedValue["colors"]?.object?.str(part) }, set: { v in
            var c = d.wrappedValue["colors"]?.object ?? [:]
            if let v, v.lowercased() != fallback.lowercased() { c[part] = .string(v) } else { c.removeValue(forKey: part) }
            if c.isEmpty { d.wrappedValue.removeValue(forKey: "colors") } else { d.wrappedValue["colors"] = .object(c) }
        }), size: 16, fallback: fallback, resetHelp: "Back to the video's colour", presets: PartColor.presets)
    }
}

/// an audio file's clips' own colour (the video's "clip_colors"); at the screen's colour the key is left out
struct FileColorPicker: View {
    let d: Binding<Dict>
    let name: String

    /// the audio files on the playlist, in track order (an audio clip is named after its file's channel)
    static func files(_ info: ProjectInfo) -> [String] {
        let audio = Set(info.channels.filter { $0.kind == "audio_clip" }.map(\.name))
        var out: [String] = []
        for t in info.tracks {
            for c in t.clips where c.pattern < 0 && audio.contains(c.name) && !out.contains(c.name) { out.append(c.name) }
        }
        return out
    }

    var body: some View {
        let fallback = PartColor.video(d.wrappedValue, "screen")
        AccentPicker(hex: Binding(get: { d.wrappedValue["clip_colors"]?.object?.str(name) }, set: { v in
            var c = d.wrappedValue["clip_colors"]?.object ?? [:]
            if let v, v.lowercased() != fallback.lowercased() { c[name] = .string(v) } else { c.removeValue(forKey: name) }
            if c.isEmpty { d.wrappedValue.removeValue(forKey: "clip_colors") } else { d.wrappedValue["clip_colors"] = .object(c) }
        }), size: 16, fallback: fallback, resetHelp: "Back to the screen's colour", presets: PartColor.presets)
    }
}

/// a part's size in percent; at `def` (the usual size, or the video's for a scene) the key is left out
struct SizeSlider: View {
    let d: Binding<Dict>
    let part: PartSize.Part
    var def: Double = 1

    var body: some View {
        ValueSlider(value: Binding(get: { (d.wrappedValue.num(part.key) ?? def) * 100 }, set: { v in
            let x = v.rounded() / 100
            if abs(x - def) < 1e-9 { d.wrappedValue.removeValue(forKey: part.key) } else { d.wrappedValue[part.key] = .number(x) }
        }), range: part.range, step: 5, defaultValue: def * 100, unit: "%")
    }
}

/// your defaults for new projects: the Look & settings page's settings (not the project's files),
/// kept in the app's preferences
enum Template {
    static let keys = ["type", "accent", "colors", "look", "boil", "peek_eye", "peek_size", "master", "gap", "fade", "fade_in",
                       "fps", "x264_preset", "crf"] + PartSize.all.map(\.key)

    static func of(_ top: Dict) -> Dict { top.filter { keys.contains($0.key) } }

    static var saved: Dict? {
        guard let data = UserDefaults.standard.data(forKey: "template"),
              case .object(let d) = try? JSONDecoder().decode(JSON.self, from: data) else { return nil }
        return d
    }

    static func save(_ t: Dict?) {
        if let t, let data = try? JSONEncoder().encode(JSON.object(t)) {
            UserDefaults.standard.set(data, forKey: "template")
        } else {
            UserDefaults.standard.removeObject(forKey: "template")
        }
    }

    /// a new plan's settings, with your defaults in place of Flipbook's
    static func apply(to top: inout Dict) {
        guard let t = saved else { return }
        for k in keys { top[k] = t[k] }
    }
}

/// the kinds of video a plan starts as (fltut/plan.py TYPES, "type" in the plan)
enum VideoType {
    static let all: [(String, String)] = [("tutorial", "Tutorial"), ("buildup", "Build-up"), ("showcase", "Showcase")]

    static func normal(_ t: String?) -> String { all.contains { $0.0 == t } ? t! : "tutorial" }

    /// what it is, in a line (setting up a project)
    static func blurb(_ t: String) -> String {
        switch t {
        case "buildup": return "The sounds stack up one by one, with no gaps, into the whole beat."
        case "showcase": return "The beat playing, over FL's playlist."
        default: return "Each instrument, loop and the drums on its own, then the whole beat."
        }
    }

    /// what the part of the song is for, in this kind of video
    static func sectionHelp(_ t: String) -> String {
        switch normal(t) {
        case "buildup": return "The sounds stack up from these bars, so pick where everything plays: usually the drop."
        case "showcase": return "The video plays these bars: usually the drop."
        default: return "Each instrument, loop and the drums gets its scene from these bars, so pick where everything plays: usually the drop."
        }
    }

    static func help(_ t: String?) -> String {
        switch normal(t) {
        case "buildup": return "The hook, then the sounds stacking up one by one with no gaps, into the whole beat."
        case "showcase": return "The hook, then the playlist of the part of the song, the whole beat playing."
        default: return "The hook, then each instrument, loop and the drums on its own, then the whole beat."
        }
    }
}

/// the video's accent colour and style, as the engine reads them (fltut/style.py: "accent", "look")
enum VideoLook {
    static let defaultAccent = "#ff2d6f"
    static let presets: [(String, String)] = [("#ff2d6f", "Pink"), ("#e8262b", "Red"), ("#ff6a13", "Orange"),
                                              ("#13a05a", "Green"), ("#2a62ff", "Blue"), ("#7b3cf0", "Violet")]
    static let looks: [(String, String)] = [("filled", "Filled"), ("outline", "Outline"), ("tint", "Tint"), ("mono", "Mono")]

    static func normal(_ look: String?) -> String { looks.contains { $0.0 == look } ? look! : "filled" }

    static func help(_ look: String?) -> String {
        switch normal(look) {
        case "outline": return "Clips, notes and the visualizer as outlines, with what's in them drawn in the colour. The hook is outlined too."
        case "tint": return "Pale blocks of the colour, with what's in them drawn in the colour itself."
        case "mono": return "Black ink, with the colour only on what's playing: the playhead, the notes that sound, the hook's key word."
        default: return "Solid blocks of the colour, with what's in them cut out in white."
        }
    }

    static func rgb(_ hex: String?) -> [Double]? {
        guard var h = hex?.trimmingCharacters(in: .whitespaces) else { return nil }
        if h.hasPrefix("#") { h.removeFirst() }
        if h.count == 3 { h = h.map { "\($0)\($0)" }.joined() }
        guard h.count == 6, let v = UInt32(h, radix: 16) else { return nil }
        return [Double(v >> 16 & 0xff), Double(v >> 8 & 0xff), Double(v & 0xff)]
    }

    static func color(_ hex: String?) -> Color {
        let c = rgb(hex) ?? rgb(defaultAccent)!
        return Color(red: c[0] / 255, green: c[1] / 255, blue: c[2] / 255)
    }

    static func hex(_ c: Color) -> String? {
        guard let n = NSColor(c).usingColorSpace(.sRGB) else { return nil }
        let v = [n.redComponent, n.greenComponent, n.blueComponent].map { Int(($0 * 255).rounded()).clamped(0, 255) }
        return String(format: "#%02x%02x%02x", v[0], v[1], v[2])
    }

    /// the hook's key word colour when the scene doesn't set one: a lighter tint of the accent (the
    /// accent itself in mono), as style.set_look works it out
    static func keyWordTint(accent: String?, look: String?) -> [Double] {
        let c = rgb(accent) ?? rgb(defaultAccent)!
        if normal(look) == "mono" { return c }
        if c == rgb(defaultAccent)! { return [255, 128, 168] }
        return c.map { ($0 + (255 - $0) * 0.395).rounded() }
    }
}

private extension Int {
    func clamped(_ lo: Int, _ hi: Int) -> Int { Swift.min(hi, Swift.max(lo, self)) }
}

/// a few accent colours as flat squares (the chosen one framed in ink), then any colour
struct AccentPicker: View {
    @Binding var hex: String?
    /// each square's side
    var size: CGFloat = 18
    /// what it is when it isn't set
    var fallback = VideoLook.defaultAccent
    var resetHelp = "Back to the pink"
    var presets = VideoLook.presets
    @State private var hovered: String?

    var body: some View {
        let current = (hex ?? fallback).lowercased()
        let custom = !presets.contains { $0.0 == current }
        HStack(spacing: 4) {
            ForEach(presets, id: \.0) { p in
                let on = p.0 == current
                Button { withAnimation(Motion.quick) { hex = p.0 } } label: {
                    Rectangle().fill(VideoLook.color(p.0)).frame(width: size, height: size)
                        .padding(3)
                        .overlay(Rectangle().strokeBorder(on ? Theme.ink : hovered == p.0 ? Color(white: 0.78) : .clear,
                                                          lineWidth: 1.5))
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help(p.1)
                .onHover { h in withAnimation(Motion.quick) { hovered = h ? p.0 : (hovered == p.0 ? nil : hovered) } }
                .accessibilityLabel(p.1)
                .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
            }
            Rectangle().fill(Theme.hair).frame(width: 1, height: size).padding(.horizontal, 6)
            Button {
                ColorPanelLink.shared.open(NSColor(VideoLook.color(current))) { c in
                    if let h = VideoLook.hex(Color(nsColor: c)) { hex = h }
                }
            } label: {
                ZStack {
                    Rectangle().fill(custom ? VideoLook.color(current) : hovered == "custom" ? Theme.hover : Theme.field)
                    if !custom {
                        Image(systemName: "eyedropper").font(.system(size: 9.5, weight: .semibold)).foregroundStyle(Theme.muted)
                    }
                }
                .frame(width: size, height: size)
                .padding(3)
                .overlay(Rectangle().strokeBorder(custom ? Theme.ink : hovered == "custom" ? Color(white: 0.78) : .clear,
                                                  lineWidth: 1.5))
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help("Any colour")
            .onHover { h in withAnimation(Motion.quick) { hovered = h ? "custom" : (hovered == "custom" ? nil : hovered) } }
            .accessibilityLabel("Any colour")
            if custom {
                Text(current.uppercased()).font(Theme.font(12, .medium)).foregroundStyle(Theme.muted)
                    .padding(.leading, 4)
            }
            if hex != nil {
                ResetButton(help: resetHelp) { hex = nil }.padding(.leading, 2)
            }
        }
    }
}

/// the shared colour panel, wired to one setter at a time (SwiftUI's own colour well is a rounded pill)
@MainActor
final class ColorPanelLink: NSObject {
    static let shared = ColorPanelLink()
    private var set: ((NSColor) -> Void)?

    func open(_ color: NSColor, set: @escaping (NSColor) -> Void) {
        let p = NSColorPanel.shared
        p.setTarget(nil)
        p.setAction(nil)
        p.showsAlpha = false
        p.isContinuous = true
        p.color = color
        self.set = set
        p.setTarget(self)
        p.setAction(#selector(changed(_:)))
        p.orderFront(nil)
    }

    /// stop sending colours (the panel stays open)
    func detach() {
        guard set != nil else { return }
        set = nil
        NSColorPanel.shared.setTarget(nil)
        NSColorPanel.shared.setAction(nil)
    }

    @objc private func changed(_ p: NSColorPanel) { set?(p.color) }
}

struct PathRow: View {
    let path: String?
    let empty: String
    var clear: (() -> Void)? = nil
    let choose: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Text(path.map { ($0 as NSString).lastPathComponent } ?? empty)
                .font(Theme.font(13)).foregroundStyle(path == nil ? Theme.faint : Theme.ink)
                .lineLimit(1).truncationMode(.middle)
                .frame(maxWidth: 380, alignment: .leading)
                .help(path.map { ($0 as NSString).abbreviatingWithTildeInPath } ?? "")
            Button("Choose…", action: choose).buttonStyle(FlatButtonStyle())
            if let path, FileManager.default.fileExists(atPath: path) {
                Button("Show") { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)]) }
                    .buttonStyle(.quiet).help("Show in Finder")
            }
            if let clear { Button("Clear", action: clear).buttonStyle(.quiet) }
        }
    }
}

/// who peeks in, in every project: Ziova (the eye, the only one with a pupil that follows what's
/// playing) or your own picture or GIF
struct MascotPicker: View {
    @State private var store = MascotStore.shared

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Segments(selection: Binding(get: { store.file == nil ? "ziova" : "own" }, set: { v in
                if v == "ziova" { store.clear() } else if store.file == nil { store.choose() }
            }), options: [("ziova", "Ziova"), ("own", "Your own")])
            if let f = store.file {
                HStack(spacing: 10) {
                    MascotThumb(path: f.path, version: store.version)
                    Text(f.lastPathComponent).font(Theme.font(13)).foregroundStyle(Theme.ink)
                        .lineLimit(1).truncationMode(.middle).frame(maxWidth: 220, alignment: .leading)
                    Button("Choose\u{2026}") { store.choose() }.buttonStyle(FlatButtonStyle())
                }
            }
            if let e = store.error {
                Text(e).font(Theme.font(11)).foregroundStyle(Theme.pinkDeep)
            }
            Text("The same in all your projects.").font(Theme.font(11)).foregroundStyle(Theme.faint)
        }
    }
}

/// your own mascot, the same in every project: a copy of the picture or GIF you chose, kept in
/// ~/Library/Application Support/Flipbook/Mascot, where the engine looks (fltut/mascot.py); none: Ziova
@Observable
final class MascotStore {
    static let shared = MascotStore()
    static let dir = Recents.dir.appendingPathComponent("Mascot", isDirectory: true)
    static let exts = ["png", "gif", "webp", "apng", "jpg", "jpeg"]

    private(set) var file: URL?
    /// goes up each time a file is chosen, so its picture reloads
    private(set) var version = 0
    private(set) var error: String?

    private init() { file = Self.find() }

    private static func find() -> URL? {
        let fm = FileManager.default
        let names = (try? fm.contentsOfDirectory(atPath: dir.path)) ?? []
        return names.sorted().first { !$0.hasPrefix(".") && exts.contains(($0 as NSString).pathExtension.lowercased()) }
            .map { dir.appendingPathComponent($0) }
    }

    func choose() {
        guard let p = chooseMascotFile() else { return }
        let fm = FileManager.default
        let src = URL(fileURLWithPath: p)
        let tmp = Recents.dir.appendingPathComponent("Mascot-new", isDirectory: true)
        do {
            try? fm.removeItem(at: tmp)
            try fm.createDirectory(at: tmp, withIntermediateDirectories: true)
            try fm.copyItem(at: src, to: tmp.appendingPathComponent(src.lastPathComponent))
            try? fm.removeItem(at: Self.dir)
            try fm.moveItem(at: tmp, to: Self.dir)
            error = nil
        } catch {
            self.error = "Couldn't keep a copy of \(src.lastPathComponent): \(error.localizedDescription)"
        }
        file = Self.find()
        version += 1
    }

    /// back to Ziova (the file you chose stays where it was)
    func clear() {
        try? FileManager.default.removeItem(at: Self.dir)
        file = nil
        error = nil
    }
}

/// your mascot, whole, on a light grey square
struct MascotThumb: View {
    let path: String
    var version = 0
    @State private var image: NSImage?

    var body: some View {
        ZStack {
            Rectangle().fill(Theme.field)
            if let image {
                Image(nsImage: image).resizable().aspectRatio(contentMode: .fit).padding(4)
            } else {
                Image(systemName: "photo").font(.system(size: 14)).foregroundStyle(Theme.faint)
            }
        }
        .frame(width: 38, height: 38)
        .task(id: "\(path)#\(version)") { image = NSImage(contentsOfFile: path) }
    }
}

func chooseMascotFile() -> String? {
    let p = NSOpenPanel()
    var types: [UTType] = [.png, .gif, .webP, .jpeg]
    if let apng = UTType(filenameExtension: "apng") { types.append(apng) }
    p.allowedContentTypes = types
    p.message = "Your mascot: a picture or a GIF. A PNG with a see-through background looks best."
    return p.runModal() == .OK ? p.url?.path : nil
}

// MARK: panels

func chooseProject(_ studio: Studio) {
    let p = NSOpenPanel()
    p.allowedContentTypes = [flpType]
    p.message = "Choose the FL Studio project this plan is for"
    if p.runModal() == .OK, let u = p.url {
        studio.top["project"] = .string(u.path)
        Task { await studio.inspect() }
    }
}

func chooseStems(_ studio: Studio) {
    let p = NSOpenPanel()
    p.canChooseDirectories = true
    p.canChooseFiles = false
    p.message = "Choose the folder with the FL stem exports"
    if p.runModal() == .OK, let u = p.url {
        studio.top["stems"] = .string(u.path)
        Task { await studio.inspect() }
    }
}

/// where the video goes: kept in the plan, so the next render (and the next time you open it) goes there too
@discardableResult
func chooseVideo(_ studio: Studio, rendering: Bool = false) -> Bool {
    let p = NSSavePanel()
    p.allowedContentTypes = [.mpeg4Movie]
    p.canCreateDirectories = true
    p.isExtensionHidden = false
    p.title = rendering ? "Make Video" : "Save Video To"
    p.message = "Choose where to save the video."
    p.prompt = rendering ? "Render" : "Choose"
    p.nameFieldStringValue = studio.defaultVideoURL.lastPathComponent
    p.directoryURL = studio.defaultVideoURL.deletingLastPathComponent()
    guard p.runModal() == .OK, let u = p.url else { return false }
    studio.top["video"] = .string(u.path)
    studio.videoURL = u
    return true
}

/// Render video: the first time (or when the folder it went to is gone, or `choosing`), ask where it goes
@MainActor
func renderVideo(_ studio: Studio, choosing: Bool = false) {
    guard !studio.busy, studio.hasPlan, studio.confirmMissing() else { return }
    let folderGone = studio.chosenVideoURL.map {
        !FileManager.default.fileExists(atPath: $0.deletingLastPathComponent().path)
    } ?? true
    if choosing || folderGone {
        guard chooseVideo(studio, rendering: true) else { return }
    }
    studio.render()
}

func openPlanPanel(_ studio: Studio) {
    let p = NSOpenPanel()
    p.allowedContentTypes = [.json, flpType]
    p.message = "Open a tutorial plan (.json), or an FL project (.flp) to start a new one"
    if p.runModal() == .OK, let u = p.url { studio.open(u) }
}

func newFromProjectPanel(_ studio: Studio) {
    let p = NSOpenPanel()
    p.allowedContentTypes = [flpType]
    p.message = "Choose an FL Studio project: the app plans the scenes for you"
    if p.runModal() == .OK, let u = p.url { studio.open(u) }
}

@discardableResult
func savePlan(_ studio: Studio, as: Bool = false) -> Bool {
    if !`as`, let u = studio.planURL {
        do { try studio.save(to: u); return true } catch { studio.alert = error.localizedDescription; return false }
    }
    let p = NSSavePanel()
    p.allowedContentTypes = [.json]
    let flp = URL(fileURLWithPath: studio.projectPath ?? NSHomeDirectory())
    p.nameFieldStringValue = studio.planURL?.lastPathComponent ?? (flp.deletingPathExtension().lastPathComponent + " tutorial.json")
    p.directoryURL = studio.planURL?.deletingLastPathComponent() ?? flp.deletingLastPathComponent()
    guard p.runModal() == .OK, let u = p.url else { return false }
    do { try studio.save(to: u); return true } catch { studio.alert = error.localizedDescription; return false }
}
