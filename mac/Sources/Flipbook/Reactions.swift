import AppKit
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

/// a scene's reactions: a meme pops in with its sound, at a bar and beat of the scene
struct ReactionsSection: View {
    let d: Binding<Dict>
    let info: ProjectInfo

    private var library: [ReactionInfo] { info.reactions ?? [] }

    var body: some View {
        let list = items
        EditorSection(title: "") {
            if library.isEmpty {
                Text("No reactions found. Put a sound and a picture with the same name in fltut/assets/reactions.")
                    .font(Theme.font(12)).foregroundStyle(Theme.faint)
            }
            ForEach(Array(list.enumerated()), id: \.offset) { i, r in
                row(i, r)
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
        let zero = (d.wrappedValue.num("start_bar") ?? 0) * 4      // the song's bars, like FL's playlist
        let at = zero + (r.num("at") ?? 4)
        let bars = max(1, d.wrappedValue.num("bars") ?? 8)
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
                        Text("Bar").font(Theme.font(12)).foregroundStyle(Theme.muted)
                        NumberField(value: Binding(get: { floor(at / 4) + 1 }, set: { v in
                            update(i) { $0["at"] = .number(max(0, (v - 1) * 4 + at.truncatingRemainder(dividingBy: 4) - zero)) }
                        }), range: (floor(zero / 4) + 1)...(floor(zero / 4) + ceil(bars)), width: 44)
                        Text("beat").font(Theme.font(12)).foregroundStyle(Theme.muted)
                        NumberField(value: Binding(get: { at.truncatingRemainder(dividingBy: 4) + 1 }, set: { v in
                            update(i) { $0["at"] = .number(max(0, floor(at / 4) * 4 + v - 1 - zero)) }
                        }), range: 1...4.75, step: 0.25, width: 46)
                    }
                    HStack(spacing: 8) {
                        Text("Volume").font(Theme.font(12)).foregroundStyle(Theme.muted)
                        NumberField(value: Binding(get: { r.num("db") ?? 0 }, set: { v in
                            update(i) { if v == 0 { $0.removeValue(forKey: "db") } else { $0["db"] = .number(v) } }
                        }), range: -24...12, step: 1, unit: "dB", width: 46)
                        FlatPicker(selection: Binding(get: { let w = r.str("where") ?? "below"; return w == "bottom" ? "below" : w }, set: { v in
                            update(i) { if v == "below" { $0.removeValue(forKey: "where") } else { $0["where"] = .string(v) } }
                        }), options: [("below", "Under the picture"), ("center", "Middle"), ("top", "Top"), ("left", "Left"), ("right", "Right")])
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

    // MARK: the plan

    /// the scene's reactions as dictionaries ("reaction": "name" reads as one, one bar in)
    private var items: [Dict] {
        let s = d.wrappedValue
        if let a = s["reactions"]?.array {
            return a.compactMap { $0.object ?? $0.string.map { ["name": .string($0)] } }
        }
        if let n = s.str("reaction") { return [["name": .string(n)]] }
        return []
    }

    private func store(_ list: [Dict]) {
        d.wrappedValue.removeValue(forKey: "reaction")
        if list.isEmpty { d.wrappedValue.removeValue(forKey: "reactions") }
        else { d.wrappedValue["reactions"] = .array(list.map { .object($0) }) }
    }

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
