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
    /// the kind of video (setting up a new project)
    @State private var kind = VideoType.normal(Template.saved?.str("type"))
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
            if changing {
                VStack(alignment: .leading, spacing: 10) {
                    Text("PART OF THE SONG").font(Theme.font(11, .semibold)).tracking(1.4).foregroundStyle(Theme.pink)
                    Text("Which part of the song?").font(Theme.font(30, .medium)).foregroundStyle(Theme.ink)
                    Text("The scenes come from these bars, so pick where everything plays: usually the drop. Drag the pink window or its edges, and play it to check. Your scenes and edits stay; they move to these bars.")
                        .font(Theme.font(14)).foregroundStyle(Theme.muted)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: 600, alignment: .leading)
                }
                .padding(.bottom, 28)
            } else {
                setup
            }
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

    /// a new project: the kind of video, then the part of the song
    private var setup: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("NEW PROJECT \u{00B7} \(name)").font(Theme.font(11, .semibold)).tracking(1.4)
                .foregroundStyle(Theme.pink).lineLimit(1).truncationMode(.middle)
            Text("What kind of video?").font(Theme.font(30, .medium)).foregroundStyle(Theme.ink)
                .padding(.top, 10)
            HStack(spacing: 10) {
                ForEach(VideoType.all, id: \.0) { k in
                    KindTile(name: k.1, help: VideoType.blurb(k.0), on: kind == k.0) { kind = k.0 }
                }
            }
            .frame(maxWidth: 760)
            .padding(.top, 18)
            Text("Which part of the song?").font(Theme.font(20, .medium)).foregroundStyle(Theme.ink)
                .padding(.top, 34)
            Text(VideoType.sectionHelp(kind) + " Drag the pink window or its edges, and play it to check.")
                .font(Theme.font(14)).foregroundStyle(Theme.muted)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: 600, alignment: .leading)
                .padding(.top, 8)
                .animation(nil, value: kind)
        }
        .padding(.bottom, 24)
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
            Button(changing ? "Use These Bars" : "Start") {
                player.stop()
                studio.chooseSection((Int(start), Int(end)), kind: changing ? nil : kind)
            }
            .buttonStyle(PinkButtonStyle())
            .keyboardShortcut(.defaultAction)
        }
        .padding(.top, 18)
        .overlay(alignment: .top) { Rectangle().fill(Theme.hair).frame(height: 1) }
    }

    private func play() { player.play(from: start * spb, to: end * spb) }
}

/// one kind of video to pick, setting up a project: its name and what it is, inked when it's the one
private struct KindTile: View {
    let name: String
    let help: String
    let on: Bool
    let pick: () -> Void
    @State private var hover = false

    var body: some View {
        Button(action: pick) {
            VStack(alignment: .leading, spacing: 5) {
                Text(name).font(Theme.font(15, .semibold))
                Text(help).font(Theme.font(12.5)).opacity(on ? 0.78 : 1)
                    .foregroundStyle(on ? Color.white : Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .foregroundStyle(on ? Color.white : Theme.ink)
            .frame(maxWidth: .infinity, minHeight: 84, alignment: .topLeading)
            .padding(.horizontal, 16).padding(.vertical, 14)
            .background(on ? Theme.ink : hover ? Theme.field.opacity(0.7) : Theme.field)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
        .animation(Motion.quick, value: on)
    }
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
    static func hash(_ a: Int, _ b: Int) -> Int {
        var h = UInt64(bitPattern: Int64(a &* 73_856_093 ^ b &* 19_349_663))
        h ^= h >> 13; h = h &* 0x5bd1e995; h ^= h >> 15
        return Int(h & 0x7fff_ffff)
    }

    /// what's drawn inside a clip: a pattern's notes, or an audio clip's waveform
    static func inside(_ c: ClipInfo, row: Int, in r: CGRect, barW: CGFloat) -> Path {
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
                    let marks = Self.inside(c, row: r, in: rect, barW: barW)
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

/// "Bar 105, beat 1": a moment in the song's bars, from 0
func barSpot(_ b: Double) -> String {
    let bar = floor(b + 1e-9)
    return "Bar \(Int(bar) + 1), beat \(String(format: "%g", ((b - bar) * 4 * 100).rounded() / 100 + 1))"
}

/// where the preview of `target` (a scene's id) is, in the song's bars: the clip's playhead, or the
/// still's moment (the middle, if it wasn't moved). from, to: the scene's bars
@MainActor func previewBar(_ target: String, from: Double, to: Double, beat: Double) -> Double? {
    let pp = PanePlayer.shared, stills = Stills.shared
    if pp.showing, pp.target == target { return from + pp.time / beat / 4 }
    guard stills.shown == target else { return nil }
    return stills.chosen[target].map { from + $0 / beat / 4 } ?? (from + to) / 2
}

/// the preview of `target` goes to just after `s` seconds into its scene, unless it's between s and e
/// already (no e: to the scene's end)
@MainActor func revealPreview(_ target: String, from s: Double, to e: Double?, settle: Double = 0.4) {
    let pp = PanePlayer.shared, stills = Stills.shared
    if pp.showing, pp.target == target {
        if pp.time < s || (e.map { pp.time >= $0 } ?? false) { pp.seek(min(s + settle, max(0, pp.duration - 0.05))) }
    } else if stills.shown == target {
        stills.scrub(target, to: s + settle)
    }
}

/// When an overlay is up, picked the way the song's section is: the scene's bars as a small FL
/// playlist (the tracks playing in them), the overlay's stretch in a pink window to drag about or by
/// its edges. Snaps to beats. Everything in the song's bars, from 0
struct TimeMap: View {
    let info: ProjectInfo?
    /// the scene's bars: [from, to)
    let from: Double
    let to: Double
    let start: Double
    let end: Double
    /// the preview's playhead, in the song's bars
    var playhead: Double?
    /// a new start and end, while it's dragged
    let change: (Double, Double) -> Void
    var settled: () -> Void = {}

    @State private var mode: Mode?
    private enum Mode { case move(grab: Double), left, right }

    private let ruler: CGFloat = 20
    private let step = 0.25

    /// the tracks with something playing in the scene (the 8 that play most), in the song's order
    private var rows: [(Int, TrackInfo)] {
        let on = (info?.tracks ?? []).enumerated().map { (i, t) in
            (i, t, t.clips.reduce(0.0) { $0 + max(0, min($1.end, to) - max($1.start, from)) })
        }.filter { $0.2 > 0 }
        let keep = Set(on.sorted { $0.2 > $1.2 }.prefix(8).map(\.0))
        return on.filter { keep.contains($0.0) }.map { ($0.0, $0.1) }
    }

    var body: some View {
        GeometryReader { g in
            map(width: max(10, g.size.width))
        }
        .frame(height: 86)
    }

    private func map(width w: CGFloat) -> some View {
        let span = max(step, to - from)
        let x = { (b: Double) -> CGFloat in CGFloat((b - from) / span) * w }
        let barAt = { (px: CGFloat) -> Double in from + Double(px / w) * span }
        let snap = { (b: Double) -> Double in (b / step).rounded() * step }
        let rows = rows
        return Canvas { ctx, size in
            ctx.clip(to: Path(CGRect(origin: .zero, size: size)))
            let barW = x(from + 1) - x(from)
            let bodyH = size.height - ruler - 3
            let n = CGFloat(max(1, rows.count))
            let rowH = max(2, min(12, floor(bodyH / n) - 1))
            ctx.fill(Path(CGRect(x: 0, y: ruler, width: size.width, height: size.height - ruler)), with: .color(Color(white: 0.985)))
            // the overlay's stretch, washed pink under the clips
            ctx.fill(Path(CGRect(x: x(start), y: ruler, width: x(end) - x(start), height: size.height - ruler)),
                     with: .color(Theme.pink.opacity(0.08)))
            // the ruler: the song's bar numbers, a tick on every beat when there's room
            let every: Double = barW > 26 ? 1 : barW * 2 > 26 ? 2 : barW * 4 > 26 ? 4 : 8
            var b = ceil(from)
            while b < to {
                ctx.fill(Path(CGRect(x: x(b), y: ruler - 6, width: 1, height: 6)), with: .color(Color(white: 0.8)))
                if (b - floor(from)).truncatingRemainder(dividingBy: every) == 0 {
                    ctx.draw(Text("\(Int(b) + 1)").font(Theme.font(10)).foregroundColor(Theme.faint),
                             at: CGPoint(x: x(b) + 3, y: 3), anchor: .topLeading)
                }
                if barW / 4 >= 5 {
                    for q in 1...3 {
                        let t = b + Double(q) / 4
                        if t < to { ctx.fill(Path(CGRect(x: x(t), y: ruler - 3, width: 1, height: 3)), with: .color(Color(white: 0.86))) }
                    }
                }
                ctx.fill(Path(CGRect(x: x(b), y: ruler + 1, width: 1, height: size.height - ruler)), with: .color(Color(white: 0.94)))
                b += 1
            }
            ctx.fill(Path(CGRect(x: 0, y: ruler, width: size.width, height: 1)), with: .color(Theme.hair))
            // the clips: grey with what's in them, pink while the overlay's up
            for (k, (r, t)) in rows.enumerated() {
                let y = ruler + 3 + CGFloat(k) * (rowH + 1)
                for c in t.clips where c.end > from && c.start < to {
                    let rect = CGRect(x: x(c.start) + 0.5, y: y, width: max(1, x(c.end) - x(c.start) - 1.5), height: rowH)
                    let shape = Path(roundedRect: rect, cornerRadius: min(2, rect.height / 4))
                    let marks = SectionMap.inside(c, row: r, in: rect, barW: barW)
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
            // the window: the rest faded back, pink edges with grips, how long it's up on the ruler
            GeometryReader { g in
                let s0 = x(start), s1 = x(end), h = g.size.height - ruler
                ZStack(alignment: .topLeading) {
                    Rectangle().fill(.white.opacity(0.55)).frame(width: max(0, s0), height: h).offset(y: ruler)
                    Rectangle().fill(.white.opacity(0.55)).frame(width: max(0, w - s1), height: h).offset(x: s1, y: ruler)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 2, height: h).offset(x: s0 - 1, y: ruler)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 2, height: h).offset(x: s1 - 1, y: ruler)
                    grip.offset(x: min(max(s0 - 4, 0), w - 8), y: ruler + h / 2 - 11)
                    grip.offset(x: min(max(s1 - 4, 0), w - 8), y: ruler + h / 2 - 11)
                    // on the ruler, under its numbers
                    Rectangle().fill(Theme.pinkDeep)
                        .frame(width: max(2, s1 - s0 + 1), height: 4)
                        .offset(x: s0 - 1, y: ruler - 4)
                }
                .animation(mode == nil ? Motion.snappy : nil, value: start)
                .animation(mode == nil ? Motion.snappy : nil, value: end)
            }
            .allowsHitTesting(false)
        }
        .overlay(alignment: .topLeading) {
            // the preview's playhead
            if let p = playhead, p >= from, p <= to {
                let px = x(p)
                ZStack(alignment: .topLeading) {
                    Path { q in
                        q.move(to: CGPoint(x: px - 4, y: ruler - 6))
                        q.addLine(to: CGPoint(x: px + 4, y: ruler - 6))
                        q.addLine(to: CGPoint(x: px, y: ruler))
                        q.closeSubpath()
                    }
                    .fill(Theme.ink)
                    Rectangle().fill(Theme.ink).frame(width: 1.5, height: 86 - ruler).offset(x: px - 0.75, y: ruler)
                }
                .allowsHitTesting(false)
            }
        }
        .contentShape(Rectangle())
        .gesture(DragGesture(minimumDistance: 0).onChanged { v in
            if mode == nil {
                let x0 = v.startLocation.x
                let dl = abs(x0 - x(start)), dr = abs(x0 - x(end))
                if dl < 7, dl <= dr, !(x0 > x(start) && dr < 7) {
                    mode = .left
                } else if dr < 7 {
                    mode = .right
                } else if x0 > x(start), x0 < x(end) {
                    mode = .move(grab: barAt(x0) - start)
                } else {                                    // somewhere else: it comes in there
                    let len = end - start
                    let s = max(from, min(to - len, floor(barAt(x0) / step) * step))
                    change(s, s + len)
                    mode = .move(grab: barAt(x0) - s)
                    return
                }
            }
            switch mode {
            case .left:
                change(max(from, min(end - step, snap(barAt(v.location.x)))), end)
            case .right:
                change(start, max(start + step, min(to, snap(barAt(v.location.x)))))
            case .move(let grab):
                let len = end - start
                let s = max(from, min(to - len, snap(barAt(v.location.x) - grab)))
                change(s, s + len)
            case nil: break
            }
        }.onEnded { _ in
            mode = nil
            settled()
        })
        .onContinuousHover { phase in
            if case .active(let p) = phase {
                if abs(p.x - x(start)) < 7 || abs(p.x - x(end)) < 7 { NSCursor.resizeLeftRight.set() }
                else if p.x > x(start), p.x < x(end) { NSCursor.openHand.set() }
                else { NSCursor.pointingHand.set() }
            } else {
                NSCursor.arrow.set()
            }
        }
    }

    private var grip: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 2).fill(Theme.pinkDeep)
            HStack(spacing: 2) {
                Rectangle().fill(.white.opacity(0.85)).frame(width: 1, height: 8)
                Rectangle().fill(.white.opacity(0.85)).frame(width: 1, height: 8)
            }
        }
        .frame(width: 8, height: 22)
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
