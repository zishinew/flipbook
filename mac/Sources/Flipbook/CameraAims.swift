import SwiftUI

/// A playlist scene's moves ("aims" in the plan, fltut/camview.py, fltut/zoomview.py): it zooms in on one
/// pattern (the camera also out to the whole playlist) for a while. Each has its window over the scene's
/// bars, like an overlay's, and whips there or glides (a smooth zoom, straight on).
struct CameraAims: View {
    let d: Binding<Dict>
    let info: ProjectInfo
    /// the preview's name for the scene (its id)
    var target: String?

    var body: some View {
        let s = d.wrappedValue
        let aims = s["aims"]?.array?.compactMap(\.object) ?? []
        let options = patterns(s)
        let flat = (s.str("style") ?? "flat") == "flat"
        let held = !flat && s.str("cam_between") == "all"
        Field(label: "Moves", help: flat
              ? "Zoom in on a track at the playhead for a while, sharp up close. Drag a move's window to when it's on."
              : held
              ? "Zoom in on a pattern for a while, then back out to the whole playlist. Drag a move's window to when it's on."
              : "Zoom in on a pattern, or out to the whole playlist, for a while, instead of the usual angles. Drag a move's window to when it's on.") {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(aims.enumerated()), id: \.offset) { i, a in
                    AimRow(aim: a, scene: s, info: info, target: target, options: options,
                           set: { f in update(i, f) }, remove: { remove(i) })
                }
                Menu {
                    if !held && !flat { Button("The whole playlist") { addWhole() } }
                    ForEach(options, id: \.track) { o in
                        Button(o.label) { add(o) }
                    }
                } label: {
                    Label(aims.isEmpty ? "Add a move" : "Add another", systemImage: "plus.magnifyingglass")
                }
                .menuStyle(.borderlessButton).fixedSize().font(Theme.font(13))
                .disabled(held && options.isEmpty)
            }
        }
    }

    struct Option {
        let track: Int
        let label: String
        /// beats from the scene's start that its first clip in the scene's bars comes in (0 if it's already playing)
        let at: Double
    }

    /// the tracks shown that play something in the scene's bars, named for their busiest pattern there
    private func patterns(_ s: Dict) -> [Option] {
        let start = s.num("start_bar") ?? 0, end = start + (s.num("bars") ?? 4)
        let shown = s["tracks"]?.ints.map(Set.init)
        return info.tracks.compactMap { t in
            guard shown?.contains(t.index) ?? true else { return nil }
            let here = t.clips.filter { $0.end > start && $0.start < end }
            guard let first = here.first else { return nil }
            var length: [String: Double] = [:]
            for c in here { length[c.name, default: 0] += min(c.end, end) - max(c.start, start) }
            let name = length.max { $0.value < $1.value }?.key ?? first.name
            return Option(track: t.index, label: "\(name)  ·  track \(t.index + 1)", at: max(0, (first.start - start) * 4))
        }
    }

    private func store(_ list: [Dict]) {
        if list.isEmpty { d.wrappedValue.removeValue(forKey: "aims") } else { d.wrappedValue["aims"] = .array(list.map { .object($0) }) }
    }

    private func update(_ i: Int, _ f: (inout Dict) -> Void) {
        var list = d.wrappedValue["aims"]?.array?.compactMap(\.object) ?? []
        guard list.indices.contains(i) else { return }
        f(&list[i])
        store(list)
    }

    private func remove(_ i: Int) {
        var list = d.wrappedValue["aims"]?.array?.compactMap(\.object) ?? []
        guard list.indices.contains(i) else { return }
        list.remove(at: i)
        withAnimation(Motion.snappy) { store(list) }
    }

    /// after the last one
    private var after: Double {
        (d.wrappedValue["aims"]?.array?.compactMap(\.object) ?? [])
            .map { ($0.num("at") ?? 0) + ($0.num("beats") ?? 8) }.max() ?? 0
    }

    private func add(_ o: Option) {
        var list = d.wrappedValue["aims"]?.array?.compactMap(\.object) ?? []
        // after the last one, else when the pattern comes in; over the whole playlist it glides in
        var a: Dict = ["track": .number(Double(o.track))]
        let at = list.isEmpty ? o.at : max(o.at, after)
        if at > 0 { a["at"] = .number(at) }
        if d.wrappedValue.str("cam_between") == "all" { a["glide"] = .number(4) }
        list.append(a)
        withAnimation(Motion.snappy) { store(list) }
    }

    private func addWhole() {
        var list = d.wrappedValue["aims"]?.array?.compactMap(\.object) ?? []
        var a: Dict = ["all": .bool(true), "glide": .number(4)]
        if after > 0 { a["at"] = .number(after) }
        list.append(a)
        withAnimation(Motion.snappy) { store(list) }
    }
}

/// one move: what it's on, when, how close, how it gets there
private struct AimRow: View {
    let aim: Dict
    let scene: Dict
    let info: ProjectInfo
    let target: String?
    let options: [CameraAims.Option]
    let set: ((inout Dict) -> Void) -> Void
    let remove: () -> Void
    @State private var hover = false

    var body: some View {
        let whole = aim.flag("all") == true
        let track = Int(aim.num("track") ?? 0)
        let flat = (scene.str("style") ?? "flat") == "flat"
        let held = !flat && scene.str("cam_between") == "all"
        var opts = options.map { ($0.track, $0.label) }
        if !whole && !options.contains(where: { $0.track == track }) { opts.append((track, "Track \(track + 1) (not shown)")) }
        if whole || (!held && !flat) { opts.insert((-1, flat ? "The whole playlist (the camera's)" : "The whole playlist"), at: 0) }
        // its window, in the song's bars like the rest of the editor; stored in beats from the scene's start
        let from = scene.num("start_bar") ?? 0, to = from + max(0.25, scene.num("bars") ?? 4)
        let s = min(to - 0.25, from + (aim.num("at") ?? 0) / 4)
        let e = min(to, s + (aim.num("beats") ?? 8) / 4)
        let beat = info.beatSeconds
        let glide = aim.num("glide") ?? 0
        return VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                FlatPicker(selection: Binding(get: { whole ? -1 : track }, set: { v in
                    set {
                        if v < 0 {
                            $0["all"] = .bool(true)
                            for k in ["track", "bar", "zoom"] { $0.removeValue(forKey: k) }
                            if $0["glide"] == nil { $0["glide"] = .number(4) }
                        } else {
                            $0.removeValue(forKey: "all"); $0.removeValue(forKey: "bar")
                            $0["track"] = .number(Double(v))
                        }
                    }
                }), options: opts, width: 250)
                Spacer(minLength: 4)
                Button { remove() } label: { Image(systemName: "xmark").font(.system(size: 11, weight: .semibold)) }
                    .buttonStyle(.quiet).opacity(hover ? 1 : 0.35).help("Remove this move")
            }
            Text("\(barSpot(s)) \u{2192} \(barSpot(e).lowercased())")
                .font(Theme.font(13)).monospacedDigit()
            TimeMap(info: info, from: from, to: to, start: s, end: e,
                    playhead: target.flatMap { previewBar($0, from: from, to: to, beat: beat) },
                    change: { a, b in
                        set {
                            let at = round4((a - from) * 4)
                            if at <= 0 { $0.removeValue(forKey: "at") } else { $0["at"] = .number(at) }
                            let n = max(0.25, round4((b - a) * 4))
                            if n == 8 { $0.removeValue(forKey: "beats") } else { $0["beats"] = .number(n) }
                        }
                    },
                    settled: {
                        guard let target else { return }
                        // to where it's got there
                        let t0 = (s - from) * 4 * beat
                        revealPreview(target, from: t0, to: (e - from) * 4 * beat, settle: glide / 2 * beat + 0.3)
                    })
            if !whole {
                HStack(spacing: 8) {
                    Text("Closer").font(Theme.font(12)).foregroundStyle(Theme.muted)
                    ValueSlider(value: Binding(get: { (aim.num("zoom") ?? 1) * 100 }, set: { v in
                        set { if abs(v - 100) < 0.5 { $0.removeValue(forKey: "zoom") } else { $0["zoom"] = .number((v / 5).rounded() * 5 / 100) } }
                    }), range: 50...200, step: 5, defaultValue: 100, unit: "%")
                }
            }
            HStack(spacing: 10) {
                Segments(selection: Binding(get: { glide > 0 }, set: { v in
                    set { if v { $0["glide"] = .number(4) } else { $0.removeValue(forKey: "glide") } }
                }), options: [(false, "Whip"), (true, "Glide")])
                if glide > 0 {
                    NumberField(value: Binding(get: { glide }, set: { v in set { $0["glide"] = .number(max(0.25, v)) } }),
                                range: 0.25...64, step: 1, unit: "beats", width: 44)
                        .transition(.opacity)
                }
            }
            .animation(Motion.quick, value: glide > 0)
            .help(flat ? "Whip: a quick zoom straight in. Glide: a smooth zoom, taking this long"
                  : "Whip: a quick cut there at an angle, like the camera's own. Glide: a smooth zoom, straight on, taking this long")
            if flat && !whole {
                Toggle("Names on the clips", isOn: Binding(get: { aim.flag("names") == true }, set: { v in
                    set { if v { $0["names"] = .bool(true) } else { $0.removeValue(forKey: "names") } }
                }))
                .toggleStyle(.square).font(Theme.font(12)).foregroundStyle(Theme.muted)
                .help("Each clip's name on it while it's in close")
            }
        }
        .padding(.vertical, 10).padding(.horizontal, 10)
        .background(Rectangle().fill(hover ? Theme.rail : Theme.field.opacity(0.6)))
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
    }
}
