import AppKit
import SwiftUI

// MARK: when to show it

/// The guide (what to do in FL Studio, then in Flipbook) shows itself once, the first time the home
/// screen appears; the editor tour (it points at the real controls) once, the first time a project opens.
/// Help ▸ Flipbook Guide and Help ▸ Tour the Editor bring them back.
@Observable
final class GuideModel {
    static let shared = GuideModel()
    var showingGuide = false
    var touring = false

    private let d = UserDefaults.standard

    func offerGuide() {
        guard !d.bool(forKey: "guideSeen"), !showingGuide else { return }
        d.set(true, forKey: "guideSeen")
        withAnimation(.easeOut(duration: 0.35)) { showingGuide = true }
    }

    func showGuide() {
        touring = false
        withAnimation(.easeOut(duration: 0.3)) { showingGuide = true }
    }

    func closeGuide() { withAnimation(.easeOut(duration: 0.25)) { showingGuide = false } }

    func offerTour() {
        guard !d.bool(forKey: "tourSeen"), !touring, !showingGuide else { return }
        d.set(true, forKey: "tourSeen")
        withAnimation(.easeOut(duration: 0.3)) { touring = true }
    }

    func startTour() {
        showingGuide = false
        withAnimation(.easeOut(duration: 0.3)) { touring = true }
    }

    func endTour() { withAnimation(.easeOut(duration: 0.25)) { touring = false } }
}

// MARK: the steps

private enum GuideArtKind { case welcome, arrange, names, stems, start, hook, render }

private struct GuideStep {
    let eyebrow: String
    let short: String
    let title: String
    let body: String
    var note: String? = nil
    let art: GuideArtKind

    static let all: [GuideStep] = [
        GuideStep(eyebrow: "WELCOME", short: "Welcome",
                  title: "Your beat, as a video.",
                  body: "Flipbook reads an FL Studio project and plans a vertical video of how you made it: a spoken hook, then a scene for each part of the beat, each playing the sound it\u{2019}s about. A few minutes in FL Studio, then the rest happens here.",
                  art: .welcome),
        GuideStep(eyebrow: "IN FL STUDIO \u{00B7} 1 OF 3", short: "Arrange and save",
                  title: "Arrange the beat and save it.",
                  body: "Flipbook reads the .flp itself: the tempo, your patterns and their notes, the Playlist and the mixer. Lay the song out in the **Playlist** the way it plays, then save it (**\u{2318}S**).",
                  art: .arrange),
        GuideStep(eyebrow: "IN FL STUDIO \u{00B7} 2 OF 3", short: "Name your sounds",
                  title: "Name your channels and patterns.",
                  body: "The scene titles come from them: a **Serum 2** channel playing a pattern called **chords** becomes \u{201C}serum 2 chords\u{201D}. Put the loop maker\u{2019}s **@name** in the loop\u{2019}s channel name and the video credits them.",
                  art: .names),
        GuideStep(eyebrow: "IN FL STUDIO \u{00B7} 3 OF 3", short: "Export stems",
                  title: "Export stems for the real synth sounds.",
                  body: "**File \u{25B8} Export \u{25B8} Wave file\u{2026}**, tick **Split mixer tracks**, and save them next to the .flp (FL\u{2019}s default) or in a **stems** folder beside it. Flipbook finds them on its own.",
                  note: "Optional. Without stems, samples, drums and loops still play from your own files, and Serum and other plugins get a stand-in synth.",
                  art: .stems),
        GuideStep(eyebrow: "IN FLIPBOOK \u{00B7} 1 OF 3", short: "Start a project",
                  title: "Start a project from the .flp.",
                  body: "**New project** (\u{2318}N) and choose the .flp, or drop it on the window. Pick the part of the song with everything playing (usually the drop) and Flipbook plans the scenes from it: the hook and a preview of the beat, the loop, each instrument, the drums, then the whole beat.",
                  art: .start),
        GuideStep(eyebrow: "IN FLIPBOOK \u{00B7} 2 OF 3", short: "Write the hook",
                  title: "Write the hook.",
                  body: "The video opens on a line spoken over a white screen, like \u{201C}how to make beats like\u{2026}\u{201D}. Type it at the top of the **Intro**, pick its recording under **Voice**, and give the key word a picture under **Key word & picture**.",
                  note: "Voice lines live in fltut/voices, or choose any audio file with Other file\u{2026}",
                  art: .hook),
        GuideStep(eyebrow: "IN FLIPBOOK \u{00B7} 3 OF 3", short: "Shape it, render it",
                  title: "Shape the scenes, then render.",
                  body: "Click a scene to choose its bars and the sounds it plays; the preview on the right redraws as you go. **Listen** (\u{2318}L) to check it, then **Render video** (\u{2318}R) and choose where the MP4 goes. Later renders go to the same place; **Render Video As\u{2026}** (\u{21E7}\u{2318}R) picks another.",
                  art: .render),
    ]
}

// MARK: the guide

/// Seven pages over the whole window: a welcome, three things to do in FL Studio, three in Flipbook.
/// The rail lists them (the one you're on is white with a pink edge, like a scene in the editor);
/// ← → or Return move through them, Esc skips.
struct Guide: View {
    @Environment(Studio.self) private var studio
    @State private var step = 0
    @State private var forward = true
    @State private var shown = false
    @FocusState private var focused: Bool

    private let steps = GuideStep.all
    private var last: Int { steps.count - 1 }

    var body: some View {
        HStack(spacing: 0) {
            rail
            Rectangle().fill(Theme.hair).frame(width: 1)
            page
        }
        .background(Color.white)
        .ignoresSafeArea(.container, edges: .top)
        .focusable()
        .focused($focused)
        .focusEffectDisabled()
        .onKeyPress(.rightArrow) { next(); return .handled }
        .onKeyPress(.leftArrow) { back(); return .handled }
        .onAppear {
            focused = true
            withAnimation(.spring(response: 0.55, dampingFraction: 0.86).delay(0.08)) { shown = true }
        }
    }

    // MARK: the rail

    private var rail: some View {
        VStack(alignment: .leading, spacing: 0) {
            WindowDragArea().frame(height: Chrome.barHeight + 20)
            Wordmark(size: 19)
                .padding(.leading, 24)
                .padding(.bottom, 34)
            group("In FL Studio", 1...3)
                .padding(.bottom, 22)
            group("In Flipbook", 4...6)
            Spacer(minLength: 20)
            Text("Help \u{25B8} Flipbook Guide brings this back.")
                .font(Theme.font(11)).foregroundStyle(Theme.faint)
                .padding(.horizontal, 24).padding(.bottom, 20)
        }
        .frame(width: 236)
        .background(Theme.rail)
        .opacity(shown ? 1 : 0)
    }

    private func group(_ title: String, _ range: ClosedRange<Int>) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title.uppercased())
                .font(Theme.font(10.5, .semibold)).tracking(1.2).foregroundStyle(Theme.faint)
                .padding(.horizontal, 24).padding(.bottom, 8)
            ForEach(Array(range), id: \.self) { i in
                Button { go(i) } label: { RailStep(number: i - range.lowerBound + 1, title: steps[i].short,
                                                   current: i == step, done: i < step) }
                    .buttonStyle(.plain)
            }
        }
    }

    // MARK: the page

    private var page: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Spacer()
                Button("Skip") { finish() }
                    .buttonStyle(.quiet)
                    .keyboardShortcut(.cancelAction)
                    .help("Close the guide (Esc). Help \u{25B8} Flipbook Guide brings it back.")
            }
            .padding(.horizontal, 22)
            .frame(height: Chrome.barHeight + 8)
            .background { WindowDragArea() }
            ZStack(alignment: .leading) {
                StepPage(step: steps[step])
                    .id(step)
                    .transition(.asymmetric(
                        insertion: .opacity.combined(with: .offset(x: forward ? 28 : -28)),
                        removal: .opacity.combined(with: .offset(x: forward ? -28 : 28))))
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .padding(.horizontal, 56)
            .opacity(shown ? 1 : 0).offset(y: shown ? 0 : 14)
            footer
                .padding(.horizontal, 56).padding(.bottom, 30).padding(.top, 16)
                .opacity(shown ? 1 : 0)
        }
    }

    private var footer: some View {
        HStack(spacing: 10) {
            HStack(spacing: 4) {
                ForEach(0..<steps.count, id: \.self) { i in
                    Rectangle()
                        .fill(i == step ? Theme.pink : i < step ? Color(white: 0.72) : Color(white: 0.88))
                        .frame(width: i == step ? 22 : 8, height: 3)
                }
            }
            .animation(Motion.snappy, value: step)
            Spacer()
            if step > 0 {
                Button("Back") { back() }.buttonStyle(FlatButtonStyle())
                    .transition(.opacity)
            }
            if step < last {
                Button(step == 0 ? "Show me" : "Next") { next() }
                    .buttonStyle(PinkButtonStyle())
                    .keyboardShortcut(.defaultAction)
            } else if studio.hasPlan {
                Button("Done") { finish() }
                    .buttonStyle(PinkButtonStyle())
                    .keyboardShortcut(.defaultAction)
            } else {
                Button("Look around first") { finish() }.buttonStyle(FlatButtonStyle())
                Button("Choose an FL project\u{2026}") {
                    finish()
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { newFromProjectPanel(studio) }
                }
                .buttonStyle(PinkButtonStyle())
                .keyboardShortcut(.defaultAction)
            }
        }
        .animation(Motion.fade, value: step == 0)
    }

    // MARK: moving

    private func go(_ i: Int) {
        guard i != step, steps.indices.contains(i) else { return }
        forward = i > step
        withAnimation(.spring(response: 0.42, dampingFraction: 0.88)) { step = i }
    }

    private func next() { if step < last { go(step + 1) } }
    private func back() { if step > 0 { go(step - 1) } }
    private func finish() { GuideModel.shared.closeGuide() }
}

/// a step in the guide's rail: its number in a square, then its name
private struct RailStep: View {
    let number: Int
    let title: String
    let current: Bool
    let done: Bool
    @State private var hover = false

    var body: some View {
        HStack(spacing: 11) {
            ZStack {
                Rectangle().fill(current ? Theme.pink : done ? Color(white: 0.88) : Color.clear)
                Rectangle().strokeBorder(current || done ? Color.clear : Color(white: 0.8), lineWidth: 1)
                if done {
                    Image(systemName: "checkmark").font(.system(size: 8.5, weight: .bold)).foregroundStyle(Theme.muted)
                } else {
                    Text("\(number)").font(Theme.font(10.5, .semibold)).monospacedDigit()
                        .foregroundStyle(current ? Color.white : Theme.faint)
                }
            }
            .frame(width: 19, height: 19)
            Text(title)
                .font(Theme.font(13, current ? .semibold : .medium))
                .foregroundStyle(current ? Theme.ink : done ? Theme.muted : Color(white: 0.55))
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 22).frame(height: 36)
        .background(current ? Color.white : hover ? Color(white: 0.94) : Color.clear)
        .overlay(alignment: .leading) {
            Rectangle().fill(Theme.pink).frame(width: 2).opacity(current ? 1 : 0)
        }
        .contentShape(Rectangle())
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
        .animation(Motion.snappy, value: current)
    }
}

/// one page: the picture, then what to do
private struct StepPage: View {
    let step: GuideStep

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            GuideArt(kind: step.art)
                .frame(maxWidth: 640)
                .frame(height: 252)
                .background(Color(white: 0.965))
                .clipped()
            Text(step.eyebrow)
                .font(Theme.font(11, .semibold)).tracking(1.2).foregroundStyle(Theme.pink)
                .padding(.top, 30)
            Text(step.title)
                .font(Theme.font(28, .semibold)).tracking(-0.4).foregroundStyle(Theme.ink)
                .padding(.top, 8)
            Text(LocalizedStringKey(step.body))
                .font(Theme.font(14.5)).foregroundStyle(Theme.muted).lineSpacing(4)
                .frame(maxWidth: 580, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 12)
            if let n = step.note {
                Text(n)
                    .font(Theme.font(12.5)).foregroundStyle(Theme.faint).lineSpacing(2)
                    .frame(maxWidth: 580, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 10)
            }
        }
    }
}

// MARK: the pictures

/// flat drawings of what each step is about: square, hairlines, pink for what matters
private struct GuideArt: View {
    let kind: GuideArtKind

    var body: some View {
        Group {
            switch kind {
            case .welcome: WelcomeArt()
            case .arrange: ArrangeArt()
            case .names: NamesArt()
            case .stems: StemsArt()
            case .start: StartArt()
            case .hook: HookArt()
            case .render: RenderArt()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// a thing that comes in a moment after the picture does, rising a little
private struct ComeIn: ViewModifier {
    let index: Int
    var delay = 0.1
    @State private var on = false

    func body(content: Content) -> some View {
        content
            .opacity(on ? 1 : 0)
            .offset(y: on ? 0 : 8)
            .onAppear {
                withAnimation(.spring(response: 0.5, dampingFraction: 0.84).delay(delay + Double(index) * 0.09)) { on = true }
            }
    }
}

/// seconds since a fixed moment, for the drawings that move
private func clockTime(_ d: Date) -> Double { d.timeIntervalSinceReferenceDate }

private struct Hair: ViewModifier {
    func body(content: Content) -> some View {
        content.overlay { Rectangle().strokeBorder(Theme.hair, lineWidth: 1) }
    }
}

private extension View {
    func hairline() -> some View { modifier(Hair()) }
}

/// the .flp becomes the video: a project, the mark riffling, a vertical video
private struct WelcomeArt: View {
    var body: some View {
        HStack(spacing: 20) {
            VStack(spacing: 9) {
                MiniPlaylist(width: 92, rows: 5, rowHeight: 12, labels: false, playhead: false)
                    .padding(8)
                    .background(Color.white).hairline()
                Text("your .flp").font(Theme.font(11, .medium)).foregroundStyle(Theme.muted)
            }
            FlowArrow()
            FlipbookMark(size: 54, riffling: true)
            FlowArrow()
            VStack(spacing: 9) {
                VideoFrame(width: 92, hook: true)
                Text("the video").font(Theme.font(11, .medium)).foregroundStyle(Theme.muted)
            }
        }
    }
}

/// a hairline with a pink square travelling along it
private struct FlowArrow: View {
    var body: some View {
        TimelineView(.animation) { tl in
            let p = clockTime(tl.date).truncatingRemainder(dividingBy: 1.6) / 1.6
            ZStack(alignment: .leading) {
                Rectangle().fill(Color(white: 0.82)).frame(height: 1)
                Rectangle().fill(Theme.pink).frame(width: 5, height: 5)
                    .offset(x: CGFloat(p) * 51)
                    .opacity(sin(p * .pi))
            }
            .frame(width: 56)
        }
    }
}

/// a vertical video: white, the hook in pink, the wave under it
private struct VideoFrame: View {
    let width: CGFloat
    var hook = true

    var body: some View {
        let h = width * 16 / 9
        ZStack {
            Rectangle().fill(Color.white)
            VStack(spacing: width * 0.05) {
                if hook {
                    Text("how to make").font(Theme.font(width * 0.1, .bold)).foregroundStyle(Theme.pink)
                    Text("beats like").font(Theme.font(width * 0.1, .bold)).foregroundStyle(Theme.pink)
                }
                TimelineView(.animation) { tl in
                    MirrorWave(phase: clockTime(tl.date) * 2.2, amp: 0.85 + 0.15 * sin(clockTime(tl.date) * 3.1))
                        .stroke(Theme.pink, style: StrokeStyle(lineWidth: max(1, width * 0.014), lineCap: .round, lineJoin: .round))
                }
                .frame(width: width * 0.9, height: width * 0.5)
                .padding(.top, width * 0.08)
            }
        }
        .frame(width: width, height: h)
        .hairline()
    }
}

/// FL's Playlist, drawn small: tracks of clips over a bar ruler, a playhead going through
private struct MiniPlaylist: View {
    var width: CGFloat = 380
    var rows = 5
    var rowHeight: CGFloat = 22
    var labels = true
    var playhead = true

    private static let tracks: [(name: String, clips: [(Double, Double)], pink: Bool)] = [
        ("drums", [(0, 2), (2, 2), (4, 2), (6, 2)], false),
        ("808", [(2, 2), (4, 4)], false),
        ("chords", [(0, 4), (4, 4)], true),
        ("lead", [(4, 4)], true),
        ("loop", [(0, 8)], false),
    ]

    var body: some View {
        let unit = width / 8
        let tracks = Array(Self.tracks.prefix(rows))
        HStack(alignment: .top, spacing: 8) {
            if labels {
                VStack(alignment: .trailing, spacing: 0) {
                    Color.clear.frame(width: 1, height: 16)
                    ForEach(tracks.indices, id: \.self) { i in
                        Text(tracks[i].name).font(Theme.font(10, .medium)).foregroundStyle(Theme.faint)
                            .frame(height: rowHeight)
                    }
                }
            }
            VStack(alignment: .leading, spacing: 0) {
                if labels {
                    HStack(spacing: 0) {
                        ForEach(1...8, id: \.self) { b in
                            Text("\(b)").font(Theme.font(9, .medium)).foregroundStyle(Theme.faint)
                                .frame(width: unit, alignment: .leading)
                        }
                    }
                    .frame(height: 16)
                }
                ZStack(alignment: .topLeading) {
                    VStack(spacing: 0) {
                        ForEach(tracks.indices, id: \.self) { i in
                            ZStack(alignment: .leading) {
                                Rectangle().fill(Color.white)
                                ForEach(tracks[i].clips.indices, id: \.self) { k in
                                    let c = tracks[i].clips[k]
                                    Rectangle()
                                        .fill(tracks[i].pink ? Theme.pink.opacity(0.85) : Color(white: 0.84))
                                        .frame(width: unit * c.1 - 2, height: rowHeight - 5)
                                        .offset(x: unit * c.0 + 1)
                                }
                            }
                            .frame(width: width, height: rowHeight)
                            .overlay(alignment: .bottom) { Rectangle().fill(Theme.hair).frame(height: labels ? 1 : 0) }
                        }
                    }
                    if playhead {
                        TimelineView(.animation) { tl in
                            let p = clockTime(tl.date).truncatingRemainder(dividingBy: 6) / 6
                            Rectangle().fill(Theme.ink).frame(width: 1.5, height: rowHeight * CGFloat(tracks.count))
                                .offset(x: CGFloat(p) * width)
                        }
                    }
                }
                .frame(width: width, height: rowHeight * CGFloat(tracks.count), alignment: .topLeading)
                .clipped()
            }
        }
    }
}

/// a key on the keyboard
private struct Keycap: View {
    let text: String
    var body: some View {
        Text(text).font(Theme.font(13, .semibold)).foregroundStyle(Theme.ink)
            .padding(.horizontal, 10).frame(height: 30)
            .background(Color.white).hairline()
    }
}

private struct ArrangeArt: View {
    var body: some View {
        HStack(alignment: .bottom, spacing: 26) {
            MiniPlaylist()
                .padding(14)
                .background(Color.white).hairline()
            VStack(spacing: 6) {
                Keycap(text: "\u{2318}S")
                Text("save").font(Theme.font(10.5, .medium)).foregroundStyle(Theme.faint)
            }
            .modifier(ComeIn(index: 0, delay: 0.5))
        }
    }
}

/// a name as FL shows it, with what it is above it
private struct NameChip: View {
    let label: String
    let value: String
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(Theme.font(9.5, .semibold)).tracking(1).foregroundStyle(Theme.faint)
            Text(value).font(Theme.font(13, .medium)).foregroundStyle(Theme.ink)
                .padding(.horizontal, 10).frame(height: 30)
                .background(Color.white).hairline()
        }
    }
}

private struct NamesArt: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 28) {
            row([("CHANNEL", "Serum 2"), ("PATTERN", "chords")], "serum 2 chords", 0)
            row([("CHANNEL", "loop @producer")], "loop by @producer", 1)
        }
    }

    private func row(_ parts: [(String, String)], _ result: String, _ i: Int) -> some View {
        HStack(alignment: .bottom, spacing: 12) {
            ForEach(parts.indices, id: \.self) { k in
                if k > 0 {
                    Text("+").font(Theme.font(14, .medium)).foregroundStyle(Theme.faint).frame(height: 30)
                }
                NameChip(label: parts[k].0, value: parts[k].1)
            }
            Image(systemName: "arrow.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.pink)
                .frame(width: 34, height: 30)
            VStack(alignment: .leading, spacing: 6) {
                Text("SCENE TITLE").font(Theme.font(9.5, .semibold)).tracking(1).foregroundStyle(Theme.pink)
                Text(result).font(Theme.font(21, .semibold)).tracking(-0.3).foregroundStyle(Theme.ink)
                    .frame(height: 30)
            }
            .modifier(ComeIn(index: i, delay: 0.35))
        }
        .frame(width: 520, alignment: .leading)
    }
}

private struct StemsArt: View {
    var body: some View {
        HStack(alignment: .center, spacing: 44) {
            VStack(alignment: .leading, spacing: 16) {
                HStack(spacing: 6) {
                    menuItem("File", on: false)
                    chevron
                    menuItem("Export", on: false)
                    chevron
                    menuItem("Wave file\u{2026}", on: true)
                }
                HStack(spacing: 9) {
                    ZStack {
                        Rectangle().fill(Theme.pink)
                        Image(systemName: "checkmark").font(.system(size: 9, weight: .heavy)).foregroundStyle(.white)
                    }
                    .frame(width: 16, height: 16)
                    Text("Split mixer tracks").font(Theme.font(13, .semibold)).foregroundStyle(Theme.ink)
                }
                .padding(.horizontal, 12).frame(height: 36)
                .background(Color.white).hairline()
                .modifier(ComeIn(index: 0, delay: 0.3))
            }
            VStack(alignment: .leading, spacing: 8) {
                file("doc", "my beat.flp", wave: false, indent: false).modifier(ComeIn(index: 0))
                file("folder", "stems", wave: false, indent: false).modifier(ComeIn(index: 1, delay: 0.5))
                file("waveform", "Kick.wav", wave: true, indent: true).modifier(ComeIn(index: 2, delay: 0.5))
                file("waveform", "808.wav", wave: true, indent: true).modifier(ComeIn(index: 3, delay: 0.5))
                file("waveform", "Serum 2.wav", wave: true, indent: true).modifier(ComeIn(index: 4, delay: 0.5))
            }
            .frame(width: 180, alignment: .leading)
        }
    }

    private var chevron: some View {
        Text("\u{203A}").font(Theme.font(15, .medium)).foregroundStyle(Theme.faint)
    }

    private func menuItem(_ t: String, on: Bool) -> some View {
        Text(t).font(Theme.font(12.5, on ? .semibold : .medium))
            .foregroundStyle(on ? Color.white : Theme.ink)
            .padding(.horizontal, 10).frame(height: 28)
            .background(on ? Theme.pink : Color.white)
            .overlay { Rectangle().strokeBorder(on ? Color.clear : Theme.hair, lineWidth: 1) }
    }

    private func file(_ icon: String, _ name: String, wave: Bool, indent: Bool) -> some View {
        HStack(spacing: 8) {
            if wave {
                MirrorWave().stroke(Theme.pink, style: StrokeStyle(lineWidth: 1.2, lineCap: .round, lineJoin: .round))
                    .frame(width: 22, height: 14)
            } else {
                Image(systemName: icon).font(.system(size: 12)).foregroundStyle(Theme.muted).frame(width: 22)
            }
            Text(name).font(Theme.font(12.5, wave ? .regular : .medium)).foregroundStyle(wave ? Theme.muted : Theme.ink)
        }
        .padding(.leading, indent ? 24 : 0)
    }
}

/// the scenes Flipbook plans, as the editor's list shows them
private let plannedScenes: [(icon: String, title: String)] = [
    ("text.quote", "Intro \u{00B7} the hook"),
    ("rectangle.split.3x1", "beat preview"),
    ("waveform", "original loop by @producer"),
    ("pianokeys", "serum 2 chords"),
    ("rectangle.split.3x1", "hard hitting drums"),
    ("rectangle.split.3x1", "final beat!"),
]

private struct StartArt: View {
    var body: some View {
        HStack(spacing: 30) {
            HStack(spacing: 9) {
                Image(systemName: "plus").font(.system(size: 12, weight: .semibold))
                Text("New project").font(Theme.font(13, .semibold))
                Spacer(minLength: 10)
                Text("\u{2318}N").font(Theme.font(11, .medium)).opacity(0.65)
            }
            .foregroundStyle(.white)
            .padding(.horizontal, 12).frame(width: 186, height: 36)
            .background(Theme.pink)
            Image(systemName: "arrow.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Theme.pink)
            VStack(spacing: 0) {
                ForEach(plannedScenes.indices, id: \.self) { i in
                    GuideSceneRow(icon: plannedScenes[i].icon, title: plannedScenes[i].title, selected: i == 0, size: 12.5)
                        .modifier(ComeIn(index: i, delay: 0.25))
                }
            }
            .frame(width: 236)
            .background(Theme.rail).hairline()
        }
    }
}

private struct GuideSceneRow: View {
    let icon: String
    let title: String
    let selected: Bool
    var size: CGFloat = 12.5

    var body: some View {
        HStack(spacing: size * 0.7) {
            Image(systemName: icon).font(.system(size: size * 0.82, weight: .medium))
                .foregroundStyle(selected ? Theme.pink : Theme.faint).frame(width: size * 1.2)
            Text(title).font(Theme.font(size, selected ? .semibold : .medium))
                .foregroundStyle(selected ? Theme.ink : Color(white: 0.3)).lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, size * 0.9).frame(height: size * 2.6)
        .background(selected ? Color.white : Color.clear)
        .overlay(alignment: .leading) { Rectangle().fill(Theme.pink).frame(width: 2).opacity(selected ? 1 : 0) }
    }
}

private struct HookArt: View {
    var body: some View {
        HStack(spacing: 44) {
            ZStack {
                Rectangle().fill(Color.white)
                VStack(spacing: 5) {
                    Text("how to make").font(Theme.font(13, .bold)).foregroundStyle(Theme.pink)
                    HStack(alignment: .firstTextBaseline, spacing: 5) {
                        Text("beats like").font(Theme.font(13, .bold)).foregroundStyle(Theme.pink)
                        Text("you").font(Theme.font(17, .heavy)).foregroundStyle(Theme.ink)
                    }
                    ZStack {
                        Rectangle().fill(Theme.pinkWash)
                        Image(systemName: "photo").font(.system(size: 14)).foregroundStyle(Theme.pink.opacity(0.7))
                    }
                    .frame(width: 44, height: 44)
                    .padding(.top, 6)
                    .modifier(ComeIn(index: 0, delay: 0.7))
                }
            }
            .frame(width: 118, height: 210)
            .hairline()
            VStack(alignment: .leading, spacing: 18) {
                HStack(spacing: 18) {
                    tab("Words", on: false)
                    tab("Voice", on: true)
                    tab("Key word & picture", on: false)
                }
                HStack(spacing: 12) {
                    ZStack {
                        Rectangle().fill(Theme.pink)
                        Image(systemName: "play.fill").font(.system(size: 9)).foregroundStyle(.white)
                    }
                    .frame(width: 26, height: 26)
                    TimelineView(.animation) { tl in
                        let t = clockTime(tl.date)
                        Squiggle(phase: t * 5, amp: 0.55 + 0.45 * abs(sin(t * 1.7)))
                            .stroke(Theme.pink, style: StrokeStyle(lineWidth: 1.5, lineCap: .round, lineJoin: .round))
                    }
                    .frame(width: 210, height: 30)
                }
                Text("miku how to make beats like.mp3")
                    .font(Theme.font(11.5)).foregroundStyle(Theme.faint)
            }
        }
    }

    private func tab(_ t: String, on: Bool) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(t).font(Theme.font(12.5, on ? .semibold : .medium)).foregroundStyle(on ? Theme.ink : Theme.muted)
            Rectangle().fill(on ? Theme.pink : Color.clear).frame(height: 2)
        }
        .fixedSize()
    }
}

/// a voice line drawn as one long mirrored wave
private struct Squiggle: Shape {
    var phase: Double
    var amp: Double

    func path(in r: CGRect) -> Path {
        var p = Path()
        for sign in [1.0, -1.0] {
            for i in 0...120 {
                let u = Double(i) / 120
                let env = pow(sin(.pi * u), 0.8) * (0.55 + 0.45 * sin(u * 9 + phase * 0.3))
                let y = 0.5 + sign * 0.46 * amp * env * sin(u * 26 + phase)
                let pt = CGPoint(x: r.minX + r.width * u, y: r.minY + r.height * y)
                if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
            }
        }
        return p
    }
}

/// the editor, drawn small: scenes, the scene's bars with the pink window over them, the preview
private struct RenderArt: View {
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                Text("Projects  /  my beat").font(Theme.font(10, .medium)).foregroundStyle(Theme.muted)
                Spacer()
                Label("Listen", systemImage: "headphones").font(Theme.font(10, .medium)).foregroundStyle(Theme.muted)
                Text("Render video").font(Theme.font(10, .semibold)).foregroundStyle(.white)
                    .padding(.horizontal, 9).frame(height: 20).background(Theme.pink)
                    .modifier(ComeIn(index: 0, delay: 0.8))
            }
            .padding(.horizontal, 10).frame(height: 30)
            .overlay(alignment: .bottom) { Rectangle().fill(Theme.hair).frame(height: 1) }
            HStack(spacing: 0) {
                VStack(spacing: 0) {
                    ForEach(plannedScenes.indices, id: \.self) { i in
                        GuideSceneRow(icon: plannedScenes[i].icon, title: plannedScenes[i].title, selected: i == 3, size: 9.5)
                    }
                    Spacer(minLength: 0)
                }
                .frame(width: 140)
                .background(Theme.rail)
                Rectangle().fill(Theme.hair).frame(width: 1)
                VStack(alignment: .leading, spacing: 10) {
                    Text("serum 2 chords").font(Theme.font(14, .semibold)).foregroundStyle(Theme.ink)
                    TimelineView(.animation) { tl in
                        let p = (sin(clockTime(tl.date) * 0.9) + 1) / 2
                        ZStack(alignment: .leading) {
                            MiniPlaylist(width: 170, rows: 4, rowHeight: 10, labels: false, playhead: false)
                            Rectangle().fill(Theme.pink.opacity(0.16))
                                .overlay { Rectangle().strokeBorder(Theme.pink, lineWidth: 1.5) }
                                .frame(width: 170 / 2, height: 40)
                                .offset(x: CGFloat(p) * 170 / 2)
                        }
                        .frame(width: 170, height: 40, alignment: .leading)
                    }
                    HStack(spacing: 12) {
                        ForEach(["Sound", "Picture", "Transition"], id: \.self) { t in
                            Text(t).font(Theme.font(9.5, t == "Sound" ? .semibold : .medium))
                                .foregroundStyle(t == "Sound" ? Theme.ink : Theme.faint)
                        }
                    }
                    Spacer(minLength: 0)
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                Rectangle().fill(Theme.hair).frame(width: 1)
                VideoFrame(width: 70, hook: false)
                    .padding(.horizontal, 12)
                    .frame(maxHeight: .infinity)
                    .background(Theme.rail)
            }
        }
        .frame(width: 500, height: 196)
        .background(Color.white)
        .hairline()
    }
}

// MARK: the editor tour

/// where the tour can point: views mark themselves with `.tourAnchor("…")`
struct TourAnchorKey: PreferenceKey {
    static let defaultValue: [String: Anchor<CGRect>] = [:]
    static func reduce(value: inout [String: Anchor<CGRect>], nextValue: () -> [String: Anchor<CGRect>]) {
        value.merge(nextValue()) { $1 }
    }
}

extension View {
    func tourAnchor(_ id: String) -> some View {
        anchorPreference(key: TourAnchorKey.self, value: .bounds) { [id: $0] }
    }
}

/// Four stops over the editor, the first time a project opens: everything else dims, the part it's
/// about stays lit with a pink edge, and a note beside it says what it's for.
struct EditorTour: View {
    let rects: [String: CGRect]
    let size: CGSize
    @State private var at = 0
    @FocusState private var focused: Bool

    private enum Side { case right, left, below, inside }

    private struct Stop {
        let id: String
        let title: String
        let body: String
        let side: Side
    }

    private static let stops: [Stop] = [
        Stop(id: "sidebar", title: "Your video, scene by scene",
             body: "The intro, then a scene for each part of the beat. Click one to edit it, drag to reorder, and hover one for the eye that leaves it out.",
             side: .right),
        Stop(id: "editor", title: "Edit what\u{2019}s selected",
             body: "Start with the intro: type the hook and pick its voice line. A scene has its bars, the sounds it plays, its picture and how it comes in.",
             side: .inside),
        Stop(id: "preview", title: "See it as you go",
             body: "A still of the scene as it will look in the video, redrawn a moment after each change. Drag the line under it to move through the scene.",
             side: .left),
        Stop(id: "actions", title: "Hear it, then render it",
             body: "Listen (\u{2318}L) plays the soundtrack from the selected scene. Render video (\u{2318}R) makes the MP4: the first time, you choose where it goes. Right-click it to pick another place.",
             side: .below),
    ]

    var body: some View {
        let stops = Self.stops.filter { rects[$0.id] != nil }
        ZStack(alignment: .topLeading) {
            if stops.isEmpty {
                Color.clear.onAppear { GuideModel.shared.endTour() }
            } else {
                let i = min(at, stops.count - 1)
                let s = stops[i]
                let r = (rects[s.id] ?? .zero).intersection(CGRect(origin: .zero, size: size))
                Cutout(hole: r)
                    .fill(Color.black.opacity(0.34), style: FillStyle(eoFill: true))
                    .contentShape(Rectangle())
                    .onTapGesture {}
                Rectangle().strokeBorder(Theme.pink, lineWidth: 2)
                    .frame(width: r.width, height: r.height)
                    .offset(x: r.minX, y: r.minY)
                    .allowsHitTesting(false)
                note(s, i, stops.count)
                    .frame(width: 300)
                    .fixedSize(horizontal: false, vertical: true)
                    .offset(place(s.side, r))
                    .id(i)
                    .transition(.opacity.combined(with: .offset(y: 6)))
            }
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
        .animation(.spring(response: 0.38, dampingFraction: 0.9), value: at)
        .focusable()
        .focused($focused)
        .focusEffectDisabled()
        .onKeyPress(.rightArrow) { advance(stops.count); return .handled }
        .onKeyPress(.leftArrow) { if at > 0 { at -= 1 }; return .handled }
        .onAppear { focused = true }
    }

    private func note(_ s: Stop, _ i: Int, _ n: Int) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("\(i + 1) OF \(n)").font(Theme.font(10.5, .semibold)).tracking(1.2).foregroundStyle(Theme.pink)
            Text(s.title).font(Theme.font(16, .semibold)).foregroundStyle(Theme.ink).padding(.top, 7)
            Text(s.body).font(Theme.font(13)).foregroundStyle(Theme.muted).lineSpacing(3)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 6)
            HStack {
                Button("Skip tour") { GuideModel.shared.endTour() }
                    .buttonStyle(.quiet)
                    .keyboardShortcut(.cancelAction)
                Spacer()
                Button(i == n - 1 ? "Got it" : "Next") { advance(n) }
                    .buttonStyle(PinkButtonStyle())
                    .keyboardShortcut(.defaultAction)
            }
            .padding(.top, 16)
        }
        .padding(18)
        .background(Color.white)
        .overlay { Rectangle().strokeBorder(Theme.hair, lineWidth: 1) }
        .overlay(alignment: .top) { Rectangle().fill(Theme.pink).frame(height: 2) }
        .shadow(color: .black.opacity(0.12), radius: 18, y: 8)
    }

    private func advance(_ n: Int) {
        if at < n - 1 { at += 1 } else { GuideModel.shared.endTour() }
    }

    /// beside the part it's about, kept inside the window
    private func place(_ side: Side, _ r: CGRect) -> CGSize {
        let w: CGFloat = 300, h: CGFloat = 210, m: CGFloat = 14
        func clampX(_ x: CGFloat) -> CGFloat { min(max(m, x), size.width - w - m) }
        func clampY(_ y: CGFloat) -> CGFloat { min(max(m, y), size.height - h - m) }
        switch side {
        case .right: return CGSize(width: clampX(r.maxX + 16), height: clampY(r.minY + 70))
        case .left: return CGSize(width: clampX(r.minX - w - 16), height: clampY(r.minY + 70))
        case .below: return CGSize(width: clampX(r.maxX - w), height: clampY(r.maxY + 12))
        case .inside: return CGSize(width: clampX(r.minX + 40), height: clampY(r.maxY - h - 40))
        }
    }
}

/// the dimmed window with a hole where the tour is pointing (it slides from stop to stop)
private struct Cutout: Shape {
    var hole: CGRect

    var animatableData: AnimatablePair<AnimatablePair<CGFloat, CGFloat>, AnimatablePair<CGFloat, CGFloat>> {
        get { AnimatablePair(AnimatablePair(hole.minX, hole.minY), AnimatablePair(hole.width, hole.height)) }
        set { hole = CGRect(x: newValue.first.first, y: newValue.first.second, width: newValue.second.first, height: newValue.second.second) }
    }

    func path(in r: CGRect) -> Path {
        var p = Path()
        p.addRect(r)
        p.addRect(hole)
        return p
    }
}
