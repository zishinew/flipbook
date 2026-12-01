import AppKit
import SwiftUI

// The intro, laid out against the drop: the hook's voice, and the song before the first scene (the
// pre-drop) fading in under it until it lands full on the drop. The same timing as
// render.intro_layout and render.pre_drop_gain.

/// where everything sits, in seconds, with the drop at 0 (before it is negative)
struct IntroLayout {
    var voice: Double          // the voice line's length, with its effects
    var pre: Double            // how much of the song plays before the drop
    var gap: Double            // from the end of the voice to the drop
    var auto: Bool             // the gap follows the pre-drop (no drop_gap in the plan)

    init(_ s: Dict, voice: Double) {
        self.voice = voice
        pre = s.num("pre_roll") ?? 0.25
        auto = s["drop_gap"] == nil
        if let secs = s.num("intro_seconds"), secs > 0 {
            gap = max(0, secs - voice)
        } else if voice == 0 {
            gap = max(1.5, pre)
        } else if let g = s.num("drop_gap") {
            gap = max(0, g)
        } else {
            gap = max(0.19, pre - 0.15)
        }
    }

    var voiceStart: Double { -(voice + gap) }
    var songStart: Double { -pre }
    var length: Double { max(pre, voice + gap) }
}

/// the pre-drop's level at x (0 at its start, 1 on the drop)
func preDropGain(_ x: Double, curve: Double, from g0: Double) -> Double { g0 + (1 - g0) * pow(max(0, min(1, x)), curve) }

struct IntroTimeline: View {
    let d: Binding<Dict>
    let voiceSeconds: Double
    let envelope: [Double]?          // the voice's loudness, 100 a second
    let beat: Double                 // seconds
    var room: Double = .infinity     // how much song there is before the first scene

    private enum Grab { case start, curve, voice }
    @State private var grab: (what: Grab, pre: Double, gap: Double, db: Double?, curve: Double, left: Double)?
    @State private var hover: Grab?

    static let pad: CGFloat = 14, tail = 0.6

    var body: some View {
        GeometryReader { geo in
            Canvas { ctx, size in draw(&ctx, size) }
                .contentShape(Rectangle())
                .gesture(DragGesture(minimumDistance: 1)
                    .onChanged { changed($0, geo.size) }
                    .onEnded { _ in grab = nil })
                .onContinuousHover(coordinateSpace: .local) { phase in
                    if case .active(let p) = phase { hover = hit(p, geo.size) } else { hover = nil }
                }
        }
        .frame(height: 170)
    }

    private var s: Dict { d.wrappedValue }
    private var layout: IntroLayout { IntroLayout(s, voice: voiceSeconds) }
    private var curve: Double { s.num("pre_curve") ?? 1.6 }
    private var g0: Double { s.num("pre_db").map { pow(10, $0 / 20) } ?? 0 }

    // MARK: geometry (the axis holds still while you drag)

    private func left(_ l: IntroLayout) -> Double { grab?.left ?? -(l.length + 0.35) }
    private func x(_ t: Double, _ w: CGFloat, _ l: IntroLayout) -> CGFloat {
        let a = left(l), b = Self.tail
        return Self.pad + CGFloat((t - a) / (b - a)) * (w - 2 * Self.pad)
    }
    private func secondsPerPoint(_ w: CGFloat, _ l: IntroLayout) -> Double { (Self.tail - left(l)) / Double(w - 2 * Self.pad) }
    private func voiceLane(_ h: CGFloat) -> (mid: CGFloat, half: CGFloat) { (h * 0.24, h * 0.13) }
    private func songLane(_ h: CGFloat) -> (top: CGFloat, base: CGFloat) { (h * 0.44, h - 22) }
    private func y(gain g: Double, _ h: CGFloat) -> CGFloat {
        let l = songLane(h)
        return l.base - CGFloat(max(0, min(1, g))) * (l.base - l.top)
    }

    private func startPoint(_ s: CGSize, _ l: IntroLayout) -> CGPoint { CGPoint(x: x(l.songStart, s.width, l), y: y(gain: g0, s.height)) }
    private func curvePoint(_ s: CGSize, _ l: IntroLayout) -> CGPoint {
        CGPoint(x: x(l.songStart / 2, s.width, l), y: y(gain: preDropGain(0.5, curve: curve, from: g0), s.height))
    }

    private func hit(_ p: CGPoint, _ s: CGSize) -> Grab? {
        let l = layout
        if l.pre > 0 {
            if hypot(p.x - startPoint(s, l).x, p.y - startPoint(s, l).y) < 13 { return .start }
            if hypot(p.x - curvePoint(s, l).x, p.y - curvePoint(s, l).y) < 13 { return .curve }
        }
        let v = voiceLane(s.height)
        if l.voice > 0, abs(p.y - v.mid) < v.half + 8,
           p.x >= x(l.voiceStart, s.width, l) - 6, p.x <= x(l.voiceStart + l.voice, s.width, l) + 6 { return .voice }
        return nil
    }

    /// to the quarter beat, unless shift is down
    private func snap(_ t: Double) -> Double {
        if NSEvent.modifierFlags.contains(.shift) { return (t * 100).rounded() / 100 }
        let q = beat / 4
        return (t / q).rounded() * q
    }

    // MARK: dragging

    private func changed(_ v: DragGesture.Value, _ size: CGSize) {
        let l = layout
        if grab == nil {
            guard let g = hit(v.startLocation, size) else { return }
            grab = (g, l.pre, l.gap, s.num("pre_db"), curve, -(l.length + 0.35))
            if g == .start && l.auto { d.wrappedValue["drop_gap"] = .number(rounded(l.gap)) }   // the voice stays put
        }
        guard let g = grab else { return }
        let sp = secondsPerPoint(size.width, l)
        switch g.what {
        case .start:
            if abs(v.translation.width) > 3 {
                let pre = max(0, snap(g.pre - Double(v.translation.width) * sp))
                d.wrappedValue["pre_roll"] = .number(rounded(min(pre, 60)))
            }
            if abs(v.translation.height) > 6 {
                let lane = songLane(size.height)
                let gain = Double((lane.base - v.location.y) / (lane.base - lane.top))
                if gain < 0.04 {
                    d.wrappedValue.removeValue(forKey: "pre_db")
                } else {
                    d.wrappedValue["pre_db"] = .number((max(-48, min(0, 20 * log10(min(1, gain)))) * 2).rounded() / 2)
                }
            }
        case .curve:
            let lane = songLane(size.height)
            let gm = Double((lane.base - v.location.y) / (lane.base - lane.top))
            let rel = max(0.02, min(0.98, (gm - g0) / max(0.02, 1 - g0)))
            let c = max(0.25, min(4, log(rel) / log(0.5)))
            d.wrappedValue["pre_curve"] = .number((c * 20).rounded() / 20)
        case .voice:
            let gap = max(0, snap(g.gap - Double(v.translation.width) * sp))
            d.wrappedValue["drop_gap"] = .number(rounded(gap))
        }
    }

    private func rounded(_ t: Double) -> Double { (t * 1000).rounded() / 1000 }

    // MARK: drawing

    private func draw(_ ctx: inout GraphicsContext, _ size: CGSize) {
        let w = size.width, h = size.height, l = layout
        ctx.fill(Path(CGRect(origin: .zero, size: size)), with: .color(Theme.rail))

        // the beat grid, counted back from the drop; bars a little darker and labelled
        let bar = beat * 4
        var k = 1
        while -Double(k) * beat > left(l) - beat {
            let t = -Double(k) * beat
            let gx = x(t, w, l)
            if gx > Self.pad - 1 {
                let isBar = k % 4 == 0
                ctx.fill(Path(CGRect(x: gx, y: 0, width: 1, height: h)), with: .color(isBar ? Theme.clip : Theme.hair))
                if isBar {
                    let n = k / 4
                    ctx.draw(Text("\(n) bar\(n == 1 ? "" : "s")").font(Theme.font(10)).foregroundColor(Theme.faint),
                             at: CGPoint(x: gx + 4, y: h - 4), anchor: .bottomLeading)
                }
            }
            k += 1
            if k > 400 { break }
        }
        _ = bar

        // where the song begins: a pre-drop reaching past it is silent there
        if room.isFinite, -room > left(l) {
            let sx = x(-room, w, l)
            let lane0 = songLane(h)
            ctx.fill(Path(CGRect(x: Self.pad, y: lane0.top, width: max(0, sx - Self.pad), height: lane0.base - lane0.top)),
                     with: .color(Color.white.opacity(0.7)))
            ctx.fill(Path(CGRect(x: sx, y: lane0.top - 6, width: 1, height: lane0.base - lane0.top + 6)), with: .color(Theme.muted))
            ctx.draw(Text("song starts").font(Theme.font(10)).foregroundColor(Theme.muted),
                     at: CGPoint(x: sx + 4, y: lane0.top - 4), anchor: .bottomLeading)
        }

        // the scene after the drop
        let dx = x(0, w, l)
        let lane = songLane(h)
        ctx.fill(Path(CGRect(x: dx, y: lane.top, width: w - dx, height: lane.base - lane.top)), with: .color(Theme.pink.opacity(0.16)))
        ctx.draw(Text("first scene").font(Theme.font(10, .medium)).foregroundColor(Theme.pink),
                 at: CGPoint(x: dx + 6, y: lane.top + 4), anchor: .topLeading)

        // the voice
        let vl = voiceLane(h)
        if l.voice > 0 {
            let x0 = x(l.voiceStart, w, l), x1 = x(l.voiceStart + l.voice, w, l)
            var p = Path()
            if let env = envelope, env.count > 1 {
                let n = env.count
                p.move(to: CGPoint(x: x0, y: vl.mid))
                for i in 0..<n { p.addLine(to: CGPoint(x: x0 + (x1 - x0) * CGFloat(i) / CGFloat(n - 1), y: vl.mid - CGFloat(env[i]) * vl.half)) }
                for i in stride(from: n - 1, through: 0, by: -1) {
                    p.addLine(to: CGPoint(x: x0 + (x1 - x0) * CGFloat(i) / CGFloat(n - 1), y: vl.mid + CGFloat(env[i]) * vl.half))
                }
                p.closeSubpath()
            } else {
                p.addRect(CGRect(x: x0, y: vl.mid - vl.half * 0.6, width: x1 - x0, height: vl.half * 1.2))
            }
            ctx.fill(p, with: .color(Theme.ink.opacity(hover == .voice || grab?.what == .voice ? 0.55 : 0.35)))
            ctx.draw(Text("voice").font(Theme.font(10, .medium)).foregroundColor(Theme.muted),
                     at: CGPoint(x: x0, y: vl.mid - vl.half - 3), anchor: .bottomLeading)
        }

        // the pre-drop: its level from where the song comes in to the drop (ducked under the voice)
        if l.pre > 0 {
            let duck = s.num("pre_duck") ?? 0
            let steps = 160
            func gainAt(_ t: Double, ducked: Bool) -> Double {
                var g = preDropGain((t - l.songStart) / l.pre, curve: curve, from: g0)
                if ducked, duck > 0, let env = envelope, !env.isEmpty {
                    let vi = Int((t - l.voiceStart) * 100)
                    if vi >= 0 && vi < env.count { g *= pow(10, -duck * env[vi] / 20) }
                }
                return g
            }
            var area = Path(), line = Path(), plain = Path()
            area.move(to: CGPoint(x: x(l.songStart, w, l), y: lane.base))
            for i in 0...steps {
                let t = l.songStart + l.pre * Double(i) / Double(steps)
                let pt = CGPoint(x: x(t, w, l), y: y(gain: gainAt(t, ducked: true), h))
                area.addLine(to: pt)
                i == 0 ? line.move(to: pt) : line.addLine(to: pt)
                let pp = CGPoint(x: pt.x, y: y(gain: gainAt(t, ducked: false), h))
                i == 0 ? plain.move(to: pp) : plain.addLine(to: pp)
            }
            area.addLine(to: CGPoint(x: dx, y: lane.base))
            area.closeSubpath()
            ctx.fill(area, with: .color(Theme.pink.opacity(0.22)))
            if duck > 0 { ctx.stroke(plain, with: .color(Theme.pink.opacity(0.35)), lineWidth: 1) }
            ctx.stroke(line, with: .color(Theme.pink), lineWidth: 2)
        }
        ctx.fill(Path(CGRect(x: 0, y: lane.base, width: w, height: 1)), with: .color(Theme.clip))

        // the drop
        ctx.fill(Path(CGRect(x: dx - 1, y: 0, width: 2, height: h)), with: .color(Theme.pinkDeep))
        ctx.draw(Text("DROP").font(Theme.font(10, .semibold)).foregroundColor(Theme.pinkDeep),
                 at: CGPoint(x: dx + 5, y: 4), anchor: .topLeading)

        // handles
        if l.pre > 0 {
            for (g, p) in [(Grab.start, startPoint(size, l)), (Grab.curve, curvePoint(size, l))] {
                let on = hover == g || grab?.what == g
                let r: CGFloat = on ? 7.5 : 6
                let dot = Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r))
                if g == .start {
                    ctx.fill(dot, with: .color(on ? Theme.pinkDeep : Theme.pink))
                } else {
                    ctx.fill(dot, with: .color(.white))
                    ctx.stroke(dot, with: .color(on ? Theme.pinkDeep : Theme.pink), lineWidth: 2)
                }
            }
        }
    }
}

/// "Into the drop": the timeline, then each setting typed
struct DropSection: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>
    let info: ProjectInfo
    static let keys = ["pre_roll", "drop_gap", "pre_curve", "pre_db", "pre_duck"]

    var body: some View {
        let s = d.wrappedValue
        let beat = info.beatSeconds
        let vsec = studio.voiceShape?.seconds ?? 0
        let l = IntroLayout(s, voice: vsec)
        let firstBar = studio.scenes.first(where: { $0.d.flag("skip") != true })?.d.num("start_bar") ?? 0
        let room = firstBar * info.sec_per_bar               // song there is before the first scene
        EditorSection(title: "", trailing: AnyView(
            HStack(spacing: 14) {
                Button { studio.listenNow() } label: { Label("Listen", systemImage: "headphones") }
                    .buttonStyle(.text).font(Theme.font(12)).disabled(studio.busy)
                if s.keys.contains(where: { Self.keys.dropFirst().contains($0) }) {
                    Button("Reset") { for k in Self.keys.dropFirst() { d.wrappedValue.removeValue(forKey: k) } }
                        .buttonStyle(.quiet)
                }
            })) {
            VStack(alignment: .leading, spacing: 8) {
                IntroTimeline(d: d, voiceSeconds: vsec, envelope: studio.voiceShape?.env, beat: beat, room: room)
                    .frame(maxWidth: 720)
                    .help("Drag the song's start (left and right: when, up and down: how loud it starts), the hollow point (the fade's shape) or the voice. Shift for fine moves.")
                Text(summary(l))
                    .font(Theme.font(11)).foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Field(label: "Pre-drop", help: "How much of the song before the first scene plays, building into the drop.",
                  note: l.pre > room + 0.01 ? "The song only has \(beats(room, beat)) before the first scene; the rest is silence." : nil) {
                HStack(spacing: 10) {
                    NumberField(value: Binding(get: { (l.pre / beat * 4).rounded() / 4 }, set: { v in
                        if l.auto { d.wrappedValue["drop_gap"] = .number((l.gap * 1000).rounded() / 1000) }   // the voice stays put
                        d.wrappedValue["pre_roll"] = .number((v * beat * 1000).rounded() / 1000)
                    }), range: 0...64, step: 0.25, unit: "beats", width: 58)
                    Text(String(format: "%.2f s", l.pre)).font(Theme.font(12)).foregroundStyle(Theme.faint)
                }
            }
            Field(label: "Voice ends", help: l.auto ? "Before the drop. Automatic: just long enough for the song to come in under the end of the voice." : "Before the drop.") {
                HStack(spacing: 10) {
                    NumberField(value: Binding(get: { (l.gap / beat * 4).rounded() / 4 }, set: { v in
                        d.wrappedValue["drop_gap"] = .number((max(0, v) * beat * 1000).rounded() / 1000)
                    }), range: 0...32, step: 0.25, unit: "beats", width: 58)
                    if l.auto {
                        Text("auto").font(Theme.font(12)).foregroundStyle(Theme.faint)
                    } else {
                        Button("Automatic") { d.wrappedValue.removeValue(forKey: "drop_gap") }.buttonStyle(.text).font(Theme.font(12))
                    }
                }
            }
            Field(label: "Starts from") {
                ValueSlider(value: Binding(get: { s.num("pre_db") ?? -48 }, set: { v in
                    if v <= -47.9 { d.wrappedValue.removeValue(forKey: "pre_db") } else { d.wrappedValue["pre_db"] = .number((v * 2).rounded() / 2) }
                }), range: -48...0, step: 0.5, defaultValue: -48,
                format: { $0 <= -47.9 ? "silence" : String(format: "%.1f dB", $0) })
            }
            Field(label: "Fade shape", help: "Early: loud soon after it comes in. Late: stays low and swells into the drop.") {
                ValueSlider(value: Binding(get: { log(s.num("pre_curve") ?? 1.6) / log(4) }, set: { p in
                    let c = (pow(4, p) * 20).rounded() / 20
                    if abs(c - 1.6) < 0.001 { d.wrappedValue.removeValue(forKey: "pre_curve") } else { d.wrappedValue["pre_curve"] = .number(c) }
                }), range: -1...1, defaultValue: log(1.6) / log(4), format: { p in
                    let c = pow(4, p)
                    return c < 0.8 ? "early" : c <= 1.25 ? "even" : c < 2.2 ? "late" : "very late"
                })
            }
            Field(label: "Under the voice", help: "Dips the song while the voice speaks, so you can bring it up without burying the hook.") {
                ValueSlider(value: d.number("pre_duck", 0, dropDefault: true), range: 0...18, step: 0.5, defaultValue: 0, unit: "dB")
            }
        }
    }

    private func beats(_ sec: Double, _ beat: Double) -> String {
        let b = (sec / beat * 4).rounded() / 4
        return "\(String(format: "%g", b)) beat\(b == 1 ? "" : "s")"
    }

    private func summary(_ l: IntroLayout) -> String {
        let inVoice = l.songStart - l.voiceStart
        let where_: String
        if l.voice == 0 { where_ = "" }
        else if inVoice < -0.01 { where_ = String(format: ", %.1f s before the voice", -inVoice) }
        else if inVoice < l.voice { where_ = String(format: ", %.1f s into the voice", inVoice) }
        else { where_ = String(format: ", %.1f s after the voice", inVoice - l.voice) }
        return String(format: "The song comes in %.2f s before the drop", l.pre) + where_ + "."
    }
}
