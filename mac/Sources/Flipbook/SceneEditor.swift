import SwiftUI

let kindNames = ["playlist": "Playlist", "pianoroll": "Piano roll", "waveform": "Sample"]

/// a scene's settings in four tabs, each named for what you're thinking about: how it looks, what
/// you hear, how it starts and ends, and what's added on top
enum SceneTab: String { case picture, sound, transition, extras }

struct SceneEditor: View {
    @Environment(Studio.self) private var studio
    let id: UUID
    @AppStorage("sceneTab.v2") private var tab: SceneTab = .picture      // stays put as you go from scene to scene
    @State private var editingJSON = false

    var body: some View {
        let d = studio.scene(id)
        let s = d.wrappedValue
        let kind = s.str("kind") ?? "playlist"
        let n = (studio.index(of: id) ?? 0) + 1
        let extras = (s["reactions"]?.array?.count ?? 0) + (s["overlays"]?.array?.count ?? 0)
            + (kind == "playlist" && s.flag("visualizer") == true ? 1 : 0) + (kind == "playlist" && s.flag("flower") == true ? 1 : 0)
        VStack(alignment: .leading, spacing: 30) {
            header(d, kind: kind)
            if let info = studio.info {
                SongSection(d: d, info: info, kind: kind)
                VStack(alignment: .leading, spacing: 26) {
                    TabStrip(selection: $tab, tabs: [(.picture, "Picture"), (.sound, "Sound"), (.transition, "In & out"),
                                                     (.extras, studio.missing(in: .scene(id)) ? "Extras  \u{26A0}\u{FE0E}" : extras > 0 ? "Extras  \(extras)" : "Extras")])
                    ZStack(alignment: .topLeading) {       // (the tabs fade over each other, not stack)
                        VStack(alignment: .leading, spacing: 30) {    // (a tab with several sections lays them out)
                            switch tab {
                            case .picture: PictureSection(d: d, info: info, kind: kind, id: id)
                            case .sound: SoundSection(d: d, info: info, kind: kind, plan: studio.topBinding, id: id)
                            case .transition: TransitionSection(d: d, info: info, first: n == 1, plan: studio.topBinding)
                            case .extras: ExtrasSection(d: d, info: info, kind: kind, id: id)
                            }
                        }
                        .id(tab)
                        .transition(.asymmetric(insertion: .opacity.combined(with: .offset(y: 6)), removal: .opacity))
                    }
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                }
            } else {
                ProjectMissing()
            }
        }
        .sheet(isPresented: $editingJSON) { SceneJSONSheet(d: d) }
        // a piano roll's patterns follow the sounds it plays (and the bars, when they move)
        .onChange(of: SoundsKey(id: id, audio: s["audio"], start: s["start_bar"], bars: s["bars"])) { old, new in
            guard old.id == new.id, let info = studio.info else { return }
            var t = d.wrappedValue
            var moved = old.start != new.start || old.bars != new.bars
            if old.audio != new.audio, moveToNewSounds(&t, before: old.audio?.ints ?? [], info: info) { moved = true }
            followSounds(&t, info: info, barsMoved: moved)
            if t != d.wrappedValue { d.wrappedValue = t }
        }
    }

    private func header(_ d: Binding<Dict>, kind: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .center, spacing: 16) {
                Text(studio.videoNumber(id).map { "SCENE \($0)" } ?? "LEFT OUT")
                    .font(Theme.font(11, .semibold)).tracking(1.2)
                    .foregroundStyle(studio.included(id) ? Theme.pink : Theme.muted)
                Spacer()
                Toggle("In the video", isOn: Binding(get: { studio.included(id) }, set: { v in withAnimation(Motion.fade) { studio.setIncluded(id, v) } }))
                    .toggleStyle(.square).font(Theme.font(12)).foregroundStyle(Theme.muted)
                    .help("Untick to leave this scene out of the video (it stays in the plan)")
                Menu {
                    Button("Play in Preview") { studio.playInPane(id.uuidString) }.disabled(studio.clipBusy)
                    Button("Listen From Here") { studio.listenNow(from: id) }.disabled(studio.busy)
                    Divider()
                    Button("Duplicate") { studio.duplicate(id) }
                    Button("Edit as JSON…") { editingJSON = true }
                    Divider()
                    Button("Delete Scene", role: .destructive) { studio.delete(id) }
                } label: {
                    Image(systemName: "ellipsis").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.muted)
                }
                .menuStyle(.borderlessButton).menuIndicator(.hidden).fixedSize()
                .help("More for this scene")
            }
            TextField("Title", text: d.text("title"), axis: .vertical)
                .textFieldStyle(.plain)
                .font(Theme.font(30, .medium))
                .lineLimit(1...3)
                .help("Option-Return starts a new line")
            TextField("Subtitle or credit, e.g. @yourname", text: d.text("subtitle"))
                .textFieldStyle(.plain)
                .font(Theme.font(16))
                .foregroundStyle(Theme.muted)
        }
    }
}

private struct SoundsKey: Equatable {
    var id: UUID
    var audio: JSON?, start: JSON?, bars: JSON?
}

/// A sound just ticked that plays nowhere in the scene's bars moves the bars to the first place it
/// plays (onto the start of the 4-bar phrase it falls in, when that still holds it). True if they moved.
func moveToNewSounds(_ s: inout Dict, before: [Int], info: ProjectInfo) -> Bool {
    guard let now = s["audio"]?.ints else { return false }
    let added = now.filter { !before.contains($0) }.compactMap(info.channel)
    let start = s.num("start_bar") ?? 0, bars = s.num("bars") ?? 4
    guard !added.isEmpty, !added.contains(where: { $0.plays(from: start, bars: bars) }),
          let first = added.compactMap(\.firstBar).min() else { return false }
    let phrase = (first / 4).rounded(.down) * 4
    var to = first < phrase + bars ? phrase : first.rounded(.down)
    to = max(0, min(to, max(0, info.song_bars.rounded(.up) - bars)))
    guard to != start else { return false }
    s["start_bar"] = .number(to)
    return true
}

/// the patterns a piano roll scene shows, top to bottom ("patterns", else the one "pattern")
func scenePatterns(_ s: Dict) -> [Int] {
    if let a = s["patterns"]?.ints, !a.isEmpty { return a }
    return s.num("pattern").map { [Int($0)] } ?? []
}

/// writes them back: "pattern" is always the first (older plans read that), "patterns" only for several
func storePatterns(_ s: inout Dict, _ ids: [Int]) {
    var seen = Set<Int>()
    let ids = ids.filter { seen.insert($0).inserted }
    guard let first = ids.first else { return }
    s["pattern"] = .number(Double(first))
    if ids.count > 1 { s["patterns"] = .ints(ids) } else { s.removeValue(forKey: "patterns") }
}

/// A piano roll scene's patterns follow the sounds it plays (its chosen sounds): each one with notes
/// shows the pattern of its the playlist plays most in the scene's bars (else its busiest), and
/// patterns none of whose sounds play any more go. A pattern already showing a sound stays (so one
/// picked by hand sticks), unless the bars moved off it onto another of that sound's patterns.
func followSounds(_ s: inout Dict, info: ProjectInfo, barsMoved: Bool) {
    guard s.str("kind") == "pianoroll", let chosen = s["audio"]?.ints, !chosen.isEmpty else { return }
    let start = s.num("start_bar") ?? 0, bars = s.num("bars") ?? 4
    let plays = { (id: Int) in info.playing(id, from: start, bars: bars) }
    let before = scenePatterns(s)
    var ids = before.filter { info.pattern($0).map { !Set($0.channels).isDisjoint(with: chosen) } ?? false }
    for ch in chosen {
        let mine = info.patterns.filter { $0.channels.contains(ch) }
        guard let best = mine.max(by: { (plays($0.id), $0.notes ?? 0) < (plays($1.id), $1.notes ?? 0) }) else { continue }
        if let i = ids.firstIndex(where: { info.pattern($0)?.channels.contains(ch) == true }) {
            if barsMoved, ids[i] != best.id, plays(ids[i]) == 0, plays(best.id) > 0 { ids[i] = best.id }
        } else {
            ids.append(best.id)
        }
    }
    guard !ids.isEmpty else { return }                // (none of the sounds has notes: keep what's shown)
    storePatterns(&s, ids)
    let shown = Set(scenePatterns(s).compactMap(info.pattern).flatMap(\.channels))
    let notes = chosen.filter(shown.contains)
    if !notes.isEmpty { s["channels"] = .ints(notes) }
    // a title that was just the old pattern's name follows it
    if before.count == 1, ids.count == 1, before != ids, let o = info.pattern(before[0]), let n = info.pattern(ids[0]),
       (s.str("title") ?? "").lowercased() == o.name.lowercased() {
        s["title"] = .string(n.name.lowercased())
    }
}

struct ProjectMissing: View {
    @Environment(Studio.self) private var studio
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if studio.infoError != nil || studio.projectPath == nil {
                Text("Can't read the FL project").font(Theme.font(15, .semibold))
                Text(studio.infoError ?? "This plan has no project.").font(Theme.font(12)).foregroundStyle(Theme.muted)
                Button("Choose the .flp…") { chooseProject(studio) }.buttonStyle(FlatButtonStyle())
            } else {
                HStack(spacing: 10) {
                    ProgressView().controlSize(.small)
                    Text("Reading the FL project…").font(Theme.font(13)).foregroundStyle(Theme.muted)
                }
            }
        }
    }
}

// MARK: song section

struct SongSection: View {
    let d: Binding<Dict>
    let info: ProjectInfo
    let kind: String

    var body: some View {
        let s = d.wrappedValue
        let isSample = s.str("audio") == "sample"
        EditorSection(title: "Part of the song") {
            if isSample {
                Field(label: "Starts", help: "Plays the sample file itself, from this many seconds in.") {
                    NumberField(value: d.number("sample_offset", 0, dropDefault: true), range: 0...600, step: 0.5, unit: "s")
                }
                Field(label: "Length") {
                    NumberField(value: d.number("bars", 4), range: 1...128, unit: "bars")
                }
            } else {
                SongMap(info: info, start: d.number("start_bar", 0), bars: d.number("bars", 4),
                        lit: litTracks(s), marker: s.num("drop_fx_bar"))
                    .help("Drag the pink window to pick the bars, or its right edge to change the length. Pink clips are what you'll hear.")
                HStack(spacing: 22) {
                    HStack(spacing: 8) {
                        Text("From bar").font(Theme.font(13)).foregroundStyle(Theme.muted)
                        NumberField(value: Binding(get: { (s.num("start_bar") ?? 0) + 1 },
                                                   set: { d.wrappedValue["start_bar"] = .number(max(0, $0 - 1)) }),
                                    range: 1...max(1, ceil(info.song_bars)))
                    }
                    HStack(spacing: 8) {
                        Text("for").font(Theme.font(13)).foregroundStyle(Theme.muted)
                        NumberField(value: d.number("bars", 4), range: 1...max(1, ceil(info.song_bars)), unit: "bars")
                    }
                    let secs = (s.num("bars") ?? 4) * info.sec_per_bar
                    Text(String(format: "%.1f s", secs))
                        .font(Theme.font(13)).monospacedDigit().foregroundStyle(Theme.faint)
                        .contentTransition(.numericText(value: secs))
                        .animation(Motion.snappy, value: secs)
                }
            }
        }
    }

    private func litTracks(_ s: Dict) -> Set<Int> {
        let heard: Set<Int>
        switch s["audio"] {
        case .string("mix")?, nil: heard = Set(info.channels.map(\.index))
        case .string("sample")?: heard = [s.num("channel").map { Int($0) } ?? -1]
        default: heard = Set(s["audio"]?.ints ?? [])
        }
        return Set(info.tracks.filter { !heard.isDisjoint(with: $0.channels) }.map(\.index))
    }
}

// MARK: sound

struct SoundSection: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>
    let info: ProjectInfo
    let kind: String
    let plan: Binding<Dict>
    var id: UUID?

    private enum Source: String { case mix, sounds, sample }

    var body: some View {
        let s = d.wrappedValue
        let source: Source = s.str("audio") == "mix" || s["audio"] == nil ? .mix : (s.str("audio") == "sample" ? .sample : .sounds)
        EditorSection(title: "") {
            Field(label: "Plays") {
                VStack(alignment: .leading, spacing: 14) {
                    Segments(selection: Binding<Source>(get: { source }, set: { setSource($0) }), options: [(Source.mix, "Full mix"), (Source.sounds, "Chosen sounds")] + (kind == "waveform" ? [(Source.sample, "Raw sample")] : []))
                    if source == .sounds {
                        VStack(alignment: .leading, spacing: 10) {
                            let chosen = s["audio"]?.ints ?? []
                            HStack(spacing: 14) {
                                Text("\(chosen.count) of \(info.channels.count) sounds")
                                    .font(Theme.font(12)).foregroundStyle(Theme.muted)
                                if kind == "playlist", let tr = s["tracks"]?.ints, !tr.isEmpty {
                                    Button("Match the tracks shown") {
                                        let chans = Set(info.tracks.filter { tr.contains($0.index) }.flatMap(\.channels))
                                        d.wrappedValue["audio"] = .ints(chans.sorted())
                                    }.buttonStyle(.text).font(Theme.font(12))
                                }
                            }
                            ChannelPicker(selection: d.ints("audio"), channels: info.channels,
                                          window: (s.num("start_bar") ?? 0, s.num("bars") ?? 4))
                        }
                    }
                }
            }
            if source == .sounds, let id, (studio.index(of: id) ?? 0) > 0 {
                Field(label: "Build-up", help: "Plays over everything the scene before it plays, with no gap between them: a beat that builds up a sound at a time.") {
                    VStack(alignment: .leading, spacing: 6) {
                        Toggle("Over the scene before", isOn: Binding(get: { s.flag("stack") == true }, set: { v in
                            if v { d.wrappedValue["stack"] = .bool(true); d.wrappedValue["seamless"] = .bool(true) }
                            else { d.wrappedValue.removeValue(forKey: "stack") }
                        }))
                        .toggleStyle(.square).font(Theme.font(13))
                        if s.flag("stack") == true {
                            let all = studio.playing(id)
                            let extra = (all?.ints.map(Set.init)?.subtracting(s["audio"]?.ints ?? []).count) ?? 0
                            Text(all?.string == "mix" ? "Over the full mix" : extra == 0 ? "Nothing else plays under it"
                                 : "Plus \(extra) sound\(extra == 1 ? "" : "s") from the scenes before")
                                .font(Theme.font(12)).foregroundStyle(Theme.muted)
                        }
                    }
                }
            }
            if source != .mix {
                Field(label: "Master chain") {
                    Toggle("Through my master chain", isOn: d.flag("master", plan.wrappedValue.flag("master") ?? true))
                        .toggleStyle(.square).font(Theme.font(13))
                }
            }
            Field(label: "Volume", help: "On top of the automatic level matching. Listen to check it against the other scenes.") {
                ValueSlider(value: d.number("gain_db", 0, dropDefault: true), range: -18...12, step: 0.5, defaultValue: 0, unit: "dB")
            }
        }
    }

    private func setSource(_ v: Source) {
        let s = d.wrappedValue
        switch v {
        case .mix: d.wrappedValue["audio"] = .string("mix")
        case .sample: d.wrappedValue["audio"] = .string("sample")
        case .sounds:
            var chans: [Int] = []
            if kind == "pianoroll" { chans = s["channels"]?.ints ?? [] }
            else if kind == "waveform", let c = s.num("channel") { chans = [Int(c)] }
            else if let tr = s["tracks"]?.ints { chans = Set(info.tracks.filter { tr.contains($0.index) }.flatMap(\.channels)).sorted() }
            d.wrappedValue["audio"] = .ints(chans)
        }
    }
}

// MARK: picture

struct PictureSection: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>
    let info: ProjectInfo
    let kind: String
    var id: UUID?
    @AppStorage("fineTune") private var fineTune = false
    @AppStorage("sceneSizes") private var showSizes = false
    @AppStorage("sceneColours") private var showColours = false

    var body: some View {
        EditorSection(title: "") {
            Field(label: "Screen") {
                Segments(selection: Binding(get: { kind }, set: { setKind($0) }), options: [("playlist", "Playlist"), ("pianoroll", "Piano roll"), ("waveform", "Sample waveform")])
            }
            switch kind {
            case "pianoroll": pianoRoll
            case "waveform": waveform
            default: playlist
            }
            if !(kind == "playlist" && d.wrappedValue.str("style") == "3d") { sizes; colours }   // (3D has its own page)
        }
    }

    /// this scene's sizes: the video's (Look & settings) unless it has its own
    @ViewBuilder private var sizes: some View {
        let s = d.wrappedValue
        let parts = [PartSize.title, PartSize.credit, PartSize.screen]
        let screen = ["pianoroll": "Piano roll", "waveform": "Waveform"][kind] ?? "Playlist"
        Folded(title: "Sizes", open: $showSizes, changed: parts.contains { s[$0.key] != nil }) {
            ForEach(parts, id: \.key) { part in
                Field(label: part.key == PartSize.screen.key ? screen : part.label) {
                    SizeSlider(d: d, part: part, def: studio.top.num(part.key) ?? 1)
                }
            }
        }
        .padding(.top, kind == "playlist" ? 0 : 4)
    }

    /// this scene's colours: the video's (Look & settings) unless it has its own
    @ViewBuilder private var colours: some View {
        let parts = [PartColor.title, PartColor.credit, PartColor.screen]
        let screen = ["pianoroll": "Piano roll", "waveform": "Waveform"][kind] ?? "Playlist"
        let own = d.wrappedValue["colors"]?.object ?? [:]
        Folded(title: "Colours", open: $showColours, changed: parts.contains { own[$0.key] != nil }) {
            ForEach(parts, id: \.key) { part in
                Field(label: part.key == PartColor.screen.key ? screen : part.label) {
                    PartColorPicker(d: d, part: part.key, fallback: PartColor.video(studio.top, part.key))
                }
            }
        }
    }

    @ViewBuilder private var playlist: some View {
        let s = d.wrappedValue
        let style = s.str("style") ?? "flat"
        Field(label: "Look", help: style == "cam" ? "Filmed by a camera: close angles that punch on the kick and tilt on the clap."
              : style == "3d" ? "Rendered in Blender (slow)." : "The flat FL playlist sliding in.") {
            Segments(selection: Binding(get: { style }, set: { v in
                if v == "flat" { d.wrappedValue.removeValue(forKey: "style") } else { d.wrappedValue["style"] = .string(v) }
            }), options: [("flat", "Flat"), ("cam", "Camera"), ("3d", "3D")])
        }
        let held = style == "cam" && s.str("cam_between") == "all"
        if style == "cam" {
            Field(label: "Camera", help: held ? "The whole playlist, straight on, the way FL zooms out: add moves to zoom in on a pattern for a while."
                  : "New angles, cutting on the bar, closer or further back.") {
                Segments(selection: Binding(get: { held }, set: { v in
                    if v { d.wrappedValue["cam_between"] = .string("all") } else { d.wrappedValue.removeValue(forKey: "cam_between") }
                }), options: [(false, "Angles"), (true, "Whole playlist")])
            }
        }
        if style != "flat" && !held {
            Field(label: "New angle every") {
                NumberField(value: d.number("shot_bars", 2), range: 0.5...16, step: 0.5, unit: "bars")
            }
        }
        if style == "cam" && !held {
            Field(label: "How close", help: "Further back shows more of the playlist") {
                ValueSlider(value: Binding(get: { (s.num("cam_zoom") ?? 1) * 100 }, set: { v in
                    if abs(v - 100) < 0.5 { d.wrappedValue.removeValue(forKey: "cam_zoom") } else { d.wrappedValue["cam_zoom"] = .number((v / 5).rounded() * 5 / 100) }
                }), range: 50...200, step: 5, defaultValue: 100, unit: "%")
            }
        }
        if style == "flat" {
            let zoom = s.num("view_zoom") ?? 1
            Field(label: "How close", help: "Closer shows fewer tracks, bigger, round the playhead. Moves zoom in from here.") {
                ValueSlider(value: Binding(get: { zoom * 100 }, set: { v in
                    if v < 100.5 { d.wrappedValue.removeValue(forKey: "view_zoom") } else { d.wrappedValue["view_zoom"] = .number((v / 5).rounded() * 5 / 100) }
                }), range: 100...400, step: 5, defaultValue: 100, unit: "%")
            }
            if zoom > 1 || !(s["aims"]?.array?.isEmpty ?? true) {
                Field(label: "Zoom height", help: "Where it zooms round, from the top track (0) to the bottom one (100). That spot stays put, and moves bring their track to it.") {
                    ValueSlider(value: Binding(get: { (s.num("view_y") ?? 0.5) * 100 }, set: { v in
                        if abs(v - 50) < 0.5 { d.wrappedValue.removeValue(forKey: "view_y") } else { d.wrappedValue["view_y"] = .number(v.rounded() / 100) }
                    }), range: 0...100, step: 1, defaultValue: 50, unit: "%")
                }
                .transition(.reveal)
            }
        }
        if style == "cam" || style == "flat" { CameraAims(d: d, info: info, target: id?.uuidString) }
        let allTracks = s["tracks"] == nil || s.str("tracks") == "all"
        Field(label: "Tracks shown") {
            Segments(selection: Binding(get: { allTracks }, set: { all in
                if all { d.wrappedValue["tracks"] = .string("all") }
                else {
                    let heard = Set(s["audio"]?.ints ?? [])
                    let pick = info.tracks.filter { !heard.isDisjoint(with: $0.channels) }.map(\.index)
                    d.wrappedValue["tracks"] = .ints(pick.isEmpty ? info.tracks.map(\.index) : pick)
                }
            }), options: [(true, "All tracks"), (false, "Chosen tracks")])
        }
        if !allTracks {
            VStack(alignment: .leading, spacing: 10) {
                if let heard = s["audio"]?.ints {
                    Button("Match the sounds playing") {
                        let h = Set(heard)
                        d.wrappedValue["tracks"] = .ints(info.tracks.filter { !h.isDisjoint(with: $0.channels) }.map(\.index))
                    }.buttonStyle(.text).font(Theme.font(12))
                }
                TrackPicker(selection: d.ints("tracks"), info: info)
            }
            .padding(.leading, Theme.labelWidth + 16)
        }
        let tuned = (s.num("playhead") ?? 0.33) != 0.33 || (s.num("visible_bars") ?? 3) != 3 || (s.num("title_gap") ?? 26) != 26
        Folded(title: "Fine-tune", open: $fineTune, changed: tuned) {
            Field(label: "Playhead at") {
                ValueSlider(value: d.number("playhead", 0.33, dropDefault: true), range: 0...0.6, defaultValue: 0.33) { v in
                    v < 0.08 ? "far left" : v < 0.25 ? "left" : v < 0.42 ? "a third in" : "middle"
                }
            }
            Field(label: "Bars on screen") {
                NumberField(value: d.number("visible_bars", 3, dropDefault: true), range: 1...16, step: 0.5, unit: "bars")
            }
            Field(label: "Room under title") {
                ValueSlider(value: d.number("title_gap", 26, dropDefault: true), range: 0...160, step: 2, defaultValue: 26, unit: "px")
            }
        }
        .padding(.top, 4)
    }

    @ViewBuilder private var pianoRoll: some View {
        let s = d.wrappedValue
        let ids = scenePatterns(s)
        let follows = s["audio"]?.ints != nil
        Field(label: ids.count > 1 ? "Patterns" : "Pattern",
              help: follows ? "Follows the sounds this scene plays: the pattern each one plays in these bars. Two or more stack, one above the other."
                            : "Two or more stack, one above the other, scrolling together.") {
            VStack(alignment: .leading, spacing: 8) {
                ForEach(Array(ids.enumerated()), id: \.offset) { i, pid in
                    HStack(spacing: 10) {
                        FlatPicker(selection: Binding(get: { pid }, set: { setPattern(at: i, $0) }), options: info.patterns.map { ($0.id, $0.name) }, width: 300)
                        if ids.count > 1 {
                            Button { showPatterns(ids.enumerated().filter { $0.offset != i }.map(\.element)) } label: {
                                Image(systemName: "xmark")
                            }
                            .buttonStyle(.borderless).foregroundStyle(Theme.muted).help("Stop showing this pattern")
                        }
                    }
                }
                Menu {
                    ForEach(info.patterns.filter { !ids.contains($0.id) }) { p in
                        Button(p.name) { showPatterns(ids + [p.id]) }
                    }
                } label: {
                    Label("Show another pattern", systemImage: "plus")
                }
                .menuStyle(.borderlessButton).fixedSize().font(Theme.font(13))
            }
        }
        let several = ids.compactMap(info.pattern).flatMap(\.channels)
        if ids.contains(where: { (info.pattern($0)?.channels.count ?? 0) > 1 }) {
            Field(label: "Notes from") {
                ChannelPicker(selection: d.ints("channels"), channels: info.channels.filter { several.contains($0.index) })
            }
        }
        Field(label: "Bars on screen") {
            NumberField(value: d.number("visible_bars", 2, dropDefault: true), range: 1...16, step: 0.5, unit: "bars")
        }
    }

    @ViewBuilder private var waveform: some View {
        let s = d.wrappedValue
        let ch = s.num("channel").map { Int($0) } ?? -1
        Field(label: "Sample") {
            FlatPicker(selection: Binding(get: { ch }, set: { setSample($0) }), options: info.channels.filter { $0.kind != "plugin" }.map { ($0.index, $0.name) }, width: 300)
        }
        Field(label: "Label") {
            TextField("Name shown on the waveform", text: d.text("label"))
                .textFieldStyle(.box).frame(maxWidth: 300)
        }
    }

    private func setKind(_ k: String) {
        guard k != kind else { return }
        var s = d.wrappedValue
        s["kind"] = .string(k)
        switch k {
        case "pianoroll":
            if s["pattern"] == nil, let p = info.patterns.first {
                s["pattern"] = .number(Double(p.id))
                s["channels"] = .ints(p.channels)
            }
        case "waveform":
            if s["channel"] == nil, let c = info.channels.first(where: { $0.role == "loop" }) ?? info.channels.first {
                s["channel"] = .number(Double(c.index))
                s["label"] = .string(c.name)
            }
        default:
            if s["tracks"] == nil { s["tracks"] = .string("all") }
        }
        if s.str("audio") == "sample", k != "waveform" { s["audio"] = .string("mix") }
        d.wrappedValue = s
    }

    private func setPattern(at i: Int, _ id: Int) {
        guard let p = info.pattern(id) else { return }
        var ids = scenePatterns(d.wrappedValue)
        let old = ids.indices.contains(i) ? info.pattern(ids[i]) : nil
        if ids.indices.contains(i) { ids[i] = id } else { ids.append(id) }
        showPatterns(ids)
        if ids.count == 1, let old, (d.wrappedValue.str("title") ?? "").lowercased() == old.name.lowercased() {
            d.wrappedValue["title"] = .string(p.name.lowercased())
        }
    }

    /// shows these patterns instead: the sounds (and notes) of the ones that went go too, new ones' come in
    private func showPatterns(_ ids: [Int]) {
        var s = d.wrappedValue
        let before = scenePatterns(s)
        let chans = { (xs: [Int]) in Set(xs.compactMap(info.pattern).flatMap(\.channels)) }
        let gone = chans(before).subtracting(chans(ids))
        let added = ids.filter { !before.contains($0) }.compactMap(info.pattern).flatMap(\.channels)
        func update(_ list: [Int]) -> [Int] {
            var out = list.filter { !gone.contains($0) }
            for c in added where !out.contains(c) { out.append(c) }
            return out
        }
        storePatterns(&s, ids)
        s["channels"] = .ints(update(s["channels"]?.ints ?? chans(before).sorted()))
        if let a = s["audio"]?.ints { s["audio"] = .ints(update(a)) }
        d.wrappedValue = s
    }

    private func setSample(_ i: Int) {
        guard let c = info.channel(i) else { return }
        var s = d.wrappedValue
        let old = s.num("channel").flatMap { info.channel(Int($0)) }
        s["channel"] = .number(Double(i))
        if s.str("label") == nil || s.str("label") == old?.name { s["label"] = .string(c.name) }
        if s["audio"]?.array != nil { s["audio"] = .ints([i]) }
        d.wrappedValue = s
    }
}

// MARK: extras

/// what's added on top of a scene: visualizers, the playlist's sakura, reactions and overlays
struct ExtrasSection: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>
    let info: ProjectInfo
    let kind: String
    let id: UUID

    var body: some View {
        EditorSection(title: "Visualizers") {
            if kind == "playlist" {
                Field(label: "Waveform box", help: "Under the playlist, dropping in with it.") {
                    Toggle("On", isOn: d.flag("visualizer", false)).toggleStyle(.square).font(Theme.font(13))
                }
                if d.wrappedValue.flag("visualizer") == true && d.wrappedValue.str("style") != "3d" {
                    Field(label: "Box size") {
                        SizeSlider(d: d, part: PartSize.box, def: studio.top.num(PartSize.box.key) ?? 1)
                    }
                    Field(label: "Box colour") {
                        PartColorPicker(d: d, part: "box", fallback: PartColor.video(studio.top, "box"))
                    }
                }
            }
            OverlaysSection(d: d, key: "overlays", target: id.uuidString, viz: true)
        }
        if kind == "playlist" {
            EditorSection(title: "Decorations") {
                Field(label: "Sakura flower", help: "A flower spinning next to the title.") {
                    Toggle("On", isOn: d.flag("flower", false)).toggleStyle(.square).font(Theme.font(13))
                }
                if d.wrappedValue.flag("flower") == true {
                    Field(label: "Sakura colour") {
                        PartColorPicker(d: d, part: "flower", fallback: PartColor.video(studio.top, "flower"))
                    }
                }
            }
        }
        EditorSection(title: "Reactions") { ReactionsSection(d: d, info: info, target: id.uuidString) }
        EditorSection(title: "Overlays") { OverlaysSection(d: d, key: "overlays", target: id.uuidString) }
    }
}

// MARK: transition

struct TransitionSection: View {
    let d: Binding<Dict>
    let info: ProjectInfo
    let first: Bool
    let plan: Binding<Dict>
    @State private var showRing = false
    @State private var showDrop = false

    var body: some View {
        let s = d.wrappedValue
        let seamless = s.flag("seamless") == true && !first
        EditorSection(title: "") {
            if !first {
                Field(label: "Flow", help: seamless ? "No gap, no fade: the music never stops between the two scenes." : nil) {
                    Toggle("Carry straight on from the scene before", isOn: d.flag("seamless", dropFalse: true))
                        .toggleStyle(.square).font(Theme.font(13))
                }
            }
            Field(label: "Comes in", help: helpFor(s.str("enter") ?? "build")) {
                Segments(selection: d.text("enter", "build"), options: [("build", "Builds in"), ("drop", "Drop"), ("cut", "Cut")])
            }
            if !seamless && !first {
                Field(label: "Silence before") {
                    ValueSlider(value: d.number("gap", plan.wrappedValue.num("gap") ?? 0.4, dropDefault: true),
                                range: 0...2, step: 0.05, defaultValue: plan.wrappedValue.num("gap") ?? 0.4, unit: "s")
                }
            }
            Field(label: "Fade out") {
                ValueSlider(value: d.number("fade_out", plan.wrappedValue.num("fade") ?? 0.3, dropDefault: true),
                            range: 0...4, step: 0.05, defaultValue: plan.wrappedValue.num("fade") ?? 0.3, unit: "s")
            }
            let fx = info.channels.filter { $0.role == "fx" || $0.role == "drums" || $0.role == "melodic" }
            Field(label: "Sounds on the drop", help: "Sounds from the song (risers, crashes) that land on this scene's first beat.") {
                VStack(alignment: .leading, spacing: 10) {
                    let chosen = s["drop_fx"]?.ints ?? []
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(chosen.isEmpty ? "None" : chosen.map(info.channelName).joined(separator: ", "))
                            .font(Theme.font(13)).foregroundStyle(chosen.isEmpty ? Theme.faint : Theme.ink).lineLimit(2)
                        Button(showDrop ? "Done" : "Choose…") { withAnimation(Motion.snappy) { showDrop.toggle() } }
                            .buttonStyle(.text)
                    }
                    if showDrop {
                      VStack(alignment: .leading, spacing: 10) {
                        HStack(spacing: 8) {
                            Text("Taken from bar").font(Theme.font(12)).foregroundStyle(Theme.muted)
                            NumberField(value: Binding(get: { (s.num("drop_fx_bar") ?? s.num("start_bar") ?? 0) + 1 },
                                                       set: { d.wrappedValue["drop_fx_bar"] = .number(max(0, $0 - 1)) }),
                                        range: 1...max(1, ceil(info.song_bars)))
                        }
                        ChannelPicker(selection: Binding(get: { s["drop_fx"]?.ints ?? [] }, set: { v in
                            if v.isEmpty { d.wrappedValue.removeValue(forKey: "drop_fx") } else {
                                d.wrappedValue["drop_fx"] = .ints(v.sorted())
                                if d.wrappedValue["drop_fx_bar"] == nil { d.wrappedValue["drop_fx_bar"] = s["start_bar"] ?? .number(0) }
                            }
                        }), channels: fx, roles: [.fx, .drums, .melodic])
                      }
                      .transition(.reveal)
                    }
                }
            }
            Field(label: "Ring into next", help: "Sounds that keep ringing into the next scene when it carries straight on.") {
                VStack(alignment: .leading, spacing: 10) {
                    let chosen = s["ring_out"]?.ints ?? []
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        Text(chosen.isEmpty ? "None" : chosen.map(info.channelName).joined(separator: ", "))
                            .font(Theme.font(13)).foregroundStyle(chosen.isEmpty ? Theme.faint : Theme.ink).lineLimit(2)
                        Button(showRing ? "Done" : "Choose…") { withAnimation(Motion.snappy) { showRing.toggle() } }
                            .buttonStyle(.text)
                    }
                    if showRing {
                        ChannelPicker(selection: Binding(get: { s["ring_out"]?.ints ?? [] }, set: { v in
                            if v.isEmpty { d.wrappedValue.removeValue(forKey: "ring_out") } else { d.wrappedValue["ring_out"] = .ints(v.sorted()) }
                        }), channels: fx, roles: [.fx, .drums, .melodic])
                        .transition(.reveal)
                    }
                }
            }
        }
    }

    private func helpFor(_ e: String) -> String {
        switch e {
        case "drop": "Lands whole on the first beat, with a zoom punch."
        case "cut": "Appears at once, no build."
        default: "Pieces slide in one after another."
        }
    }
}

// MARK: raw JSON

/// every setting of the scene as JSON, from the scene's ⋯ menu
struct SceneJSONSheet: View {
    let d: Binding<Dict>
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var error: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Scene as JSON").font(Theme.font(15, .semibold))
            Text("Every setting of this scene, including the ones the editor doesn't show.")
                .font(Theme.font(12)).foregroundStyle(Theme.muted)
            TextEditor(text: $text)
                .font(Theme.mono)
                .frame(minWidth: 560, minHeight: 400)
                .overlay(Rectangle().stroke(Theme.hair))
            HStack(spacing: 12) {
                if let error { Text(error).font(Theme.font(12)).foregroundStyle(Theme.pinkDeep).lineLimit(2) }
                Spacer()
                Button("Cancel") { dismiss() }.buttonStyle(FlatButtonStyle()).keyboardShortcut(.cancelAction)
                Button("Apply") { apply() }.buttonStyle(PinkButtonStyle()).keyboardShortcut(.defaultAction)
            }
        }
        .padding(22)
        .onAppear { text = String(decoding: (try? JSON.encodePretty(d.wrappedValue)) ?? Data(), as: UTF8.self) }
    }

    private func apply() {
        do {
            guard case .object(let o) = try JSONDecoder().decode(JSON.self, from: Data(text.utf8)) else {
                error = "Needs to be a JSON object { … }"
                return
            }
            d.wrappedValue = o
            dismiss()
        } catch { self.error = "Not valid JSON: \(error.localizedDescription)" }
    }
}
