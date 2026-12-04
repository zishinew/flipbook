import AppKit
import AVFoundation
import SwiftUI

/// one meme + sound effect from fltut/assets/reactions (`fltut inspect --json`)
struct ReactionInfo: Decodable, Identifiable, Hashable {
    var name: String
    var sound: String
    var image: String?
    var seconds: Double
    var id: String { name }

    var title: String { name.replacingOccurrences(of: "_", with: " ") }
}

/// a scene's reactions: a meme comes in with its sound, when it's picked on a small FL playlist of the
/// scene, like overlays
struct ReactionsSection: View {
    let d: Binding<Dict>
    let info: ProjectInfo
    /// the scene's id, for its preview
    let target: String

    private var library: [ReactionInfo] { info.reactions ?? [] }

    var body: some View {
        let list = items
        EditorSection(title: "") {
            if library.isEmpty {
                Text("No reactions found. Put a sound and a picture with the same name in fltut/assets/reactions.")
                    .font(Theme.font(12)).foregroundStyle(Theme.faint)
            }
            ForEach(Array(list.enumerated()), id: \.offset) { i, r in
                VStack(alignment: .leading, spacing: 14) {
                    row(i, r)
                    when(i, r)
                    Field(label: "Comes in", help: "How it comes in and goes: pops in with a bounce, slides in from the nearest side, or none (it's just there)") {
                        Segments(selection: Binding(get: { r.str("enter") ?? "pop" }, set: { v in
                            update(i) { if v == "pop" { $0.removeValue(forKey: "enter") } else { $0["enter"] = .string(v) } }
                        }), options: [("pop", "Pop"), ("slide", "Slide"), ("cut", "None")])
                    }
                    spot(i, r)
                }
            }
            if !library.isEmpty {
                Field(label: list.isEmpty ? "Reaction" : "", help: list.isEmpty ? "A meme and its sound effect that pop in on this scene, like a reaction to the sound." : nil) {
                    Menu {
                        ForEach(library) { r in
                            Button(r.title) { add(r.name) }
                        }
                    } label: {
                        Label(list.isEmpty ? "Add a reaction" : "Add another", systemImage: "plus")
                    }
                    .menuStyle(.borderlessButton).fixedSize().font(Theme.font(13))
                }
            }
        }
    }

    // MARK: rows

    @ViewBuilder
    private func row(_ i: Int, _ r: Dict) -> some View {
        let name = r.str("name") ?? ""
        let lib = library.first { $0.name == name }
        let image = r.str("image") ?? lib?.image
        let sound = r.str("sound") ?? lib?.sound
        Field(label: "Reaction \(i + 1)") {
            HStack(alignment: .top, spacing: 14) {
                Thumb(path: image)
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 10) {
                        FlatPicker(selection: Binding(get: { name }, set: { v in
                            update(i) { $0["name"] = .string(v); $0.removeValue(forKey: "image"); $0.removeValue(forKey: "sound") }
                        }), options: library.map { ($0.name, $0.title) } + (lib == nil ? [(name, name.isEmpty ? "None" : name)] : []))
                        if let sound {
                            let playing = Audition.shared.playingPath == sound
                            Button { Audition.shared.toggle(sound) } label: {
                                Label(playing ? "Stop" : "Play", systemImage: playing ? "stop.fill" : "play.fill")
                            }
                            .buttonStyle(FlatButtonStyle())
                        }
                        Button { remove(i) } label: { Image(systemName: "xmark") }
                            .buttonStyle(.borderless).foregroundStyle(Theme.muted).help("Remove this reaction")
                    }
                    HStack(spacing: 8) {
                        Text("Volume").font(Theme.font(12)).foregroundStyle(Theme.muted)
                        NumberField(value: Binding(get: { r.num("db") ?? 0 }, set: { v in
                            update(i) { if v == 0 { $0.removeValue(forKey: "db") } else { $0["db"] = .number(v) } }
                        }), range: -24...12, step: 1, unit: "dB", width: 46)
                    }
                    HStack(spacing: 12) {
                        Button(r.str("image") == nil ? "Use my own picture…" : "Other picture…") { choose(i, "image") }
                        if r.str("image") != nil { Button("Back to the meme") { update(i) { $0.removeValue(forKey: "image") } } }
                        Button(r.str("sound") == nil ? "Own sound…" : "Other sound…") { choose(i, "sound") }
                        if r.str("sound") != nil { Button("Back to its sound") { update(i) { $0.removeValue(forKey: "sound") } } }
                    }
                    .buttonStyle(.text).font(Theme.font(12))
                }
            }
        }
    }

    /// when it's up: a pink window on the scene's bars (the song's, like FL's playlist), to drag about or
    /// by its edges. Stored in beats from the scene's start; how long only once its end is moved (until
    /// then, while its sound plays and a little after)
    @ViewBuilder
    private func when(_ i: Int, _ r: Dict) -> some View {
        let scene = d.wrappedValue
        let beat = info.beatSeconds
        let from = scene.num("start_bar") ?? 0, to = from + max(0.25, scene.num("bars") ?? 8)
        let s = min(to - 0.25, from + max(0, r.num("at") ?? 4) / 4)
        let n = r.num("beats") ?? 0
        let e = min(to, s + (n > 0 ? n / 4 : hold(r) / beat / 4))
        Field(label: "When", help: "Drag the pink window to when it's up, or its edges to when it comes in and goes, as in FL's playlist") {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 14) {
                    Text("\(barSpot(s)) \u{2192} \(barSpot(e).lowercased())")
                        .font(Theme.font(13)).monospacedDigit()
                    if n > 0 {
                        Button("As long as its sound") { update(i) { $0.removeValue(forKey: "beats") } }
                            .buttonStyle(.text).font(Theme.font(12))
                    }
                }
                TimeMap(info: scene.num("start_bar") != nil ? info : nil, from: from, to: to, start: s, end: e,
                        playhead: previewBar(target, from: from, to: to, beat: beat),
                        change: { a, b in
                            update(i) {
                                $0["at"] = .number(max(0, round4((a - from) * 4)))
                                if abs((b - a) - (e - s)) > 1e-6 { $0["beats"] = .number(max(0.25, round4((b - a) * 4))) }   // (not just moved)
                            }
                        },
                        settled: {                   // (where it was let go: the plan now, not this drawing of it)
                            guard items.indices.contains(i) else { return }
                            let now = items[i], t = max(0, now.num("at") ?? 4) * beat, n = now.num("beats") ?? 0
                            revealPreview(target, from: t, to: t + (n > 0 ? n * beat : hold(now)), settle: 0.15)
                        })
            }
        }
    }

    /// where it sits, how big and how it's turned: one of fltut's spots (under the picture finds the free
    /// space there), or just where you put it, by its middle; a size, or its own; turned to an angle, or
    /// leaning its own way
    @ViewBuilder
    private func spot(_ i: Int, _ r: Dict) -> some View {
        let own = r["where"]?.doubles.flatMap { $0.count == 2 ? $0 : nil }
        let named = { () -> String in let w = r.str("where") ?? "below"; return w == "bottom" ? "below" : w }()
        Field(label: "Where", help: own == nil ? (named == "below" ? "In the free space under the FL picture, so it never covers the notes" : nil) : nil) {
            FlatPicker(selection: Binding(get: { own == nil ? named : "own" }, set: { v in
                update(i) {
                    if v == "own" {
                        let c = Self.spots[named] ?? Self.spots["below"]!
                        $0["where"] = .array([.number(c.0), .number(c.1)])
                    } else if v == "below" { $0.removeValue(forKey: "where") } else { $0["where"] = .string(v) }
                }
            }), options: [("below", "Under the picture"), ("center", "Middle"), ("top", "Top"), ("left", "Left"),
                          ("right", "Right"), ("own", "Where I put it")])
        }
        if let own {
            Field(label: "Left – right", help: "Where its middle is, across the frame") {
                ValueSlider(value: place(i, own, 0), range: -25...125, step: 0.5, defaultValue: 50,
                            format: { along($0, "left", "right") })
            }
            Field(label: "Up – down", help: "Where its middle is, down the frame") {
                ValueSlider(value: place(i, own, 1), range: -25...125, step: 0.5, defaultValue: 50,
                            format: { along($0, "top", "bottom") })
            }
        }
        let sized = r.num("size")
        Field(label: "Size", help: "Against the usual. Until it's sized, each one is a little bigger or smaller its own way") {
            HStack(spacing: 12) {
                ValueSlider(value: Binding(get: { (sized ?? Self.usual) / Self.usual * 100 },
                                           set: { v in update(i) { $0["size"] = .number((Self.usual * v / 100).rounded()) } }),
                            range: 20...200, step: 1, format: { sized == nil ? "its own size" : "\(Int($0.rounded()))%" })
                if sized != nil {
                    ResetButton(help: "Back to its own size") { update(i) { $0.removeValue(forKey: "size") } }
                        .transition(.opacity)
                }
            }
            .animation(Motion.quick, value: sized == nil)
        }
        let turned = r.num("rotate")
        Field(label: "Turn", help: "Degrees, clockwise. Until it's turned, each one leans a little its own way") {
            HStack(spacing: 12) {
                ValueSlider(value: Binding(get: { turned ?? 0 }, set: { v in update(i) { $0["rotate"] = .number(v.rounded()) } }),
                            range: -180...180, step: 1, format: { turned == nil ? "its own lean" : "\(Int($0.rounded()))°" })
                if turned != nil {
                    ResetButton(help: "Back to leaning its own way") { update(i) { $0.removeValue(forKey: "rotate") } }
                        .transition(.opacity)
                }
            }
            .animation(Motion.quick, value: turned == nil)
        }
    }

    /// the middles of fltut's spots, as fractions of the frame (reactions.py's _centre): where your own starts
    private static let spots: [String: (Double, Double)] = [
        "below": (0.5, 0.76), "center": (0.5, 0.5), "top": (0.5, 0.3), "left": (0.32, 0.5), "right": (0.68, 0.5),
    ]

    /// one of your own spot's two numbers, in % of the frame
    private func place(_ i: Int, _ own: [Double], _ k: Int) -> Binding<Double> {
        Binding(get: { own[k] * 100 }, set: { v in
            var p = items.indices.contains(i) ? (items[i]["where"]?.doubles ?? own) : own     // (the plan now)
            guard p.count == 2 else { return }
            p[k] = round4(v / 100)
            update(i) { $0["where"] = .array(p.map { .number($0) }) }
        })
    }

    /// where along the frame, in words: "middle", "left 20", "right 35"
    private func along(_ v: Double, _ lo: String, _ hi: String) -> String {
        let d = v - 50
        if abs(d) < 0.25 { return "middle" }
        return "\(d < 0 ? lo : hi) \(Int(abs(d).rounded()))"
    }

    /// how long it's up when its end wasn't moved, in seconds (fltut's reactions: its sound and a little after)
    private func hold(_ r: Dict) -> Double {
        let name = r.str("name") ?? ""
        let secs = r.str("sound").map(Self.seconds) ?? library.first { $0.name == name }?.seconds ?? 0
        return max(0.9, secs + 0.3)
    }

    /// a sound file's length, in seconds (0 if it can't be read)
    private static var lengths: [String: Double] = [:]
    private static func seconds(_ path: String) -> Double {
        if let s = lengths[path] { return s }
        var s = 0.0
        if let f = try? AVAudioFile(forReading: URL(fileURLWithPath: path)), f.fileFormat.sampleRate > 0 {
            s = Double(f.length) / f.fileFormat.sampleRate
        }
        lengths[path] = s
        return s
    }

    // MARK: the plan

    /// the scene's reactions as dictionaries ("reaction": "name" reads as one, one bar in)
    private var items: [Dict] { Self.items(d.wrappedValue) }

    /// a scene's reactions (and its old single "reaction")
    static func items(_ s: Dict) -> [Dict] {
        if let a = s["reactions"]?.array {
            return a.compactMap { $0.object ?? $0.string.map { ["name": .string($0)] } }
        }
        if let n = s.str("reaction") { return [["name": .string(n)]] }
        return []
    }

    private func store(_ list: [Dict]) { Self.store(list, d) }

    static func store(_ list: [Dict], _ d: Binding<Dict>) {
        d.wrappedValue.removeValue(forKey: "reaction")
        if list.isEmpty { d.wrappedValue.removeValue(forKey: "reactions") }
        else { d.wrappedValue["reactions"] = .array(list.map { .object($0) }) }
    }

    /// put one where you dragged it on the preview (its middle, as fractions of the frame); with no size of its
    /// own, it keeps the size it was drawn (`drawn`, px), so it doesn't jump
    static func move(_ d: Binding<Dict>, _ i: Int, x: Double, y: Double, drawn: Double? = nil) {
        var list = items(d.wrappedValue)
        guard list.indices.contains(i) else { return }
        list[i]["where"] = .array([.number(round3(min(1.25, max(-0.25, x)))), .number(round3(min(1.25, max(-0.25, y))))])
        if let drawn, list[i]["size"] == nil { list[i]["size"] = .number(min(maxSize, max(minSize, drawn)).rounded()) }
        store(list, d)
    }

    /// its size from its corner on the preview (its longer side, px); one under the picture stays just where it
    /// is (`x`, `y`), else it'd shrink back to fit the space
    static func resize(_ d: Binding<Dict>, _ i: Int, size: Double, x: Double, y: Double) {
        var list = items(d.wrappedValue)
        guard list.indices.contains(i) else { return }
        list[i]["size"] = .number(min(maxSize, max(minSize, size)).rounded())
        let w = list[i].str("where") ?? "below"
        if list[i]["where"]?.doubles?.count != 2, w == "below" || w == "bottom" {
            list[i]["where"] = .array([.number(round3(x)), .number(round3(y))])
        }
        store(list, d)
    }

    /// a reaction's size (its longer side, px): fltut's usual, and as small and big as it goes here
    static let usual = 540.0, minSize = 108.0, maxSize = 1080.0

    private func update(_ i: Int, _ f: (inout Dict) -> Void) {
        var list = items
        guard list.indices.contains(i) else { return }
        f(&list[i])
        store(list)
    }

    private func add(_ name: String) {
        var list = items
        let last = list.last?.num("at") ?? 0
        list.append(["name": .string(name), "at": .number(list.isEmpty ? 4 : last + 8)])
        store(list)
    }

    private func remove(_ i: Int) {
        var list = items
        guard list.indices.contains(i) else { return }
        list.remove(at: i)
        store(list)
    }

    private func choose(_ i: Int, _ key: String) {
        let p = NSOpenPanel()
        p.allowedContentTypes = key == "image" ? [.image] : [.audio]
        p.directoryURL = Backend.repo.appendingPathComponent("fltut/assets/reactions")
        if p.runModal() == .OK, let u = p.url { update(i) { $0[key] = .string(u.path) } }
    }
}

/// the meme, small, square-cornered
private struct Thumb: View {
    let path: String?

    var body: some View {
        Group {
            if let path, let im = NSImage(contentsOfFile: path) {
                Image(nsImage: im).resizable().aspectRatio(contentMode: .fit)
            } else {
                Color(white: 0.94)
            }
        }
        .frame(width: 96, height: 72)
    }
}
