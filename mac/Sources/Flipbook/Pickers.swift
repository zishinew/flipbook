import AppKit
import SwiftUI

/// tick the project's sounds (FL channels), grouped drums / melodies / loops / FX, each with a play
/// button to hear it on its own; with `window` (the scene's bars) the ones that don't play there are grey
struct ChannelPicker: View {
    @Environment(Studio.self) private var studio
    @Binding var selection: [Int]
    let channels: [ChannelInfo]
    var roles: [Role] = Role.allCases
    var window: (start: Double, bars: Double)? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            ForEach(roles, id: \.self) { role in
                let chs = channels.filter { $0.role == role.rawValue }
                if !chs.isEmpty {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 12) {
                            Text(role.title.uppercased()).font(Theme.font(10.5, .semibold)).tracking(0.8)
                                .foregroundStyle(Theme.muted)
                            Button("All") { selection = Array(Set(selection).union(chs.filter(\.available).map(\.index))) }
                                .buttonStyle(.quiet)
                            Button("None") { selection.removeAll { i in chs.contains { $0.index == i } } }
                                .buttonStyle(.quiet)
                        }
                        .padding(.leading, 6)
                        LazyVGrid(columns: [GridItem(.flexible(), spacing: 12, alignment: .leading),
                                            GridItem(.flexible(), spacing: 12, alignment: .leading)],
                                  alignment: .leading, spacing: 0) {
                            ForEach(chs) { ch in
                                SoundRow(ch: ch, on: Binding(get: { selection.contains(ch.index) }, set: { on in
                                    if on { selection.append(ch.index) } else { selection.removeAll { $0 == ch.index } }
                                }), here: window.map { ch.plays(from: $0.start, bars: $0.bars) } ?? true)
                            }
                        }
                    }
                }
            }
        }
        .task { await studio.loadSoundPreviews() }          // made in the background, so play is instant
    }
}

/// one sound: tick, name (grey when it doesn't play in the scene's bars), play button
struct SoundRow: View {
    @Environment(Studio.self) private var studio
    let ch: ChannelInfo
    @Binding var on: Bool
    var here = true
    @State private var hover = false

    var body: some View {
        let state = studio.previewState(ch.index)
        let nowhere = (ch.plays ?? []).isEmpty
        HStack(spacing: 6) {
            Toggle(isOn: $on) {
                Text(ch.name).font(Theme.font(13)).foregroundStyle(here && !nowhere ? Theme.ink : Theme.faint)
                    .lineLimit(1).truncationMode(.tail)
            }
            .toggleStyle(.square)
            .disabled(!ch.available)
            Spacer(minLength: 4)
            if !ch.available {
                Text("no audio").font(Theme.font(10)).foregroundStyle(Theme.faint)
            } else if nowhere {
                Text("not in the song").font(Theme.font(10)).foregroundStyle(Theme.faint)
            } else {
                if !here, let b = ch.firstBar, hover {
                    Text("bar \(Int(b) + 1)").font(Theme.font(10)).monospacedDigit().foregroundStyle(Theme.faint)
                        .transition(.opacity)
                }
                if state != .none {
                    Button { studio.previewSound(ch.index) } label: {
                        Group {
                            if state == .loading { ProgressView().controlSize(.mini).scaleEffect(0.7) }
                            else { Image(systemName: state == .playing ? "stop.fill" : "play.fill").contentTransition(.symbolEffect(.replace)) }
                        }
                        .font(.system(size: 9))
                        .frame(width: 20, height: 20)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(state == .playing ? Theme.pink : (hover ? Theme.ink : Color(white: 0.62)))
                    .help(state == .playing ? "Stop" : "Hear it on its own, from bar \(Int(ch.firstBar ?? 0) + 1)")
                }
            }
        }
        .padding(.leading, 6).padding(.trailing, 2)
        .frame(height: 26)
        .background(hover || state == .playing ? Theme.field : Color.clear)
        .animation(Motion.quick, value: state == .playing)
        .animation(Motion.quick, value: here)
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
    }
}

/// tick playlist tracks to show
struct TrackPicker: View {
    @Binding var selection: [Int]
    let info: ProjectInfo

    var body: some View {
        LazyVGrid(columns: [GridItem(.flexible(), spacing: 18, alignment: .leading),
                            GridItem(.flexible(), spacing: 18, alignment: .leading)],
                  alignment: .leading, spacing: 6) {
            ForEach(info.tracks) { t in
                Toggle(isOn: Binding(get: { selection.contains(t.index) }, set: { on in
                    if on { selection.append(t.index) } else { selection.removeAll { $0 == t.index } }
                })) {
                    HStack(spacing: 6) {
                        Text("\(t.index + 1)").font(Theme.font(11)).monospacedDigit().foregroundStyle(Theme.faint)
                            .frame(width: 16, alignment: .trailing)
                        Text(info.trackLabel(t)).font(Theme.font(13)).lineLimit(1)
                    }
                }
                .toggleStyle(.square)
                .help(info.trackLabel(t))
            }
        }
    }
}

/// The whole song as FL's playlist in miniature, with the scene's stretch of it marked: drag it
/// to move, drag its right edge to change the length.
struct SongMap: View {
    let info: ProjectInfo
    @Binding var start: Double
    @Binding var bars: Double
    var lit: Set<Int>
    var marker: Double? = nil

    @State private var mode: Mode?
    private enum Mode { case move(grab: Double, from: Double), resize }

    private let rowH: CGFloat = 5
    private let ruler: CGFloat = 16

    private var total: Double { max(ceil(info.song_bars), start + bars, 8) }

    var body: some View {
        GeometryReader { g in
            let w = g.size.width
            let x = { (b: Double) -> CGFloat in CGFloat(b / total) * w }
            Canvas { ctx, size in
                // ruler: FL bar numbers
                let every: Double = x(4) - x(0) > 26 ? 4 : (x(8) - x(0) > 26 ? 8 : 16)
                var b = 0.0
                while b < total {
                    ctx.fill(Path(CGRect(x: x(b), y: ruler - 5, width: 1, height: 5)), with: .color(Theme.faint))
                    ctx.draw(Text("\(Int(b) + 1)").font(Theme.font(9)).foregroundColor(Theme.muted),
                             at: CGPoint(x: x(b) + 2, y: 1), anchor: .topLeading)
                    b += every
                }
                // tracks
                for (r, t) in info.tracks.enumerated() {
                    let y = ruler + 3 + CGFloat(r) * (rowH + 1)
                    let on = lit.contains(t.index)
                    for c in t.clips {
                        let rect = CGRect(x: x(c.start), y: y, width: max(1, x(c.end) - x(c.start) - 1), height: rowH)
                        ctx.fill(Path(rect), with: .color(on ? Theme.pink.opacity(0.85) : Theme.clip))
                    }
                }
                if let m = marker {
                    var p = Path()
                    p.move(to: CGPoint(x: x(m) - 5, y: ruler - 1))
                    p.addLine(to: CGPoint(x: x(m) + 5, y: ruler - 1))
                    p.addLine(to: CGPoint(x: x(m), y: ruler + 6))
                    p.closeSubpath()
                    ctx.fill(p, with: .color(Theme.ink))
                }
            }
            .overlay(alignment: .topLeading) {
                // the scene's stretch, outside it faded back: views rather than drawing, so a jump
                // (typed bars, a sound ticked somewhere else in the song) slides there
                let s0 = x(start), s1 = x(start + bars), h = g.size.height - ruler
                ZStack(alignment: .topLeading) {
                    Rectangle().fill(.white.opacity(0.6)).frame(width: max(0, s0), height: h)
                    Rectangle().fill(.white.opacity(0.6)).frame(width: max(0, w - s1), height: h).offset(x: s1)
                    Rectangle().fill(Theme.pinkWash).frame(width: max(0, s1 - s0), height: h).offset(x: s0)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 2, height: h).offset(x: s0)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 2, height: h).offset(x: s1 - 2)
                    Rectangle().fill(Theme.pinkDeep).frame(width: 6, height: 18).offset(x: s1 - 4, y: h / 2 - 9)
                }
                .offset(y: ruler)
                .allowsHitTesting(false)
                .animation(mode == nil ? Motion.snappy : nil, value: start)
                .animation(mode == nil ? Motion.snappy : nil, value: bars)
            }
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).onChanged { v in
                let barAt = { (px: CGFloat) -> Double in Double(px / w) * total }
                if mode == nil {
                    let x0 = v.startLocation.x
                    if abs(x0 - x(start + bars)) < 9 {
                        mode = .resize
                    } else if x0 > x(start), x0 < x(start + bars) {
                        mode = .move(grab: barAt(x0) - start, from: start)
                    } else {
                        start = max(0, min(total - bars, floor(barAt(x0))))
                        mode = .move(grab: barAt(x0) - start, from: start)
                    }
                }
                switch mode {
                case .resize:
                    bars = max(1, min(total - start, (barAt(v.location.x) - start).rounded()))
                case .move(let grab, _):
                    start = max(0, min(ceil(info.song_bars) - bars, (barAt(v.location.x) - grab).rounded()))
                case nil: break
                }
            }.onEnded { _ in mode = nil })
            .onContinuousHover { phase in
                if case .active(let p) = phase, abs(p.x - x(start + bars)) < 9 { NSCursor.resizeLeftRight.set() }
                else if case .active = phase { NSCursor.openHand.set() } else { NSCursor.arrow.set() }
            }
        }
        .frame(height: ruler + 3 + CGFloat(info.tracks.count) * (rowH + 1) + 2)
    }
}
