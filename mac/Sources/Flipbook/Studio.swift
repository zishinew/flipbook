import AppKit
import AVFoundation
import Foundation
import Observation
import SwiftUI
import UniformTypeIdentifiers

/// the first scene's keys that belong to the hook; the editor keeps them apart ("Intro") and
/// writes them onto whichever scene ends up first, so reordering never loses the hook
let introKeys: Set<String> = Set(["intro_text", "intro_voice", "pre_roll", "intro_word_times", "hook_accent",
                              "hook_images", "hook_font", "hook_color", "voice_gain", "voice_db", "intro_seconds",
                              "voice_crush", "voice_crush_on", "voice_stutter", "voice_stutter_beats",
                              "voice_pitch", "voice_pitch_tape", "voice_eq",
                              "drop_gap", "pre_curve", "pre_db", "pre_duck", "intro_overlays"])
                              .union(VoiceEQ.oldKeys)
let voiceFXKeys: Set<String> = Set(["voice_crush", "voice_stutter", "voice_pitch", "voice_eq"]).union(VoiceEQ.oldKeys)

struct SceneItem: Identifiable, Equatable {
    var id = UUID()
    var d: Dict
}

enum Pane: Hashable {
    case intro, settings
    case scene(UUID)
}

@Observable
final class Studio {
    static let shared = Studio()

    var top: Dict = [:] { didSet { noteEdit() } }
    var intro: Dict = [:] { didSet { noteEdit() } }
    var scenes: [SceneItem] = [] { didSet { noteEdit() } }
    /// Undo and Redo: the plan as it was before each edit (a slider drag or a burst of typing is one)
    @ObservationIgnored var history = History()
    var undoCount = 0
    var redoCount = 0
    var planURL: URL?
    var videoURL: URL?
    var info: ProjectInfo?
    var infoError: String?
    var pane: Pane? = .intro
    /// the section picker over the editor, while it's open (Part of the song)
    var repicking: ProjectInfo?
    /// new scenes are being planned from other bars
    var replanning = false
    var saved = Data()
    var alert: String?
    /// the video being made, or the soundtrack being mixed
    var job: Job?
    /// the preview pane's clip, made by the preview's own process (so it can be made while the video is)
    var clipJob: Job?
    /// the plan that clip is made from
    @ObservationIgnored private var clipKey: Data?
    /// the clip of what you're looking at, made ahead in the background a moment after your last edit
    /// (on two cores), so play starts at once: its plan and its place in the preview's queue. Anything
    /// you do comes first: an edit or another picture stops it (it's made again after), play takes it over.
    @ObservationIgnored private var warmJob: Job?
    @ObservationIgnored private var warmKey: Data?
    @ObservationIgnored private var warmClip: AnyObject?
    @ObservationIgnored private var warmTimer: Task<Void, Never>?
    var listen: Listen?
    var preview: VideoItem?
    /// a project on its way in: the loading screen shows this until the editor's ready
    var opening: Opening?
    /// the hook as it was opened, with its word timings (so editing it and going back restores them)
    var openedHook: (text: String, times: JSON?)?
    /// the new project's section picker, waiting for an answer
    @ObservationIgnored private var sectionWaiter: CheckedContinuation<(Int, Int)?, Never>?
    @ObservationIgnored private var pickedKind: String?

    var hasPlan: Bool { !top.isEmpty || !scenes.isEmpty }

    // MARK: plan <-> JSON

    func planDict() -> Dict {
        var d = top
        var sc = scenes.map { $0.d.filter { !introKeys.contains($0.key) } }
        if let i = sc.firstIndex(where: { $0.flag("skip") != true }) ?? (sc.isEmpty ? nil : 0) {
            for (k, v) in intro { sc[i][k] = v }
        }
        d["scenes"] = .array(sc.map { .object($0) })
        return d
    }

    func encoded() -> Data { (try? JSON.encodePretty(planDict())) ?? Data() }

    var dirty: Bool { hasPlan && encoded() != saved }

    var title: String {
        guard hasPlan else { return "Flipbook" }
        return planURL?.deletingPathExtension().lastPathComponent ?? "Untitled plan"
    }

    var projectPath: String? { top.str("project") }

    /// fresh: a plan Flipbook just made, which takes your defaults (Template), as the kind of video
    /// it was planned as (`type`, chosen when it was set up)
    func load(_ url: URL, inspecting: Bool = true, fresh: Bool = false, type: String? = nil) throws {
        let data = try Data(contentsOf: url)
        guard case .object(var d) = try JSONDecoder().decode(JSON.self, from: data) else {
            throw Backend.Failure(message: "That file isn't a tutorial plan.")
        }
        if fresh { Template.apply(to: &d) }
        if let type { d["type"] = .string(type) }
        let raw = d.removeValue(forKey: "scenes")?.array?.compactMap(\.object) ?? []
        guard d["project"] != nil else { throw Backend.Failure(message: "That file isn't a tutorial plan (no \"project\").") }
        let first = raw.firstIndex { $0["intro_text"] != nil } ?? raw.firstIndex { $0.flag("skip") != true }
        intro = first.map { i in raw[i].filter { introKeys.contains($0.key) } } ?? [:]
        scenes = raw.map { SceneItem(d: $0.filter { !introKeys.contains($0.key) }) }
        top = d
        planURL = url
        videoURL = chosenVideoURL ?? url.deletingPathExtension().appendingPathExtension("mp4")
        openedHook = (intro.str("intro_text") ?? "", intro["intro_word_times"])
        listen?.stop()
        listen = nil
        pane = .intro
        saved = encoded()
        startHistory()
        if !url.path.hasPrefix(FileManager.default.temporaryDirectory.path) {
            UserDefaults.standard.set(url.path, forKey: "lastPlan")
        }
        if inspecting { Task { await inspect() } }
    }

    func save(to url: URL) throws {
        try encoded().write(to: url, options: .atomic)
        planURL = url
        if videoURL == nil { videoURL = url.deletingPathExtension().appendingPathExtension("mp4") }
        saved = encoded()
        UserDefaults.standard.set(url.path, forKey: "lastPlan")
        Recents.shared.note(self)
    }

    /// open a plan, or start a new one from an FL project, through the loading screen
    func open(_ url: URL, cover: NSImage? = nil) {
        Task { @MainActor in await openProject(url, cover: cover) }
    }

    // MARK: opening and closing

    struct Opening {
        /// the file being opened (a tile's cover flies to the loading screen under this id)
        var path: String
        var name: String
        var isNew: Bool
        var cover: NSImage?
        var steps: [Step] = []
        /// a new project, waiting for you to pick the part of the song its scenes come from
        var picking: ProjectInfo?

        struct Step: Identifiable, Equatable {
            let id: Int
            var title: String
            var detail: String?
            var done = false
        }

        var progress: Double {
            min(1, Double(steps.filter(\.done).count) / 3)
        }
    }

    /// the loading screen's steps: what's being read, then what was found in it
    @MainActor
    private func step(_ title: String) {
        guard var o = opening else { return }
        o.steps.append(.init(id: o.steps.count, title: title))
        withAnimation(.spring(response: 0.38, dampingFraction: 0.9)) { opening = o }
    }

    @MainActor
    private func finishStep(_ detail: String? = nil) {
        guard var o = opening, !o.steps.isEmpty else { return }
        o.steps[o.steps.count - 1].done = true
        if let detail { o.steps[o.steps.count - 1].detail = detail }
        withAnimation(.spring(response: 0.38, dampingFraction: 0.9)) { opening = o }
    }

    @MainActor
    func openProject(_ url: URL, cover: NSImage? = nil) async {
        guard opening == nil else { return }
        if hasPlan, planURL?.standardizedFileURL == url.standardizedFileURL, url.pathExtension.lowercased() == "json" { return }
        guard confirmLeaving() else { return }
        let isNew = url.pathExtension.lowercased() == "flp"
        let started = Date()
        var cover = cover                                   // opened from Finder or Open Recent: its picture from the home screen
        if cover == nil, !isNew, let e = Recents.shared.entries.first(where: { $0.path == url.path }) {
            cover = await Recents.shared.cover(for: e)
        }
        withAnimation(.spring(response: 0.55, dampingFraction: 0.88)) {
            opening = Opening(path: url.path, name: url.deletingPathExtension().lastPathComponent, isNew: isNew, cover: cover)
        }
        try? await Task.sleep(for: .milliseconds(340))       // the cover lands and the screen settles
        if hasPlan { Recents.shared.note(self) }
        reset()
        do {
            if isNew {
                step("Reading \(url.lastPathComponent)")
                let found = try JSONDecoder().decode(ProjectInfo.self, from: Data(try await Backend.run(["inspect", url.path, "--json"]).utf8))
                finishStep("\(Int(found.tempo.rounded())) BPM · \(Int(found.song_bars.rounded(.up))) bars")
                try? await Task.sleep(for: .milliseconds(260))
                // set it up: the kind of video, and the part of the song it comes from (the drop
                // Flipbook finds, to start with). Look & settings and Part of the song change them later.
                pickedKind = nil
                guard let section = await pickSection(found) else {
                    reset()
                    withAnimation(.easeOut(duration: 0.25)) { opening = nil }
                    return
                }
                let kind = VideoType.normal(pickedKind ?? Template.saved?.str("type"))
                step("Planning from bars \(section.0 + 1)\u{2013}\(section.1)")
                let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("fltut-new-\(UUID().uuidString).json")
                _ = try await Backend.run(["plan", url.path, "--out", tmp.path, "--section", "\(section.0 + 1)-\(section.1)",
                                           "--type", kind])
                try load(tmp, inspecting: false, fresh: true, type: kind)
                planURL = nil                                   // untitled until saved
                let base = url.deletingPathExtension().lastPathComponent + " " + (VideoType.all.first { $0.0 == kind }?.1.lowercased() ?? "tutorial")
                videoURL = url.deletingLastPathComponent().appendingPathComponent(base + ".mp4")
                saved = Data()                                  // a new plan counts as unsaved
                info = found
                infoError = nil
                let n = scenes.filter { $0.d.flag("skip") != true }.count
                finishStep("\(n) scenes · \(clock(estimatedSeconds))")
            } else {
                step("Opening the plan")
                try load(url, inspecting: false)
                let n = scenes.filter { $0.d.flag("skip") != true }.count
                finishStep(n == 1 ? "1 scene" : "\(n) scenes")
                try? await Task.sleep(for: .milliseconds(140))
                let flp = projectPath.map { ($0 as NSString).lastPathComponent } ?? "the FL project"
                step("Reading \(flp)")
                await inspect()
                finishStep(info.map { "\(Int($0.tempo.rounded())) BPM · \($0.channels.count) sounds" } ?? "not found")
                Recents.shared.note(self)
            }
            try? await Task.sleep(for: .milliseconds(140))
            step("Drawing the first frame")
            if let r = stillRequest(for: .intro) {
                Stills.shared.show(r.target, r.payload)
                let until = Date().addingTimeInterval(4)
                while Date() < until, !(Stills.shared.shown == "intro" && Stills.shared.image != nil), Stills.shared.error == nil {
                    try? await Task.sleep(for: .milliseconds(50))
                }
            }
            finishStep()
        } catch {
            reset()
            withAnimation(.easeOut(duration: 0.25)) { opening = nil }
            alert = "Couldn't open \(url.lastPathComponent):\n\(error.localizedDescription)"
            return
        }
        let left = 1.25 - Date().timeIntervalSince(started)
        try? await Task.sleep(for: .milliseconds(Int(max(0.22, left) * 1000)))
        withAnimation(.easeInOut(duration: 0.42)) { opening = nil }
    }

    /// the loading screen turns into the section picker until you pick the bars (nil: cancelled)
    @MainActor
    private func pickSection(_ found: ProjectInfo) async -> (Int, Int)? {
        await withCheckedContinuation { c in
            sectionWaiter = c
            withAnimation(.easeInOut(duration: 0.35)) { opening?.picking = found }
        }
    }

    /// the section picker's answer: (first bar, end bar), or nil to go back; setting up a new
    /// project, the kind of video too
    @MainActor
    func chooseSection(_ s: (Int, Int)?, kind: String? = nil) {
        guard let c = sectionWaiter else { return }
        sectionWaiter = nil
        pickedKind = kind
        withAnimation(.easeInOut(duration: 0.35)) { opening?.picking = nil }
        repicking = nil
        c.resume(returning: s)
    }

    /// the bars the scenes come from: [first bar, end bar), as planned
    var section: (Int, Int)? {
        if let a = top["section"]?.array?.compactMap(\.double), a.count == 2 { return (Int(a[0]), Int(a[1])) }
        if let s = info?.suggested_section, s.count == 2 { return (Int(s[0].rounded()), Int(s[1].rounded())) }
        return nil
    }

    /// other bars for the scenes: the picker over the editor, then the scenes planned again
    /// from them, with what you made in them kept (the intro and the plan's settings stay)
    @MainActor
    func changeSection() async {
        guard let found = info, let flp = projectPath, sectionWaiter == nil, !busy, !replanning else { return }
        let picked: (Int, Int)? = await withCheckedContinuation { c in
            sectionWaiter = c
            repicking = found
        }
        guard let s = picked, s.0 != section?.0 || s.1 != section?.1 else { return }
        await replan(s, type: videoType, toIntro: true, keep: true)
    }

    /// the kind of video the scenes were planned as (fltut plan --type)
    var videoType: String { VideoType.normal(top.str("type")) }

    /// another kind of video: the scenes planned again as it, from the same bars
    @MainActor
    func changeType(_ type: String) async {
        guard type != videoType, info != nil, sectionWaiter == nil, !busy, !replanning, let s = section else { return }
        await replan(s, type: type, toIntro: false)
    }

    /// the scenes planned again from bars s as that kind of video (the intro and the plan's settings stay);
    /// keep: the scenes as you made them, carried over to the new bars (plan.carry)
    @MainActor
    private func replan(_ s: (Int, Int), type: String, toIntro: Bool, keep: Bool = false) async {
        guard let flp = projectPath else { return }
        replanning = true
        defer { replanning = false }
        do {
            let tmp = FileManager.default.temporaryDirectory.appendingPathComponent("fltut-replan-\(UUID().uuidString).json")
            var args = ["plan", flp, "--out", tmp.path, "--section", "\(s.0 + 1)-\(s.1)", "--type", type]
            let kept = FileManager.default.temporaryDirectory.appendingPathComponent("fltut-keep-\(UUID().uuidString).json")
            if keep, let was = section {
                let d: Dict = ["section": .array([.number(Double(was.0)), .number(Double(was.1))]),
                               "scenes": .array(scenes.map { .object($0.d) })]
                if (try? JSON.encodePretty(d).write(to: kept)) != nil { args += ["--keep", kept.path] }
            }
            defer { try? FileManager.default.removeItem(at: kept) }
            _ = try await Backend.run(args)
            guard case .object(let d) = try JSONDecoder().decode(JSON.self, from: Data(contentsOf: tmp)) else { return }
            try? FileManager.default.removeItem(at: tmp)
            let raw = d["scenes"]?.array?.compactMap(\.object) ?? []
            withAnimation(Motion.snappy) {
                scenes = raw.map { SceneItem(d: $0.filter { !introKeys.contains($0.key) }) }
                top["section"] = d["section"] ?? .array([.number(Double(s.0)), .number(Double(s.1))])
                top["type"] = .string(type)
                if toIntro { pane = .intro } else if case .scene = pane { pane = .intro }
            }
        } catch {
            alert = "Couldn't plan from bars \(s.0 + 1)\u{2013}\(s.1):\n\(error.localizedDescription)"
        }
    }

    /// The intro with new hook words. The word timings go (they were for the old words; typing the
    /// old text back restores them), and the voice line that says the most of the new words is
    /// picked: "how to make melodies like ken carson" gets the "how to make melodies like" line
    /// (unless the voice is one of your own).
    func hookEdit(_ intro: Dict, _ v: String) -> Dict {
        var s = intro
        s["intro_text"] = .string(v)
        if let o = openedHook, o.text == v {
            if let t = o.times { s["intro_word_times"] = t }
        } else {
            s.removeValue(forKey: "intro_word_times")
        }
        let voices = info?.voices ?? []
        let norm = v.lowercased().filter { $0.isLetter || $0.isNumber || $0.isWhitespace }
            .split(whereSeparator: \.isWhitespace).joined(separator: " ")
        let own = intro.str("intro_voice")
        let ours = own == nil || voices.contains { $0.path == own }
        if ours, let voice = voices.filter({ norm == $0.text || norm.hasPrefix($0.text + " ") })
            .max(by: { $0.text.count < $1.text.count }) {
            s["intro_voice"] = .string(voice.path)
        }
        return s
    }

    /// before this project goes away: a running render and unsaved changes get a say
    @MainActor
    func confirmLeaving() -> Bool {
        guard hasPlan else { return true }
        if busy {
            let a = NSAlert()
            a.messageText = job?.kind == .render ? "Your video is still being made." : "The soundtrack is still being mixed."
            a.informativeText = "Closing the project stops it."
            a.addButton(withTitle: "Keep Going")
            a.addButton(withTitle: "Stop and Close")
            if a.runModal() == .alertFirstButtonReturn { return false }
            stopJob()
        }
        if dirty {
            let a = NSAlert()
            a.messageText = "Save the changes to \u{201C}\(title)\u{201D}?"
            a.informativeText = "If you don't, they're lost."
            a.addButton(withTitle: "Save")
            a.addButton(withTitle: "Don't Save")
            a.addButton(withTitle: "Cancel")
            switch a.runModal() {
            case .alertFirstButtonReturn: return savePlan(self)
            case .alertSecondButtonReturn: return true
            default: return false
            }
        }
        return true
    }

    /// back to the home screen
    @MainActor
    func closeProject() {
        guard hasPlan, opening == nil, confirmLeaving() else { return }
        Recents.shared.note(self)
        withAnimation(.spring(response: 0.5, dampingFraction: 0.9)) { reset() }
    }

    /// no project: everything that belonged to the last one goes
    @MainActor
    func reset() {
        listen?.stop()
        listen = nil
        Audition.shared.stop()
        stopJob()
        stopClip()
        warmTimer?.cancel()
        stopWarm()
        job = nil
        clipJob = nil
        preview = nil
        Stills.shared.reset()
        Recents.shared.dropPending()
        top = [:]
        intro = [:]
        scenes = []
        planURL = nil
        videoURL = nil
        info = nil
        infoError = nil
        pane = .intro
        repicking = nil
        if let c = sectionWaiter {                          // a picker still open: it's gone with the project
            sectionWaiter = nil
            c.resume(returning: nil)
        }
        saved = Data()
        startHistory()
        openedHook = nil
        voiceShape = nil
        voicePreview = nil
        heardWords = nil
        soundPreviews = nil
    }

    /// the intro voice with its bitcrush, stutter and EQ, made by the Python side (about a second)
    var makingVoice = false
    var voicePreview: String?

    @MainActor
    func playVoice() async {
        guard !makingVoice else { return }
        makingVoice = true
        defer { makingVoice = false }
        do {
            let plan = try writeTemp(planDict(), "voice")
            let out = FileManager.default.temporaryDirectory.appendingPathComponent("fltut-voice-\(UUID().uuidString).wav")
            _ = try await Backend.run(["voice", plan.path, "--out", out.path])
            voicePreview = out.path
            Audition.shared.toggle(out.path)
        } catch {
            alert = "Couldn't make the voice:\n\(error.localizedDescription)"
        }
    }

    /// the voice going into the EQ: its spectrum (behind the graph EQ), its length and loudness (the
    /// intro timeline), made by the Python side with its pitch, crush and stutter
    struct VoiceShape: Decodable {
        let db: [Double]
        let seconds: Double
        let env: [Double]
    }
    var voiceShape: VoiceShape?

    // MARK: sound previews

    /// a few seconds of each sound on its own (`fltut sounds`), made once per project and stems
    var soundPreviews: [Int: String]?
    var makingPreviews = false
    private var pendingPreview: Int?

    @MainActor
    func loadSoundPreviews() async {
        guard soundPreviews == nil, !makingPreviews, let p = projectPath else { return }
        makingPreviews = true
        var args = ["sounds", p]
        if let s = top.str("stems"), !s.isEmpty { args += ["--stems", s] }
        if let out = try? await Backend.run(args),
           let m = try? JSONDecoder().decode([String: String].self, from: Data((out.split(separator: "\n").last.map(String.init) ?? "").utf8)) {
            soundPreviews = Dictionary(uniqueKeysWithValues: m.compactMap { k, v in Int(k).map { ($0, v) } })
        } else {
            soundPreviews = [:]
        }
        makingPreviews = false
        if let ch = pendingPreview {
            pendingPreview = nil
            if let path = soundPreviews?[ch] { Audition.shared.toggle(path) }
        }
    }

    /// plays (or stops) a sound's preview; the first one waits for them to be made
    @MainActor
    func previewSound(_ ch: Int) {
        if let path = soundPreviews?[ch] { Audition.shared.toggle(path); return }
        guard soundPreviews == nil else { return }
        pendingPreview = ch
        Task { await loadSoundPreviews() }
    }

    func previewState(_ ch: Int) -> PreviewState {
        if let path = soundPreviews?[ch] { return Audition.shared.playingPath == path ? .playing : .ready }
        if soundPreviews == nil { return pendingPreview == ch ? .loading : .ready }
        return .none
    }

    enum PreviewState { case ready, loading, playing, none }

    @MainActor
    func loadVoiceShape() async {
        do {
            let plan = try writeTemp(planDict(), "voiceshape")
            let out = try await Backend.run(["voice", plan.path, "--spectrum"])
            let last = out.split(separator: "\n").last.map(String.init) ?? ""
            voiceShape = try JSONDecoder().decode(VoiceShape.self, from: Data(last.utf8))
        } catch {
            voiceShape = nil
        }
    }

    /// when each hook word is said, from the Mac's speech model listening to the voice line
    struct HeardWords: Decodable {
        let times: [Double]
        let heard: [String]
        let found: [Bool]
        let source: String
    }
    var heardWords: HeardWords?

    @MainActor
    func loadHeardWords() async {
        do {
            let plan = try writeTemp(planDict(), "words")
            let out = try await Backend.run(["words", plan.path])
            let last = out.split(separator: "\n").last.map(String.init) ?? ""
            heardWords = try JSONDecoder().decode(HeardWords.self, from: Data(last.utf8))
        } catch {
            heardWords = nil
        }
    }

    static func heardWordsKey(_ s: Dict) -> String {
        ["intro_voice", "intro_text"].map { s[$0].map { "\($0)" } ?? "-" }.joined(separator: "|")
    }

    /// the hook's key words (by wordKey), as the render picks them: hook_accent is one word, a list,
    /// or an empty list for none; unset or not in the hook means the word after "make"
    static func keyWords(_ s: Dict, _ words: [String]) -> Set<String> {
        let keys = words.map(wordKey)
        var want: [String]?
        switch s["hook_accent"] {
        case .string(let a)?: want = a.split(separator: ",").map { wordKey(String($0)) }.filter { !$0.isEmpty }
        case .array(let a)?: want = a.compactMap(\.string).map(wordKey)
        default: break
        }
        if let want {
            if case .array(let a)? = s["hook_accent"], a.isEmpty { return [] }
            let hit = Set(want.filter(keys.contains))
            if !hit.isEmpty { return hit }
        }
        if let i = keys.dropLast().firstIndex(of: "make") { return [keys[i + 1]] }
        return []
    }

    /// what changes the voice going into the EQ (reload its shape when this changes)
    static func voiceShapeKey(_ s: Dict) -> String {
        ["intro_voice", "intro_text", "voice_pitch", "voice_pitch_tape", "voice_crush", "voice_crush_on", "voice_stutter", "voice_stutter_beats"]
            .map { s[$0].map { "\($0)" } ?? "-" }.joined(separator: "|")
    }

    @MainActor
    func inspect() async {
        guard let p = projectPath else { return }
        soundPreviews = nil
        var args = ["inspect", p, "--json"]
        if let s = top.str("stems"), !s.isEmpty { args += ["--stems", s] }
        do {
            let out = try await Backend.run(args)
            info = try JSONDecoder().decode(ProjectInfo.self, from: Data(out.utf8))
            infoError = nil
        } catch {
            info = nil
            infoError = error.localizedDescription
        }
    }

    // MARK: scenes

    func index(of id: UUID) -> Int? { scenes.firstIndex { $0.id == id } }

    func scene(_ id: UUID) -> Binding<Dict> {
        Binding(get: { [weak self] in self?.scenes.first { $0.id == id }?.d ?? [:] },
                set: { [weak self] v in
                    guard let self, let i = self.index(of: id), self.scenes[i].d != v else { return }
                    self.scenes[i].d = v
                })
    }

    var introBinding: Binding<Dict> {
        Binding(get: { [weak self] in self?.intro ?? [:] }, set: { [weak self] v in self?.intro = v })
    }

    var topBinding: Binding<Dict> {
        Binding(get: { [weak self] in self?.top ?? [:] }, set: { [weak self] v in self?.top = v })
    }

    var selectedSceneID: UUID? { if case .scene(let id) = pane { return id }; return nil }

    func included(_ id: UUID) -> Bool { scenes.first { $0.id == id }?.d.flag("skip") != true }

    /// the scene's number in the video (left-out scenes have none)
    func videoNumber(_ id: UUID) -> Int? {
        scenes.filter { $0.d.flag("skip") != true }.firstIndex { $0.id == id }.map { $0 + 1 }
    }

    func add(kind: String) {
        var d: Dict = ["kind": .string(kind), "title": .string("new scene"), "subtitle": .string(""),
                       "start_bar": .number(0), "bars": .number(kind == "playlist" ? 8 : 4)]
        switch kind {
        case "pianoroll":
            let p = info?.patterns.first
            d["pattern"] = .number(Double(p?.id ?? 1))
            d["channels"] = .ints(p?.channels ?? [])
            d["audio"] = .ints(p?.channels ?? [])
            if let p { d["title"] = .string(p.name.lowercased()) }
        case "waveform":
            let ch = info?.channels.first { $0.role == "loop" } ?? info?.channels.first
            d["channel"] = .number(Double(ch?.index ?? 0))
            d["label"] = .string(ch?.name ?? "")
            d["audio"] = .ints(ch.map { [$0.index] } ?? [])
            d["title"] = .string("the loop")
        default:
            d["audio"] = .string("mix")
            d["tracks"] = .string("all")
            d["visualizer"] = .bool(true)
            d["flower"] = .bool(false)
        }
        let item = SceneItem(d: d)
        let at = selectedSceneID.flatMap(index(of:)).map { $0 + 1 } ?? scenes.count
        scenes.insert(item, at: at)
        pane = .scene(item.id)
    }

    func duplicate(_ id: UUID) {
        guard let i = index(of: id) else { return }
        var item = SceneItem(d: scenes[i].d)
        item.d["title"] = .string((item.d.str("title") ?? "") + " copy")
        scenes.insert(item, at: i + 1)
        pane = .scene(item.id)
    }

    func delete(_ id: UUID) {
        guard let i = index(of: id) else { return }
        scenes.remove(at: i)
        if scenes.isEmpty { pane = .intro } else { pane = .scene(scenes[min(i, scenes.count - 1)].id) }
    }

    func setIncluded(_ id: UUID, _ on: Bool) {
        guard let i = index(of: id) else { return }
        if on { scenes[i].d.removeValue(forKey: "skip") } else { scenes[i].d["skip"] = .bool(true) }
    }

    func move(_ id: UUID, by delta: Int) {
        guard let i = index(of: id) else { return }
        let j = max(0, min(scenes.count - 1, i + delta))
        guard i != j else { return }
        scenes.move(fromOffsets: IndexSet(integer: i), toOffset: j > i ? j + 1 : j)
    }

    /// rough running time of the video, before rendering
    var estimatedSeconds: Double {
        guard let spb = info?.sec_per_bar else { return 0 }
        let gap = top.num("gap") ?? 0.4
        var t = 0.0
        for (n, s) in scenes.filter({ $0.d.flag("skip") != true }).enumerated() {
            t += (s.d.num("bars") ?? 4) * spb
            if n == 0, intro.str("intro_text") != nil { t += 3 } else if s.d.flag("seamless") != true {
                t += s.d.num("gap") ?? gap
            }
        }
        return t
    }

    /// where Render video saves, once you've chosen (kept in the plan as "video")
    var chosenVideoURL: URL? { top.str("video").map { URL(fileURLWithPath: $0) } }

    var defaultVideoURL: URL {
        if let v = chosenVideoURL ?? videoURL { return v }
        if let p = planURL { return p.deletingPathExtension().appendingPathExtension("mp4") }
        let flp = URL(fileURLWithPath: projectPath ?? NSHomeDirectory() + "/tutorial.flp")
        return flp.deletingLastPathComponent()
            .appendingPathComponent(flp.deletingPathExtension().lastPathComponent + " tutorial.mp4")
    }

    // MARK: jobs

    var busy: Bool { job.map { !$0.finished } ?? false }
    var clipBusy: Bool { clipJob.map { !$0.finished } ?? false }

    private func writeTemp(_ d: Dict, _ name: String) throws -> URL {
        let u = FileManager.default.temporaryDirectory.appendingPathComponent("fltut-\(name)-\(UUID().uuidString).json")
        try JSON.encodePretty(d).write(to: u)
        return u
    }

    /// render the whole video (saves the plan first when it has a file)
    @MainActor
    func render() {
        guard !busy, hasPlan else { return }
        if let u = planURL { try? save(to: u) }
        stopWarm()                                              // (the video gets every core)
        do {
            let plan = try writeTemp(planDict(), "render")
            let out = defaultVideoURL
            videoURL = out
            let snap = encoded()
            run(.render, "Making your video", ["render", plan.path, "--out", out.path, "--progress"], output: out)
            job?.snapshot = snap
        } catch { alert = error.localizedDescription }
    }

    /// what the preview pane's play button makes: one scene alone, or the hook into the first scene,
    /// as a quick preview: as fast as it can be made (720p, 30 fps; see QUICK_SCALE
    /// in render.py). nil if there's nothing to play
    func previewPlan(_ target: String) -> (plan: Dict, name: String)? {
        var d = planDict()
        let sc = d["scenes"]?.array?.compactMap(\.object) ?? []
        var one: Dict
        let name: String
        if target == "intro" {
            guard let i = sc.firstIndex(where: { $0.flag("skip") != true }) else { return nil }
            one = sc[i]
            name = "the intro"
        } else {
            guard let i = scenes.firstIndex(where: { $0.id.uuidString == target }), i < sc.count else { return nil }
            one = sc[i].filter { !introKeys.contains($0.key) }
            one["audio"] = playing(scenes[i].id)                // (a build-up's sounds under it too)
            name = "\u{201C}" + (scenes[i].d.str("title") ?? "scene").replacingOccurrences(of: "\n", with: " ") + "\u{201D}"
        }
        one.removeValue(forKey: "skip")
        one.removeValue(forKey: "stack")
        one.removeValue(forKey: "seamless")
        d["scenes"] = .array([.object(one)])
        d["fps"] = .number(30)
        d["quick"] = .bool(true)
        d.removeValue(forKey: "video")
        return (d, name)
    }

    /// what scene `id` plays: its own sounds, plus (when it stacks) everything the scene before it in
    /// the video plays (fltut/plan.py stacked_audio)
    func playing(_ id: UUID) -> JSON? {
        let inc = scenes.filter { $0.d.flag("skip") != true }
        guard let i = inc.firstIndex(where: { $0.id == id }) else { return scenes.first { $0.id == id }?.d["audio"] }
        return Self.stacked(inc.map(\.d), i)
    }

    static func stacked(_ list: [Dict], _ i: Int) -> JSON {
        let own = list[i]["audio"] ?? .string("mix")
        guard i > 0, list[i].flag("stack") == true, let mine = own.ints else { return own }
        let under = stacked(list, i - 1)
        if under.string == "mix" { return .string("mix") }
        guard let u = under.ints else { return own }
        return .ints(Set(mine).union(u).sorted())
    }

    /// what a preview clip is made from, to tell whether it's still right
    private static func key(_ plan: Dict) -> Data { (try? JSON.encodePretty(plan)) ?? Data() }

    /// you're on `target` and its clip made from `key` is still what the plan says
    private func fresh(_ target: String, _ key: Data) -> Bool {
        stillTarget == target && previewPlan(target).map { Self.key($0.plan) } == key
    }

    /// The preview pane's play button: plays the clip of what's selected if it's still what the plan
    /// says, else makes it (a few seconds) and then plays it there, sound and all.
    @MainActor
    func playInPane(_ target: String) {
        let pp = PanePlayer.shared
        guard let (plan, name) = previewPlan(target) else { return }
        let key = Self.key(plan)
        if let w = warmJob {
            if w.target == target, warmKey == key, let c = warmClip, Stills.shared.want(c) {
                warmJob = nil                                   // (made ahead: it's the play button's now)
                warmClip = nil
                w.quiet = false
                clipJob = w
                clipKey = key
            } else {
                stopWarm()
            }
        }
        if pp.has(target, key) || pp.streams(target, key) {
            listen?.pause()
            pp.play()
            return
        }
        if makingPreview(target) != nil {
            guard clipKey != key else { return }                // (on its way: it plays once it can)
            stopClip()                                          // (made from the plan before an edit: the new one follows)
        } else if clipBusy {
            return
        }
        pp.halt()
        clipKey = key
        clipJob = makeClip(target, plan, key, name, quiet: false).job
    }

    /// a clip of `target` from `plan` (its `key`): made by the preview's own process, which already
    /// has the project and its audio loaded; it plays while it's made, once the drawing won't fall
    /// behind. `quiet`: made ahead in the background, for play to find (see `warmJob`)
    @MainActor
    private func makeClip(_ target: String, _ plan: Dict, _ key: Data, _ name: String, quiet: Bool) -> (job: Job, clip: AnyObject) {
        let pp = PanePlayer.shared
        let out = FileManager.default.temporaryDirectory.appendingPathComponent("fltut-preview-\(UUID().uuidString).mp4")
        var request: Dict = ["plan": .object(plan), "out": .string(out.path), "stream": .bool(true)]
        if quiet { request["workers"] = .number(2) }            // (light on the machine while you work)
        if target == "intro", let still = stillRequest(for: nil) {
            request["intro"] = .object(still.payload)                    // up to two bars past the drop
            request["bars"] = .number(2)
        }
        let job = Job(kind: .preview, title: "Making a preview of \(name)", output: out)
        job.target = target
        job.quiet = quiet
        let clip = Stills.shared.clip(request, quiet: quiet, progress: { p, rate in
            job.progress = p
            pp.streamProgress(p, rate: rate)
        }, stream: { [weak self] ev in
            guard let self, self.clipJob === job || self.warmJob === job else { return }
            switch ev {
            case let .audio(url, frames, fps, parts):
                pp.onStart = { [weak self] in self?.listen?.pause() }
                pp.mayStart = { [weak self] in self?.fresh(target, key) ?? false }
                pp.streamBegin(target: target, key: key, audio: url, frames: frames, fps: fps, parts: parts,
                               play: !job.quiet && self.stillTarget == target)
            case let .part(i, url, f0, f1):
                pp.streamPart(i, url, f0: f0, f1: f1)
            }
        }, done: { [weak self] err in
            job.finished = true
            job.error = err
            guard let self else { return }
            if self.warmJob === job {
                self.warmJob = nil
                self.warmClip = nil
            }
            if err == nil || err == "Stopped." {                 // (stopped from the pane: nothing to say)
                if self.clipJob === job { self.clipJob = nil }
            }
            guard err == nil else {
                pp.dropStream(target)
                if job.quiet, err == "Stopped." { self.warmLater() }      // (it gave way: made again after)
                return
            }
            // (only if you asked for it, you're still on it, and it's still what the plan says: the
            // clip is kept either way)
            let here = !job.quiet && self.fresh(target, key)
            pp.load(out, target: target, key: key, play: here)
            if here { self.listen?.pause() }
        })
        job.cancel = { Stills.shared.stopClip(clip) }
        return (job, clip)
    }

    /// after an edit, or anything else that asks for a picture: the clip being made ahead stops if
    /// it's out of date, and a moment after the last one, the clip of what you're looking at is made
    @MainActor
    func warmLater() {
        if let w = warmJob, w.target != stillTarget || previewPlan(stillTarget).map({ Self.key($0.plan) }) != warmKey {
            stopWarm()
        }
        warmTimer?.cancel()
        warmTimer = Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(1))
            guard !Task.isCancelled else { return }
            self?.warm()
        }
    }

    /// make the clip of what you're looking at ahead, unless it's there (or on its way) already. Not
    /// while the video (or the soundtrack) is being made, or while a clip is in the frame.
    @MainActor
    private func warm() {
        let pp = PanePlayer.shared
        let target = stillTarget
        guard warmJob == nil, !clipBusy, !busy, !pp.showing,
              let (plan, name) = previewPlan(target) else { return }
        let key = Self.key(plan)
        guard !pp.has(target, key), !pp.streams(target, key) else { return }
        guard !Stills.shared.busy else { return warmLater() }  // (a picture first)
        let (job, clip) = makeClip(target, plan, key, name, quiet: true)
        if job.finished { return }                              // (the preview couldn't start)
        warmJob = job
        warmKey = key
        warmClip = clip
    }

    @MainActor
    private func stopWarm() {
        guard let w = warmJob else { return }
        warmJob = nil
        warmClip = nil
        w.cancel?()
    }

    /// what the preview pane shows: "intro" or the selected scene's id
    var stillTarget: String {
        if case .scene(let id)? = pane, scenes.contains(where: { $0.id == id }) { return id.uuidString }
        return "intro"
    }

    /// the preview being made, if it's for this
    func makingPreview(_ target: String) -> Job? {
        guard let j = clipJob, !j.finished, j.target == target else { return nil }
        return j
    }

    /// just the soundtrack (a few seconds): hear volumes, sounds and transitions
    func listenNow(from id: UUID? = nil) {
        guard !busy, hasPlan else { return }
        let ids = scenes.filter { $0.d.flag("skip") != true }.map(\.id)
        let snap = encoded()
        do {
            let plan = try writeTemp(planDict(), "listen")
            let out = FileManager.default.temporaryDirectory.appendingPathComponent("fltut-listen-\(UUID().uuidString).wav")
            var starts: [Double] = []
            listen?.stop()
            run(.listen, "Mixing the soundtrack", ["render", plan.path, "--out", out.path, "--audio-only"], output: out,
                onLine: { l in
                    if l.hasPrefix("@@scenes ") { starts = l.dropFirst(9).split(separator: " ").compactMap { Double($0) } }
                }, onDone: { [weak self] in
                    guard let self, let l = Listen(url: out, ids: ids, starts: starts, snapshot: snap) else { return }
                    self.listen = l
                    self.job = nil
                    Task { @MainActor in PanePlayer.shared.pause() }
                    let at = (id ?? self.selectedSceneID).flatMap { l.start(of: $0) } ?? 0
                    l.play(at: at)
                })
        } catch { alert = error.localizedDescription }
    }

    private func run(_ kind: Job.Kind, _ title: String, _ args: [String], output: URL,
                     onLine: ((String) -> Void)? = nil, onDone: (() -> Void)? = nil) {
        let job = Job(kind: kind, title: title, output: output)
        self.job = job
        job.process = Backend.stream(args, line: { l in
            if l.hasPrefix("@@progress ") {
                job.progress = Double(l.dropFirst(11)) ?? job.progress
            } else if !l.hasPrefix("@@") {
                let t = l.trimmingCharacters(in: .whitespaces)
                if !t.isEmpty { job.status = t }
            }
            onLine?(l)
        }, done: { err in
            job.finished = true
            job.error = err
            if err == nil { onDone?() }
        })
    }

    /// stop the video (or the mix); with neither running, the preview clip
    func stopJob() {
        guard busy else { return stopClip() }
        job?.process?.terminate()
    }

    func stopClip() {
        if clipBusy { clipJob?.cancel?() }
    }
}

@Observable
final class Job {
    enum Kind { case render, preview, listen }
    let kind: Kind
    let title: String
    let output: URL
    let started = Date()
    var progress: Double?
    var status = "Starting…"
    var finished = false { didSet { if finished, ended == nil { ended = Date() } } }
    @ObservationIgnored private var ended: Date?
    /// how long it ran (so far, while it's running)
    var took: TimeInterval { (ended ?? Date()).timeIntervalSince(started) }
    var error: String?
    var process: Process?
    /// how to stop it when it isn't a process of its own (a preview clip)
    @ObservationIgnored var cancel: (() -> Void)?
    /// a preview's: what it's of ("intro" or a scene's id)
    var target: String?
    /// a preview's: made ahead in the background, nobody's waiting on it (yet)
    @ObservationIgnored var quiet = false
    /// a video's: the plan it was made from (to tell when it's been edited since)
    @ObservationIgnored var snapshot: Data?

    init(kind: Kind, title: String, output: URL) {
        self.kind = kind
        self.title = title
        self.output = output
    }

    var remaining: String? {
        guard let p = progress, p > 0.02, p < 1 else { return nil }
        let left = Date().timeIntervalSince(started) / p * (1 - p)
        if left < 60 { return "under a minute left" }
        return "about \(Int((left / 60).rounded())) min left"
    }
}

struct VideoItem: Identifiable {
    let url: URL
    var temporary = false
    var id: URL { url }
}

/// the soundtrack player behind Listen
@Observable
final class Listen {
    let url: URL
    let player: AVAudioPlayer
    let ids: [UUID]
    let starts: [Double]
    let snapshot: Data
    var time: Double = 0
    var playing = false
    private var timer: Timer?

    init?(url: URL, ids: [UUID], starts: [Double], snapshot: Data) {
        guard let p = try? AVAudioPlayer(contentsOf: url) else { return nil }
        self.url = url
        player = p
        self.ids = ids
        self.starts = starts.count == ids.count ? starts : ids.indices.map { _ in 0 }
        self.snapshot = snapshot
        p.prepareToPlay()
    }

    var duration: Double { player.duration }

    func start(of id: UUID) -> Double? { ids.firstIndex(of: id).map { starts[$0] } }

    func scene(at t: Double) -> UUID? {
        guard let i = starts.lastIndex(where: { $0 <= t + 0.001 }) else { return ids.first }
        return ids[i]
    }

    func play(at t: Double? = nil) {
        if let t { player.currentTime = max(0, min(t, duration)) }
        player.play()
        playing = true
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 1 / 30, repeats: true) { [weak self] _ in
            guard let self else { return }
            self.time = self.player.currentTime
            if !self.player.isPlaying { self.playing = false; self.timer?.invalidate() }
        }
    }

    func pause() {
        player.pause()
        playing = false
        timer?.invalidate()
        time = player.currentTime
    }

    func toggle() { playing ? pause() : play() }

    func seek(_ t: Double) {
        player.currentTime = max(0, min(t, duration))
        time = player.currentTime
    }

    func stop() {
        player.stop()
        playing = false
        timer?.invalidate()
    }
}

/// plays a voice line or other short file from the editor
@Observable
final class Audition {
    static let shared = Audition()
    var playingPath: String?
    private var player: AVAudioPlayer?
    private var timer: Timer?

    func toggle(_ path: String) {
        if playingPath == path { stop(); return }
        stop()
        guard let p = try? AVAudioPlayer(contentsOf: URL(fileURLWithPath: path)) else { return }
        player = p
        p.play()
        playingPath = path
        timer = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] _ in
            if self?.player?.isPlaying != true { self?.stop() }
        }
    }

    func stop() {
        player?.stop()
        player = nil
        playingPath = nil
        timer?.invalidate()
    }
}
