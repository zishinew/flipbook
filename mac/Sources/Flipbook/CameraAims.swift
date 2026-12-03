import SwiftUI

/// A camera scene's aims ("aims" in the plan, fltut/camview.py): the camera points at one pattern for
/// a while instead of its usual angles. Each is a track's pattern, when it starts and how long it holds.
struct CameraAims: View {
    let d: Binding<Dict>
    let info: ProjectInfo

    var body: some View {
        let s = d.wrappedValue
        let aims = s["aims"]?.array?.compactMap(\.object) ?? []
        let options = patterns(s)
        Field(label: "Aim at", help: "Point the camera at one pattern for a while, instead of its usual angles. It whips in, follows the pattern as it plays, and whips back out.") {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(Array(aims.enumerated()), id: \.offset) { i, a in
                    AimRow(aim: a, zero: (s.num("start_bar") ?? 0) * 4, options: options, set: { f in update(i, f) }, remove: { remove(i) })
                }
                if !options.isEmpty {
                    Menu {
                        ForEach(options, id: \.track) { o in
                            Button(o.label) { add(o) }
                        }
                    } label: {
                        Label(aims.isEmpty ? "Aim at a pattern" : "Aim at another", systemImage: "scope")
                    }
                    .menuStyle(.borderlessButton).fixedSize().font(Theme.font(13))
                } else if aims.isEmpty {
                    Text("No patterns play in these bars.").font(Theme.font(12)).foregroundStyle(Theme.muted)
                }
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

    private func add(_ o: Option) {
        var list = d.wrappedValue["aims"]?.array?.compactMap(\.object) ?? []
        // after the last one, else when the pattern comes in
        let after = list.map { ($0.num("at") ?? 0) + ($0.num("beats") ?? 8) }.max() ?? 0
        var a: Dict = ["track": .number(Double(o.track))]
        let at = list.isEmpty ? o.at : max(o.at, after)
        if at > 0 { a["at"] = .number(at) }
        list.append(a)
        withAnimation(Motion.snappy) { store(list) }
    }
}

/// one aim: which pattern, from when, for how long, how close
private struct AimRow: View {
    let aim: Dict
    /// the scene's start, in the song's beats: the aim shows in the song's bars like the rest of the editor
    let zero: Double
    let options: [CameraAims.Option]
    let set: ((inout Dict) -> Void) -> Void
    let remove: () -> Void
    @State private var hover = false

    var body: some View {
        let at = zero + (aim.num("at") ?? 0)
        let track = Int(aim.num("track") ?? 0)
        let opts = options.map { ($0.track, $0.label) } + (options.contains { $0.track == track } ? [] : [(track, "Track \(track + 1) (not shown)")])
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                FlatPicker(selection: Binding(get: { track }, set: { v in set { $0["track"] = .number(Double(v)); $0.removeValue(forKey: "bar") } }),
                           options: opts, width: 250)
                Spacer(minLength: 4)
                Button { remove() } label: { Image(systemName: "xmark").font(.system(size: 11, weight: .semibold)) }
                    .buttonStyle(.quiet).opacity(hover ? 1 : 0.35).help("Remove this aim")
            }
            HStack(spacing: 8) {
                Text("Bar").font(Theme.font(12)).foregroundStyle(Theme.muted)
                NumberField(value: Binding(get: { floor(at / 4) + 1 }, set: { v in setAt((v - 1) * 4 + at.truncatingRemainder(dividingBy: 4)) }),
                            range: (floor(zero / 4) + 1)...9999, width: 44)
                Text("beat").font(Theme.font(12)).foregroundStyle(Theme.muted)
                NumberField(value: Binding(get: { at.truncatingRemainder(dividingBy: 4) + 1 }, set: { v in setAt(floor(at / 4) * 4 + v - 1) }),
                            range: 1...4.75, step: 0.25, width: 46)
                Text("for").font(Theme.font(12)).foregroundStyle(Theme.muted)
                NumberField(value: Binding(get: { aim.num("beats") ?? 8 }, set: { v in
                    set { if v == 8 { $0.removeValue(forKey: "beats") } else { $0["beats"] = .number(max(0.25, v)) } }
                }), range: 0.25...512, step: 1, unit: "beats", width: 44)
            }
            HStack(spacing: 8) {
                Text("Closer").font(Theme.font(12)).foregroundStyle(Theme.muted)
                ValueSlider(value: Binding(get: { (aim.num("zoom") ?? 1) * 100 }, set: { v in
                    set { if abs(v - 100) < 0.5 { $0.removeValue(forKey: "zoom") } else { $0["zoom"] = .number((v / 5).rounded() * 5 / 100) } }
                }), range: 50...200, step: 5, defaultValue: 100, unit: "%")
            }
        }
        .padding(.vertical, 8).padding(.horizontal, 10)
        .background(Rectangle().fill(hover ? Theme.rail : Theme.field.opacity(0.6)))
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
    }

    /// `v` in the song's beats
    private func setAt(_ v: Double) {
        let at = v - zero
        set { if at <= 0 { $0.removeValue(forKey: "at") } else { $0["at"] = .number(at) } }
    }
}
