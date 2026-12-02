import AppKit
import AVFoundation
import SwiftUI

/// Starting a video from an FL project: which part of the song its instrument, loop and drum scenes
/// come from (fltut plan --section). The song's playlist in full, a pink window over the bars to
/// drag about (or by either edge), and play to hear just those bars.
struct SectionPicker: View {
    @Environment(Studio.self) private var studio
    let info: ProjectInfo
    let name: String
    /// changing the bars of a plan (Part of the song, over the editor), not starting one
    let changing: Bool
    @State private var start: Double
    @State private var end: Double
    @State private var player = SongPlayer()

    init(info: ProjectInfo, name: String, section: (Int, Int)? = nil) {
        self.info = info
        self.name = name
        changing = section != nil
        let n = max(1, ceil(info.song_bars))
        let s = section.map { [Double($0.0), Double($0.1)] } ?? info.suggested_section ?? []
        let a = max(0, min((s.first ?? 0).rounded(), n - 1))
        _start = State(initialValue: a)
        _end = State(initialValue: min(n, max(a + 1, (s.count > 1 ? s[1] : min(n, a + 16)).rounded())))
    }

    private var spb: Double { info.sec_per_bar }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 10) {
                Text(changing ? "PART OF THE SONG" : "NEW PROJECT \u{00B7} \(name)").font(Theme.font(11, .semibold)).tracking(1.4)
                    .foregroundStyle(Theme.pink).lineLimit(1).truncationMode(.middle)
                Text("Which part of the song?").font(Theme.font(30, .medium)).foregroundStyle(Theme.ink)
                Text(changing
                     ? "The scenes come from these bars, so pick where everything plays: usually the drop. Drag the pink window or its edges, and play it to check. Your opening line and colour stay."
                     : "Each instrument, loop and the drums gets its scene from these bars, so pick where everything plays: usually the drop. Drag the pink window or its edges, and play it to check.")
                    .font(Theme.font(14)).foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: 600, alignment: .leading)
            }
            .padding(.bottom, 28)
            SectionMap(info: info, start: $start, end: $end, player: player) {
                if player.playing { play() }                // moved while playing: from its new start
            }
            .frame(maxHeight: .infinity, alignment: .top)
            bar
        }
        .padding(.horizontal, 44).padding(.top, 58).padding(.bottom, 28)
        .background(Color.white)
        .task { await player.load(info.path) }
        .onDisappear { player.stop() }
    }

    private var bar: some View {
        HStack(spacing: 14) {
            Button { player.playing ? player.stop() : play() } label: {
                ZStack {
                    Rectangle().fill(player.playing ? Theme.pink : Theme.ink)
                    if player.ready {
                        Image(systemName: player.playing ? "stop.fill" : "play.fill")
                            .font(.system(size: 13, weight: .semibold)).foregroundStyle(.white)
                    } else if player.failed == nil {
                        ProgressView().controlSize(.small).tint(.white)
                    } else {
                        Image(systemName: "speaker.slash.fill").font(.system(size: 12)).foregroundStyle(.white)
                    }
                }
                .frame(width: 36, height: 36)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!player.ready)
            .keyboardShortcut(.space, modifiers: [])
            .help(player.playing ? "Stop (space)" : "Play these bars (space)")
            .animation(Motion.quick, value: player.playing)
            VStack(alignment: .leading, spacing: 3) {
                Text("Bars \(Int(start) + 1)\u{2013}\(Int(end))").font(Theme.font(15, .semibold)).foregroundStyle(Theme.ink)
                    .monospacedDigit()
                Group {
                    if let f = player.failed {
                        Text(f)
                    } else if !player.ready {
                        Text("Getting the song ready to play\u{2026}")
                    } else {
                        Text("\(Int(end - start)) bars \u{00B7} \(String(format: "%.1f", (end - start) * spb)) s")
                    }
                }
                .font(Theme.font(12)).foregroundStyle(Theme.muted).monospacedDigit().lineLimit(1)
            }
            Spacer(minLength: 20)
            Button("Cancel") { player.stop(); studio.chooseSection(nil) }
                .buttonStyle(.quiet)
                .keyboardShortcut(.cancelAction)
            Button("Use These Bars") { player.stop(); studio.chooseSection((Int(start), Int(end))) }
                .buttonStyle(PinkButtonStyle())
                .keyboardShortcut(.defaultAction)
        }
        .padding(.top, 18)
        .overlay(alignment: .top) { Rectangle().fill(Theme.hair).frame(height: 1) }
    }

    private func play() { player.play(from: start * spb, to: end * spb) }
}

/// FL's playlist, the whole song: tracks named down the side, clips over a bar ruler (each drawn the
/// way FL previews it: a pattern's notes as little dashes, an audio clip's waveform), the chosen bars
/// in a pink window with the clips in it pink, and, while it plays, the playhead
struct SectionMap: View {
    let info: ProjectInfo
    @Binding var start: Double
    @Binding var end: Double
    let player: SongPlayer
    var settled: () -> Void = {}

    @State private var mode: Mode?
    private enum Mode { case move(grab: Double), left, right }

    private let ruler: CGFloat = 24
    private let labelW: CGFloat = 178
    private var total: Double { max(1, ceil(info.song_bars)) }

    var body: some View {
        GeometryReader { g in
            let n = CGFloat(max(1, info.tracks.count))
            let rowH = max(4, min(22, floor((g.size.height - ruler - 6) / n) - 1))
            let w = max(10, g.size.width - labelW - 18)
            HStack(alignment: .top, spacing: 18) {
                VStack(alignment: .leading, spacing: 1) {
                    ForEach(info.tracks) { t in
                        let on = t.clips.contains { $0.end > start && $0.start < end }
                        Text(Self.tidy(info.trackLabel(t)))
                            .font(Theme.font(min(12, max(8, rowH - 6)), on ? .medium : .regular))
                            .foregroundStyle(on ? Theme.ink : Theme.faint)
                            .lineLimit(1).truncationMode(.tail)
                            .frame(maxWidth: .infinity, minHeight: rowH, maxHeight: rowH, alignment: .leading)
                        .opacity(rowH >= 9 ? 1 : 0)
                    }
                }
                .frame(width: labelW, alignment: .leading)
                .padding(.top, ruler + 3)
                .animation(Motion.fade, value: start)
                .animation(Motion.fade, value: end)
                map(width: w, rowH: rowH)
                    .frame(width: w, height: ruler + 3 + n * (rowH + 1) + 2)
            }
        }
    }

    /// a track's name without the sample pack tags and credits FL's browser leaves on it
    /// ("PERC - BLICKBEEP [MUSGO]" is "PERC - BLICKBEEP", "KICK - CRUSHED @shadx2" is "KICK - CRUSHED")
    static func tidy(_ s: String) -> String {
        var t = s.replacingOccurrences(of: #"\s*\[[^\]]*\]?"#, with: "", options: .regularExpression)
        t = t.replacingOccurrences(of: #"\s*@\S*"#, with: "", options: .regularExpression)
        t = t.replacingOccurrences(of: #"[\s\-+,.…]+$"#, with: "", options: .regularExpression)
        t = t.replacingOccurrences(of: #"\s{2,}"#, with: " ", options: .regularExpression)
        t = t.trimmingCharacters(in: .whitespaces)
        return t.isEmpty ? s : t
    }

    /// a small deterministic hash, for drawing the same pattern the same way every time
    private static func hash(_ a: Int, _ b: Int) -> Int {
        var h = UInt64(bitPattern: Int64(a &* 73_856_093 ^ b &* 19_349_663))
        h ^= h >> 13; h = h &* 0x5bd1e995; h ^= h >> 15
        return Int(h & 0x7fff_ffff)
    }

    /// what's drawn inside a clip: a pattern's notes, or an audio clip's waveform
    private func inside(_ c: ClipInfo, row: Int, in r: CGRect, barW: CGFloat) -> Path {
        var p = Path()
        let top = r.minY + 3, h = r.height - 6
        guard h >= 4, r.width >= 4 else { return p }
        if c.pattern < 0 {
            // audio: a waveform, the bars of it every 2 points
            var x = r.minX + 2
            var i = Int(c.start * 8)
            while x < r.maxX - 2 {
                let a = 0.25 + 0.75 * Double(Self.hash(row &* 31 &+ 7, i) % 100) / 100
                let bh = max(1, h * a)
                p.addRect(CGRect(x: x, y: r.midY - bh / 2, width: 1, height: bh))
                x += 2; i += 1
            }
        } else {
            // a pattern: a note on most sixteenths, on a few rows, the same every time it's played
            let lanes = max(2, min(5, Int(h / 3)))
            let laneH = h / CGFloat(lanes)
            let step = barW / 4
            guard step >= 2 else { return p }
            var j = 0
            var x = r.minX + 1
            while x < r.maxX - 1 {
                let k = Self.hash(c.pattern &+ 1, j % 16)
                if k % 5 != 0 {
                    let lane = k / 5 % lanes
                    let len = step * CGFloat(1 + (k / 7 % 3 == 0 ? 1 : 0)) - 1.5
                    let rect = CGRect(x: x, y: top + CGFloat(lane) * laneH + (laneH - 1.6) / 2,
                                      width: max(1, min(len, r.maxX - 1 - x)), height: 1.6)
                    p.addRect(rect)
                }
                x += step; j += 1
            }
        }
        return p
    }

    private func map(width w: CGFloat, rowH: CGFloat) -> some View {
        let x = { (b: Double) -> CGFloat in CGFloat(b / total) * w }
        let barAt = { (px: CGFloat) -> Double in Double(px / w) * total }
        return Canvas { ctx, size in
            let barW = x(1) - x(0)
            let body = CGRect(x: 0, y: ruler, width: size.width, height: size.height - ruler)
            // lanes, a faint stripe on every other one
            for r in info.tracks.indices where r % 2 == 1 {
                let y = ruler + 3 + CGFloat(r) * (rowH + 1)
                ctx.fill(Path(CGRect(x: 0, y: y - 0.5, width: size.width, height: rowH + 1)), with: .color(Color(white: 0.982)))
            }
            // the chosen bars, washed pink under the clips
            ctx.fill(Path(CGRect(x: x(start), y: body.minY, width: x(end) - x(start), height: body.height)),
                     with: .color(Theme.pink.opacity(0.07)))
            // the ruler: FL's bar numbers, and a faint line every 4 bars
            let every: Double = x(4) - x(0) > 30 ? 4 : (x(8) - x(0) > 30 ? 8 : 16)
            var b = 0.0
            while b < total {
                ctx.fill(Path(CGRect(x: x(b), y: ruler - 7, width: 1, height: 7)), with: .color(Color(white: 0.82)))
                ctx.draw(Text("\(Int(b) + 1)").font(Theme.font(10)).foregroundColor(Theme.faint),
                         at: CGPoint(x: x(b) + 4, y: 4), anchor: .topLeading)
                b += every
            }
            ctx.fill(Path(CGRect(x: 0, y: ruler, width: size.width, height: 1)), with: .color(Theme.hair))
            var g = 4.0
            while g < total {
                ctx.fill(Path(CGRect(x: x(g), y: ruler + 1, width: 1, height: size.height - ruler)), with: .color(Color(white: 0.945)))
                g += 4
            }
            // the clips: grey with what's in them, pink where they're in the chosen bars
            for (r, t) in info.tracks.enumerated() {
                let y = ruler + 3 + CGFloat(r) * (rowH + 1) + 1
                for c in t.clips {
                    let rect = CGRect(x: x(c.start) + 0.5, y: y, width: max(1, x(c.end) - x(c.start) - 1.5), height: rowH - 2)
                    let shape = Path(roundedRect: rect, cornerRadius: min(2, rect.height / 4))
                    let marks = inside(c, row: r, in: rect, barW: barW)
                    ctx.fill(shape, with: .color(Color(white: 0.86)))
                    ctx.fill(marks, with: .color(Color(white: 0.64)))
                    let a = max(c.start, start), e = min(c.end, end)
                    if e > a {
                        ctx.drawLayer { l in
                            l.clip(to: Path(CGRect(x: x(a), y: rect.minY, width: max(1, x(e) - x(a)), height: rect.height)))
                            l.fill(shape, with: .color(Theme.pink))
                            l.fill(marks, with: .color(.white.opacity(0.9)))
                        }
                    }
                }
            }
        }
        .overlay(alignment: .topLeading) {
            // the chosen bars: the rest faded back, pink edges with grips, and the bars on the ruler
            GeometryReader { g in
                let s0 = x(start), s1 = x(end), h = g.size.height - ruler
                ZStack(alignment: .topLeading) {
                    Rectangle().fill(.white.opacity(0.5)).frame(width: max(0, s0), height: h).offset(y: ruler)
                    Rectangle().fill(.white.opacity(0.5)).frame(width: max(0, w - s1), height: h).offset(x: s1, y: ruler)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 2, height: h).offset(x: s0 - 1, y: ruler)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 2, height: h).offset(x: s1 - 1, y: ruler)
                    grip.offset(x: s0 - 5, y: ruler + h / 2 - 16)
                    grip.offset(x: s1 - 5, y: ruler + h / 2 - 16)
                    // the chosen bars, named on the ruler
                    ZStack {
                        Rectangle().fill(Theme.pinkDeep)
                        if s1 - s0 > 44 {
                            Text("\(Int(start) + 1)\u{2013}\(Int(end))")
                                .font(Theme.font(10.5, .semibold)).foregroundStyle(.white).monospacedDigit()
                                .lineLimit(1)
                        }
                    }
                    .frame(width: max(2, s1 - s0 + 1), height: ruler - 4)
                    .offset(x: s0 - 1, y: 0)
                }
                .animation(mode == nil ? Motion.snappy : nil, value: start)
                .animation(mode == nil ? Motion.snappy : nil, value: end)
            }
            .allowsHitTesting(false)
        }
        .overlay(alignment: .topLeading) {
            // the playhead, while it plays
            TimelineView(.animation(paused: !player.playing)) { _ in
                if player.playing {
                    let px = x(player.time / max(info.sec_per_bar, 0.001))
                    ZStack(alignment: .topLeading) {
                        Path { p in
                            p.move(to: CGPoint(x: px - 5, y: ruler - 7))
                            p.addLine(to: CGPoint(x: px + 5, y: ruler - 7))
                            p.addLine(to: CGPoint(x: px, y: ruler))
                            p.closeSubpath()
                        }
                        .fill(Theme.ink)
                        Rectangle().fill(Theme.ink).frame(width: 1.5).offset(x: px - 0.75, y: ruler)
                    }
                }
            }
            .allowsHitTesting(false)
        }
        .contentShape(Rectangle())
        .gesture(DragGesture(minimumDistance: 0).onChanged { v in
            if mode == nil {
                let x0 = v.startLocation.x
                if abs(x0 - x(start)) < 8 {
                    mode = .left
                } else if abs(x0 - x(end)) < 8 {
                    mode = .right
                } else if x0 > x(start), x0 < x(end) {
                    mode = .move(grab: barAt(x0) - start)
                } else {                                    // somewhere else: the window jumps there
                    let len = end - start
                    start = max(0, min(total - len, floor(barAt(x0))))
                    end = start + len
                    mode = .move(grab: barAt(x0) - start)
                }
            }
            switch mode {
            case .left:
                start = max(0, min(end - 1, barAt(v.location.x).rounded()))
            case .right:
                end = max(start + 1, min(total, barAt(v.location.x).rounded()))
            case .move(let grab):
                let len = end - start
                start = max(0, min(total - len, (barAt(v.location.x) - grab).rounded()))
                end = start + len
            case nil: break
            }
        }.onEnded { _ in
            mode = nil
            settled()
        })
        .onContinuousHover { phase in
            if case .active(let p) = phase {
                if abs(p.x - x(start)) < 8 || abs(p.x - x(end)) < 8 { NSCursor.resizeLeftRight.set() }
                else if p.x > x(start), p.x < x(end) { NSCursor.openHand.set() }
                else { NSCursor.pointingHand.set() }
            } else {
                NSCursor.arrow.set()
            }
        }
    }

    /// a handle on an edge of the window: a pink tab with two grip lines
    private var grip: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 2).fill(Theme.pinkDeep)
            HStack(spacing: 2) {
                Rectangle().fill(.white.opacity(0.85)).frame(width: 1, height: 12)
                Rectangle().fill(.white.opacity(0.85)).frame(width: 1, height: 12)
            }
        }
        .frame(width: 10, height: 32)
        .shadow(color: .black.opacity(0.15), radius: 2, y: 1)
    }
}

/// the whole song as one sound file (fltut song), played a stretch at a time
@Observable
final class SongPlayer {
    private(set) var ready = false
    private(set) var failed: String?
    private(set) var playing = false
    @ObservationIgnored private var player: AVAudioPlayer?
    @ObservationIgnored private var stopAt: TimeInterval = 0
    @ObservationIgnored private var timer: Timer?

    var time: TimeInterval { player?.currentTime ?? 0 }

    @MainActor
    func load(_ project: String) async {
        do {
            let out = try await Backend.run(["song", project])
            let path = out.split(separator: "\n").last.map { String($0).trimmingCharacters(in: .whitespaces) } ?? ""
            let p = try AVAudioPlayer(contentsOf: URL(fileURLWithPath: path))
            p.prepareToPlay()
            player = p
            ready = true
        } catch {
            failed = "Couldn't get the song ready to play"
        }
    }

    func play(from a: TimeInterval, to b: TimeInterval) {
        guard let p = player else { return }
        Audition.shared.stop()
        p.pause()
        p.currentTime = max(0, min(a, p.duration))
        stopAt = b
        p.play()
        playing = true
        timer?.invalidate()
        timer = Timer.scheduledTimer(withTimeInterval: 0.03, repeats: true) { [weak self] _ in
            guard let self, let p = self.player else { return }
            if !p.isPlaying || p.currentTime >= self.stopAt { self.stop() }
        }
    }

    func stop() {
        player?.pause()
        playing = false
        timer?.invalidate()
        timer = nil
    }
}
