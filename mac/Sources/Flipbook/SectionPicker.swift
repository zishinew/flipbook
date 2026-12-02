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
    @State private var start: Double
    @State private var end: Double
    @State private var player = SongPlayer()

    init(info: ProjectInfo, name: String) {
        self.info = info
        self.name = name
        let n = max(1, ceil(info.song_bars))
        let s = info.suggested_section ?? []
        let a = max(0, min((s.first ?? 0).rounded(), n - 1))
        _start = State(initialValue: a)
        _end = State(initialValue: min(n, max(a + 1, (s.count > 1 ? s[1] : min(n, a + 16)).rounded())))
    }

    private var spb: Double { info.sec_per_bar }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 10) {
                Text("NEW PROJECT \u{00B7} \(name)").font(Theme.font(11, .semibold)).tracking(1.4)
                    .foregroundStyle(Theme.pink).lineLimit(1).truncationMode(.middle)
                Text("Which part of the song?").font(Theme.font(30, .medium)).foregroundStyle(Theme.ink)
                Text("Each instrument, loop and the drums gets its scene from these bars, so pick where everything plays: usually the drop. Drag the pink window or its edges, and play it to check.")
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

/// FL's playlist, the whole song: tracks named down the side, clips over a bar ruler, the chosen bars
/// in a pink window (the clips in it pink) and, while it plays, the playhead
struct SectionMap: View {
    let info: ProjectInfo
    @Binding var start: Double
    @Binding var end: Double
    let player: SongPlayer
    var settled: () -> Void = {}

    @State private var mode: Mode?
    private enum Mode { case move(grab: Double), left, right }

    private let ruler: CGFloat = 20
    private let labelW: CGFloat = 170
    private var total: Double { max(1, ceil(info.song_bars)) }

    var body: some View {
        GeometryReader { g in
            let n = CGFloat(max(1, info.tracks.count))
            let rowH = max(4, min(20, floor((g.size.height - ruler - 6) / n) - 1))
            let w = max(10, g.size.width - labelW - 14)
            HStack(alignment: .top, spacing: 14) {
                VStack(alignment: .trailing, spacing: 1) {
                    ForEach(info.tracks) { t in
                        Text(info.trackLabel(t))
                            .font(Theme.font(min(11.5, max(8, rowH - 4)))).foregroundStyle(Theme.muted)
                            .lineLimit(1).truncationMode(.tail)
                            .frame(height: rowH)
                            .opacity(rowH >= 9 ? 1 : 0)
                    }
                }
                .frame(width: labelW, alignment: .trailing)
                .padding(.top, ruler + 3)
                map(width: w, rowH: rowH)
                    .frame(width: w, height: ruler + 3 + n * (rowH + 1) + 2)
            }
        }
    }

    private func map(width w: CGFloat, rowH: CGFloat) -> some View {
        let x = { (b: Double) -> CGFloat in CGFloat(b / total) * w }
        let barAt = { (px: CGFloat) -> Double in Double(px / w) * total }
        return Canvas { ctx, size in
            // the ruler, FL's bar numbers, and a faint line every 4 bars
            let every: Double = x(4) - x(0) > 30 ? 4 : (x(8) - x(0) > 30 ? 8 : 16)
            var b = 0.0
            while b < total {
                ctx.fill(Path(CGRect(x: x(b), y: ruler - 6, width: 1, height: 6)), with: .color(Theme.faint))
                ctx.draw(Text("\(Int(b) + 1)").font(Theme.font(10)).foregroundColor(Theme.muted),
                         at: CGPoint(x: x(b) + 3, y: 2), anchor: .topLeading)
                b += every
            }
            var g = 4.0
            while g < total {
                ctx.fill(Path(CGRect(x: x(g), y: ruler, width: 1, height: size.height - ruler)), with: .color(Color(white: 0.95)))
                g += 4
            }
            // the clips: grey, and pink where they're in the chosen bars
            for (r, t) in info.tracks.enumerated() {
                let y = ruler + 3 + CGFloat(r) * (rowH + 1)
                for c in t.clips {
                    let rect = CGRect(x: x(c.start), y: y, width: max(1, x(c.end) - x(c.start) - 1), height: rowH)
                    ctx.fill(Path(rect), with: .color(Theme.clip))
                    let a = max(c.start, start), e = min(c.end, end)
                    if e > a {
                        ctx.fill(Path(CGRect(x: x(a), y: y, width: max(1, min(x(e), rect.maxX) - x(a)), height: rowH)),
                                 with: .color(Theme.pink.opacity(0.88)))
                    }
                    if rowH >= 13, rect.width > 34, !c.name.isEmpty {
                        let inside = c.start >= start && c.start < end
                        ctx.drawLayer { l in
                            l.clip(to: Path(rect.insetBy(dx: 3, dy: 0)))
                            l.draw(Text(c.name).font(Theme.font(9.5, .medium))
                                    .foregroundColor(inside ? .white : Color(white: 0.3)),
                                   at: CGPoint(x: rect.minX + 4, y: rect.midY), anchor: .leading)
                        }
                    }
                }
            }
        }
        .overlay(alignment: .topLeading) {
            // the chosen bars: the rest faded back, pink edges with handles
            GeometryReader { g in
                let s0 = x(start), s1 = x(end), h = g.size.height - ruler
                ZStack(alignment: .topLeading) {
                    Rectangle().fill(.white.opacity(0.55)).frame(width: max(0, s0), height: h)
                    Rectangle().fill(.white.opacity(0.55)).frame(width: max(0, w - s1), height: h).offset(x: s1)
                    Rectangle().fill(Theme.pinkWash).frame(width: max(0, s1 - s0), height: h).offset(x: s0)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 2, height: h).offset(x: s0)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 2, height: h).offset(x: s1 - 2)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 6, height: 22).offset(x: s0 - 2, y: h / 2 - 11)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 6, height: 22).offset(x: s1 - 4, y: h / 2 - 11)
                }
                .offset(y: ruler)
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
