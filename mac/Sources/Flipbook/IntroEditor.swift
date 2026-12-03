import AppKit
import AVFoundation
import SwiftUI
import UniformTypeIdentifiers

func wordKey(_ w: String) -> String { w.lowercased().filter { $0.isLetter || $0.isNumber } }

/// the intro in four tabs: the words (and how the key word and picture look), the voice saying
/// them, the way into the drop, and what's added on top
enum IntroTab: String { case words, voice, drop, extras }

struct IntroEditor: View {
    @Environment(Studio.self) private var studio
    @AppStorage("introTab.v2") private var tab: IntroTab = .words

    var body: some View {
        let d = studio.introBinding
        let s = d.wrappedValue
        let words = (s.str("intro_text") ?? "").split(whereSeparator: \.isWhitespace).map(String.init)
        VStack(alignment: .leading, spacing: 30) {
            VStack(alignment: .leading, spacing: 8) {
                Text("INTRO · THE HOOK").font(Theme.font(11, .semibold)).tracking(1.2).foregroundStyle(Theme.pink)
                TextField("how to make beats like", text: hookText(d), axis: .vertical)
                    .textFieldStyle(.plain)
                    .font(Theme.font(30, .medium))
                    .lineLimit(1...3)
                    .help("Spoken over a white screen before the first scene. The beat fades in under it and drops on the first scene.")
            }
            VStack(alignment: .leading, spacing: 26) {
                let extras = s["intro_overlays"]?.array?.count ?? 0
                // (a tab holding a file that can't be found says so)
                let gone = studio.missingFiles.filter { $0.pane == .intro }
                let voiceGone = gone.contains { $0.what == "The voice line" }
                TabStrip(selection: $tab, tabs: [(.words, "Words"), (.voice, voiceGone ? "Voice  \u{26A0}\u{FE0E}" : "Voice"), (.drop, "Into the drop"),
                                                 (.extras, gone.count > (voiceGone ? 1 : 0) ? "Extras  \u{26A0}\u{FE0E}" : extras > 0 ? "Extras  \(extras)" : "Extras")])
                ZStack(alignment: .topLeading) {           // (the tabs fade over each other, not stack)
                    VStack(alignment: .leading, spacing: 30) {    // (a tab with several sections lays them out)
                        switch tab {
                        case .words:
                            WordsSection(d: d, words: words)
                            LookSection(d: d)
                        case .voice: VoiceSection(d: d)
                        case .drop:
                            if let info = studio.info { DropSection(d: d, info: info) } else { ProjectMissing() }
                        case .extras:
                            EditorSection(title: "Visualizers") { OverlaysSection(d: d, key: "intro_overlays", target: "intro", hook: true, viz: true) }
                            EditorSection(title: "Overlays") { OverlaysSection(d: d, key: "intro_overlays", target: "intro", hook: true) }
                        }
                    }
                    .id(tab)
                    .transition(.asymmetric(insertion: .opacity.combined(with: .offset(y: 6)), removal: .opacity))
                }
                .frame(maxWidth: .infinity, alignment: .topLeading)
            }
        }
        .task(id: Studio.voiceShapeKey(s)) {             // the voice's length, loudness and spectrum
            try? await Task.sleep(for: .milliseconds(250))
            if !Task.isCancelled { await studio.loadVoiceShape() }
        }
        .task(id: Studio.heardWordsKey(s)) {             // when each word is said in the voice line
            studio.heardWords = nil
            try? await Task.sleep(for: .milliseconds(400))
            if !Task.isCancelled { await studio.loadHeardWords() }
        }
    }

    /// editing the hook drops the word timings (they belong to the old words) and picks the voice
    /// line that says the most of the new text; typing the old text back restores the timings
    private func hookText(_ d: Binding<Dict>) -> Binding<String> {
        Binding(get: { d.wrappedValue.str("intro_text") ?? "" }, set: { v in d.wrappedValue = studio.hookEdit(d.wrappedValue, v) })
    }
}

struct WordsSection: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>
    let words: [String]

    var body: some View {
        let s = d.wrappedValue
        let times = s["intro_word_times"]?.doubles
        let keys = Studio.keyWords(s, words)
        let auto = studio.heardWords.flatMap { $0.times.count == words.count ? $0 : nil }
        let picWord = s["hook_images"]?.array?.first?.object?.str("word").map(wordKey)
        EditorSection(title: "", trailing: AnyView(
            HStack(spacing: 14) {
                if times != nil {
                    Button("Time automatically") { withAnimation(Motion.snappy) { _ = d.wrappedValue.removeValue(forKey: "intro_word_times") } }
                } else if !words.isEmpty {
                    Button("Set times by hand") { withAnimation(Motion.snappy) { d.wrappedValue["intro_word_times"] = .doubles(guessTimes()) } }
                }
            }.buttonStyle(.text).font(Theme.font(12))
        )) {
            if words.isEmpty {
                Text("Type the hook above.").font(Theme.font(13)).foregroundStyle(Theme.faint)
            } else {
                Grid(alignment: .leading, horizontalSpacing: 28, verticalSpacing: 8) {
                    GridRow {
                        Text("Word")
                        Text("Appears at").help("Seconds into the voice file")
                        Text("Key word").help("Key words get their own font, colour and a stronger boil")
                        Text("Picture").help("The picture pops in on this word")
                    }
                    .font(Theme.font(11, .semibold)).foregroundStyle(Theme.muted)
                    ForEach(Array(words.enumerated()), id: \.offset) { i, w in
                        let key = keys.contains(wordKey(w))
                        GridRow {
                            Text(key ? w.uppercased() : w)
                                .font(Theme.font(15, key ? .bold : .regular))
                                .foregroundStyle(key ? Theme.pink : Theme.ink)
                            if let times, i < times.count {
                                NumberField(value: Binding(get: { times[i] }, set: { v in
                                    var t = times
                                    t[i] = (v * 100).rounded() / 100
                                    d.wrappedValue["intro_word_times"] = .doubles(t)
                                }), range: 0...30, step: 0.05, unit: "s", width: 60)
                            } else if let auto {
                                Text(auto.found[i] ? String(format: "%.2f s", auto.times[i]) : String(format: "%.2f s  not heard", auto.times[i]))
                                    .font(Theme.font(13)).monospacedDigit()
                                    .foregroundStyle(auto.found[i] ? Theme.muted : Theme.faint)
                            } else {
                                Text("auto").font(Theme.font(13)).foregroundStyle(Theme.faint)
                            }
                            Toggle("", isOn: Binding(get: { key }, set: { on in setKeyWord(wordKey(w), on, keys) }))
                                .toggleStyle(.square).labelsHidden()
                            Toggle("", isOn: Binding(get: { wordKey(w) == picWord }, set: { on in setPictureWord(on ? wordKey(w) : nil) }))
                                .toggleStyle(.square).labelsHidden()
                        }
                    }
                }
                if times == nil, let h = studio.heardWords {
                    Text(h.source == "speech"
                         ? "Heard \u{201C}\(h.heard.joined(separator: " "))\u{201D}. Each word appears when it\u{2019}s said; spoken words that aren\u{2019}t in the hook show nothing."
                         : "No speech model on this Mac, so the times are guessed from the loudness. Set them by hand if they\u{2019}re off.")
                        .font(Theme.font(11)).foregroundStyle(Theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    /// one key word stays a plain string (as older plans have it), several a list, none an empty list
    private func setKeyWord(_ k: String, _ on: Bool, _ current: Set<String>) {
        var set = current
        if on { set.insert(k) } else { set.remove(k) }
        var seen = Set<String>()
        let ordered = words.map(wordKey).filter { set.contains($0) && seen.insert($0).inserted }
        d.wrappedValue["hook_accent"] = ordered.count == 1 ? .string(ordered[0]) : .array(ordered.map { .string($0) })
    }

    private func guessTimes() -> [Double] {
        if let h = studio.heardWords, h.times.count == words.count { return h.times.map { ($0 * 100).rounded() / 100 } }
        var dur = 2.0
        if let p = d.wrappedValue.str("intro_voice"), let a = try? AVAudioPlayer(contentsOf: URL(fileURLWithPath: p)) { dur = a.duration }
        return words.indices.map { (Double($0) / Double(words.count) * dur * 0.9 * 100).rounded() / 100 }
    }

    private func setPictureWord(_ w: String?) {
        var imgs = d.wrappedValue["hook_images"]?.array?.compactMap(\.object) ?? []
        if imgs.isEmpty {
            guard w != nil else { return }
            imgs = [["size": .number(260)]]
        }
        if let w { imgs[0]["word"] = .string(w) } else { imgs[0].removeValue(forKey: "word") }
        d.wrappedValue["hook_images"] = .array(imgs.map { .object($0) })
    }
}

struct VoiceSection: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>
    @AppStorage("showVoiceEQ") private var showEQ = false

    var body: some View {
        let s = d.wrappedValue
        let path = s.str("intro_voice") ?? ""
        let voices = studio.info?.voices ?? []
        EditorSection(title: "Line") {
            Field(label: "Voice line") {
                HStack(spacing: 10) {
                    FlatPicker(selection: Binding(get: { path }, set: { d.wrappedValue["intro_voice"] = .string($0) }), options: (path.isEmpty ? [("", "Found from the hook")] : []) + voices.map { ($0.path, voiceLabel($0)) } + (!path.isEmpty && !voices.contains(where: { $0.path == path }) ? [(path, (path as NSString).lastPathComponent)] : []), width: 340)
                    Button("Your own…") { chooseVoice() }.buttonStyle(FlatButtonStyle())
                    PlayVoiceButton(d: d)
                }
                if !path.isEmpty, !FileManager.default.fileExists(atPath: path) {
                    MissingNote(text: "Can\u{2019}t find \((path as NSString).lastPathComponent). It was moved or deleted, so the intro would be silent.") { chooseVoice() }
                        .padding(.top, 8)
                }
            }
            Field(label: "Voice volume") {
                ValueSlider(value: d.number("voice_db", 0, dropDefault: true), range: -12...12, step: 0.5, defaultValue: 0, unit: "dB")
            }
        }
        VoiceFXSection(d: d)
        Folded(title: "EQ", open: $showEQ, changed: VoiceEQ.bands(s) != VoiceEQ.defaults) {
            VoiceEQSection(d: d)
        }
    }

    private func voiceLabel(_ v: VoiceInfo) -> String {
        let file = ((v.path as NSString).lastPathComponent as NSString).deletingPathExtension
        let who = file.lowercased().components(separatedBy: "how to").first?.trimmingCharacters(in: .whitespaces) ?? ""
        return who.isEmpty ? v.text : "\(v.text)  (\(who))"
    }

    private func chooseVoice() {
        let p = NSOpenPanel()
        p.allowedContentTypes = [.audio]
        p.directoryURL = Backend.voicesDir
        if p.runModal() == .OK, let u = p.url { d.wrappedValue["intro_voice"] = .string(u.path) }
    }
}

/// plays the voice line; with effects on, plays it through them (the Python side makes it in a second)
struct PlayVoiceButton: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>

    var body: some View {
        let s = d.wrappedValue
        let path = s.str("intro_voice") ?? ""
        let fx = voiceFXKeys.contains { s[$0] != nil } || s["voice_db"] != nil
        let now = Audition.shared.playingPath
        let playing = now != nil && (now == path || now == studio.voicePreview)
        if !path.isEmpty, FileManager.default.fileExists(atPath: path) {
            Button {
                if playing { Audition.shared.stop() }
                else if fx { Task { await studio.playVoice() } }
                else { Audition.shared.toggle(path) }
            } label: {
                if studio.makingVoice {
                    HStack(spacing: 6) { ProgressView().controlSize(.mini); Text("Play") }
                } else {
                    Label(playing ? "Stop" : "Play", systemImage: playing ? "stop.fill" : "play.fill")
                }
            }
            .buttonStyle(FlatButtonStyle())
            .help(fx ? "Plays the line with its effects" : "Plays the voice file")
        }
    }
}

struct VoiceFXSection: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>
    static let keys = ["voice_pitch", "voice_pitch_tape", "voice_crush", "voice_crush_on", "voice_stutter", "voice_stutter_beats"]

    var body: some View {
        let s = d.wrappedValue
        let hits = Int(s.num("voice_stutter") ?? 0)
        let crush = s.num("voice_crush") ?? 0
        let pitch = s.num("voice_pitch") ?? 0
        EditorSection(title: "Effects", trailing: s.keys.contains(where: Self.keys.contains)
            ? AnyView(Button("Clear") { for k in Self.keys { d.wrappedValue.removeValue(forKey: k) } }
                .buttonStyle(.quiet)) : nil) {
            Field(label: "Pitch", help: pitch == 0 ? "Semitones up or down. Decimals are cents: 0.5 is a quarter tone." : nil) {
                ValueSlider(value: Binding(get: { pitch }, set: { v in
                    let r = (v * 10).rounded() / 10
                    if r == 0 { d.wrappedValue.removeValue(forKey: "voice_pitch") } else { d.wrappedValue["voice_pitch"] = .number(r) }
                }), range: -12...12, step: 0.1, defaultValue: 0, unit: "st")
            }
            if pitch != 0 {
                Field(label: "Timing", help: s.flag("voice_pitch_tape") == true ? "Like speeding up a tape: higher is shorter and faster." : nil) {
                    Segments(selection: d.flag("voice_pitch_tape", false, dropFalse: true), options: [(false, "Keep timing"), (true, "Tape speed")])
                }
            }
            Field(label: "Stutter", help: "The start of the line, repeated on the beat before it plays: \u{201C}h-h-h-how to make\u{201D}. The first word glitches in on every hit. 0 is off.") {
                NumberField(value: Binding(get: { Double(hits) }, set: { v in
                    let n = Int(v.rounded())
                    if n == 0 { d.wrappedValue.removeValue(forKey: "voice_stutter") } else { d.wrappedValue["voice_stutter"] = .number(Double(n)) }
                }), range: 0...12, step: 1, unit: hits == 1 ? "hit" : "hits")
            }
            if hits > 0 {
                Field(label: "Each hit", help: "Anything from a 64th to a quarter note. It clicks onto the usual lengths on the way.") {
                    NoteLengthSlider(beats: d.number("voice_stutter_beats", 0.25, dropDefault: true), beatSeconds: studio.info?.beatSeconds)
                }
            }
            Field(label: "Bitcrush", help: "Fewer bits and a lower sample rate: gritty at 30%, a broken toy at 100%.") {
                ValueSlider(value: Binding(get: { (crush * 100).rounded() }, set: { v in
                    if v < 0.5 { d.wrappedValue.removeValue(forKey: "voice_crush") } else { d.wrappedValue["voice_crush"] = .number(v.rounded() / 100) }
                }), range: 0...100, step: 1, defaultValue: 0, unit: "%")
            }
            if crush > 0 && hits > 0 {
                Field(label: "Crush") {
                    Segments(selection: Binding(get: { s.str("voice_crush_on") ?? "all" }, set: { v in
                        if v == "all" { d.wrappedValue.removeValue(forKey: "voice_crush_on") } else { d.wrappedValue["voice_crush_on"] = .string(v) }
                    }), options: [("all", "Whole line"), ("stutter", "Just the stutter")])
                }
            }
        }
    }
}

/// a note length in beats on a log slider: the usual lengths sit evenly spaced and the thumb clicks
/// onto them, anything in between works too; the length is typed in milliseconds
struct NoteLengthSlider: View {
    @Binding var beats: Double
    var beatSeconds: Double?
    static let range = 0.0625...1.0
    static let names: [(Double, String)] = [(0.0625, "1/64"), (1.0 / 12, "1/32 triplet"), (0.125, "1/32"), (1.0 / 6, "1/16 triplet"),
                                            (0.1875, "dotted 1/32"), (0.25, "1/16"), (1.0 / 3, "1/8 triplet"), (0.375, "dotted 1/16"),
                                            (0.5, "1/8"), (2.0 / 3, "1/4 triplet"), (0.75, "dotted 1/8"), (1, "1/4")]

    var body: some View {
        HStack(spacing: 12) {
            FlatSlider(value: position, range: Self.logRange).frame(width: Theme.sliderWidth)
            if let bs = beatSeconds {
                HStack(spacing: 4) {
                    TextField("", value: millis(bs), format: .number.precision(.fractionLength(0)))
                        .textFieldStyle(.box).multilineTextAlignment(.trailing)
                        .font(Theme.font(13, .medium)).monospacedDigit()
                        .frame(width: 52)
                    Text("ms").font(Theme.font(13)).foregroundStyle(Theme.muted)
                }
            }
            Text(Self.name(beats)).font(Theme.font(13, .medium)).foregroundStyle(Theme.pink)
                .frame(minWidth: 110, alignment: .leading)
            if abs(beats - 0.25) > 1e-6 {
                ResetButton { beats = 0.25 }
            }
        }
    }

    private func millis(_ bs: Double) -> Binding<Double> {
        Binding<Double>(get: { (beats * bs * 1000).rounded() }, set: { (ms: Double) in
            let b: Double = ((ms / 1000 / bs) * 10000).rounded() / 10000
            beats = min(Self.range.upperBound, max(Self.range.lowerBound, b))
        })
    }

    static let logRange: ClosedRange<Double> = log2(range.lowerBound)...log2(range.upperBound)

    /// the slider moves through log2(beats), so 1/32, 1/16 and 1/8 are evenly spaced
    private var position: Binding<Double> {
        Binding<Double>(get: {
            let b: Double = min(Self.range.upperBound, max(Self.range.lowerBound, beats))
            return log2(b)
        }, set: { (v: Double) in
            beats = Self.snap(pow(2.0, v))
        })
    }

    static func snap(_ v: Double) -> Double {
        if let n = names.first(where: { abs(log2(v / $0.0)) < 0.035 }) { return n.0 }
        return (v * 1000).rounded() / 1000
    }

    static func name(_ v: Double) -> String {
        if let n = names.first(where: { abs(v - $0.0) < 1e-4 }) { return n.1 }
        guard let lo = names.last(where: { $0.0 < v })?.1, let hi = names.first(where: { $0.0 > v })?.1 else { return "" }
        return "\(lo) \u{2192} \(hi)"
    }
}

struct LookSection: View {
    let d: Binding<Dict>
    @Environment(Studio.self) private var studio
    static let fonts = [("got heroin", "Got Heroin"), ("bodoni italic", "Bodoni italic"), ("didot italic", "Didot italic"),
                        ("snell", "Snell Roundhand"), ("new york italic", "New York italic")]

    var body: some View {
        let s = d.wrappedValue
        let img = s["hook_images"]?.array?.first?.object
        EditorSection(title: "Key word") {
            Field(label: "Font") {
                FlatPicker(selection: Binding(get: { s.str("hook_font") ?? "got heroin" }, set: { v in
                    if v == "got heroin" { d.wrappedValue.removeValue(forKey: "hook_font") } else { d.wrappedValue["hook_font"] = .string(v) }
                }), options: Self.fonts.map { ($0.0, $0.1) }, width: 220)
            }
            Field(label: "Colour") {
                HStack(spacing: 12) {
                    let hook = studio.top["colors"]?.object?.str("hook")    // (a hook of its own colour: a tint of that)
                    let rgb = s["hook_color"]?.doubles
                        ?? VideoLook.keyWordTint(accent: hook ?? studio.top.str("accent"), look: hook == nil ? studio.top.str("look") : nil)
                    ColorPicker("", selection: Binding(get: {
                        Color(red: rgb[0] / 255, green: rgb[1] / 255, blue: rgb[2] / 255)
                    }, set: { c in
                        guard let n = NSColor(c).usingColorSpace(.sRGB) else { return }
                        d.wrappedValue["hook_color"] = .doubles([n.redComponent, n.greenComponent, n.blueComponent].map { ($0 * 255).rounded() })
                    }), supportsOpacity: false).labelsHidden()
                    if s["hook_color"] != nil {
                        ResetButton { d.wrappedValue.removeValue(forKey: "hook_color") }
                    }
                }
            }
        }
        EditorSection(title: "Words") {
            Field(label: "Size") { SizeSlider(d: studio.topBinding, part: PartSize.hook) }
            Field(label: "Colour", help: "The whole video's hook (Look & settings, Colours).") {
                PartColorPicker(d: studio.topBinding, part: "hook", fallback: studio.top.str("accent") ?? VideoLook.defaultAccent)
            }
        }
        EditorSection(title: "Picture") {
            Field(label: "Picture", help: img == nil ? "A transparent PNG that pops in on a word of the hook. Tick the word it pops in on above." : nil) {
                HStack(spacing: 14) {
                    if let p = img?.str("path"), let im = NSImage(contentsOfFile: p) {
                        Image(nsImage: im).resizable().scaledToFit().frame(width: 56, height: 56)
                    }
                    Button(img?.str("path") == nil ? "Choose image…" : "Change…") { chooseImage() }.buttonStyle(FlatButtonStyle())
                    if img != nil {
                        Button("Remove") { d.wrappedValue.removeValue(forKey: "hook_images") }.buttonStyle(.text).font(Theme.font(12))
                    }
                }
            }
            if img != nil {
                Field(label: "Size") {
                    ValueSlider(value: Binding(get: { img?.num("size") ?? 260 }, set: { v in
                        var imgs = d.wrappedValue["hook_images"]?.array?.compactMap(\.object) ?? []
                        guard !imgs.isEmpty else { return }
                        imgs[0]["size"] = .number(v.rounded())
                        d.wrappedValue["hook_images"] = .array(imgs.map { .object($0) })
                    }), range: 80...700, step: 10, defaultValue: 260, unit: "px")
                }
            }
        }
    }

    private func chooseImage() {
        let p = NSOpenPanel()
        p.allowedContentTypes = [.png, .image]
        if p.runModal() == .OK, let u = p.url {
            var imgs = d.wrappedValue["hook_images"]?.array?.compactMap(\.object) ?? []
            if imgs.isEmpty {
                let words = (d.wrappedValue.str("intro_text") ?? "").split(separator: " ").map(String.init)
                imgs = [["size": .number(260), "word": .string(wordKey(words.last ?? ""))]]
            }
            imgs[0]["path"] = .string(u.path)
            d.wrappedValue["hook_images"] = .array(imgs.map { .object($0) })
        }
    }
}
