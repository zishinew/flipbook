import AppKit
import SwiftUI

// The voice's graph EQ: seven bands on a frequency/gain plot, like FL's Parametric EQ 2. The curve
// drawn here is computed with the same filters the renderer uses (fltut/audio.py eq_band), so what
// you see is what plays.

/// one RBJ-cookbook biquad, the same coefficients as audio.py's _biquad
struct Biquad {
    var b0, b1, b2, a0, a1, a2: Double
    static let sr = 48000.0

    init(_ kind: String, _ f0: Double, q: Double = 0.7071, db: Double = 0) {
        let w0 = 2 * Double.pi * min(f0, Self.sr * 0.49) / Self.sr
        let c = cos(w0), sn = sin(w0), A = pow(10, db / 40)
        let al = sn / (2 * q)
        switch kind {
        case "lowshelf", "highshelf":
            let r = 2 * sqrt(A) * al, sg: Double = kind == "lowshelf" ? 1 : -1
            b0 = A * ((A + 1) - sg * (A - 1) * c + r)
            b1 = sg * 2 * A * ((A - 1) - sg * (A + 1) * c)
            b2 = A * ((A + 1) - sg * (A - 1) * c - r)
            a0 = (A + 1) + sg * (A - 1) * c + r
            a1 = -sg * 2 * ((A - 1) + sg * (A + 1) * c)
            a2 = (A + 1) + sg * (A - 1) * c - r
        case "lowpass":
            b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al
        case "highpass":
            b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al
        default:                                         // peak (bell)
            b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A
        }
    }

    func dB(_ f: Double) -> Double {
        let w = 2 * Double.pi * f / Self.sr
        let c1 = cos(w), s1 = sin(w), c2 = cos(2 * w), s2 = sin(2 * w)
        let nr = b0 + b1 * c1 + b2 * c2, ni = b1 * s1 + b2 * s2
        let dr = a0 + a1 * c1 + a2 * c2, di = a1 * s1 + a2 * s2
        return 10 * log10(max(1e-30, nr * nr + ni * ni) / max(1e-30, dr * dr + di * di))
    }
}

struct EQBand: Equatable {
    enum Kind: String, CaseIterable, Identifiable {
        case lowcut, lowshelf, bell, highshelf, highcut
        var id: String { rawValue }
        var label: String {
            switch self {
            case .lowcut: "Low cut"
            case .lowshelf: "Low shelf"
            case .bell: "Bell"
            case .highshelf: "High shelf"
            case .highcut: "High cut"
            }
        }
        var defaultQ: Double { self == .bell ? 1 : 0.7071 }
    }

    var kind: Kind
    var hz: Double
    var db: Double = 0
    var q: Double = 0.7071
    var on: Bool = true

    var isCut: Bool { kind == .lowcut || kind == .highcut }
    /// changes the sound (a cut that's on, or a shelf/bell with gain)
    var active: Bool { on && (isCut || db != 0) }
    var qRange: ClosedRange<Double> { isCut ? 0.3...8 : 0.1...18 }

    var filters: [Biquad] {
        guard on else { return [] }
        switch kind {
        case .lowcut, .highcut:
            let k = kind == .lowcut ? "highpass" : "lowpass"
            return [Biquad(k, hz, q: 0.5412), Biquad(k, hz, q: 1.3066 * q / 0.7071)]
        default:
            guard db != 0 else { return [] }
            return [Biquad(kind == .bell ? "peak" : kind.rawValue, hz, q: q, db: db)]
        }
    }

    func dB(at f: Double) -> Double { filters.reduce(0) { $0 + $1.dB(f) } }

    init(kind: Kind, hz: Double, db: Double = 0, q: Double? = nil, on: Bool = true) {
        self.kind = kind
        self.hz = hz
        self.db = db
        self.q = q ?? kind.defaultQ
        self.on = on
    }

    init?(_ o: Dict) {
        guard let k = Kind(rawValue: o.str("type") ?? "bell") else { return nil }
        self.init(kind: k, hz: o.num("hz") ?? 1000, db: o.num("db") ?? 0, q: o.num("q"), on: o.flag("on") ?? true)
    }

    var json: JSON {
        var o: Dict = ["type": .string(kind.rawValue), "hz": .number(hz.rounded()), "q": .number((q * 1000).rounded() / 1000)]
        if !isCut { o["db"] = .number((db * 10).rounded() / 10) }
        if !on { o["on"] = .bool(false) }
        return .object(o)
    }
}

enum VoiceEQ {
    static let defaults: [EQBand] = [
        EQBand(kind: .lowcut, hz: 40, on: false),
        EQBand(kind: .lowshelf, hz: 150),
        EQBand(kind: .bell, hz: 400),
        EQBand(kind: .bell, hz: 1000),
        EQBand(kind: .bell, hz: 2500),
        EQBand(kind: .highshelf, hz: 7000),
        EQBand(kind: .highcut, hz: 16000, on: false),
    ]
    /// the first version's flat keys, read once and replaced by voice_eq on the first edit
    static let oldKeys = ["voice_low_cut", "voice_high_cut", "voice_low_db", "voice_mid_db", "voice_mid_hz", "voice_high_db"]

    static func bands(_ d: Dict) -> [EQBand] {
        if let arr = d["voice_eq"]?.array {
            let bs = arr.compactMap { $0.object.flatMap(EQBand.init) }
            return bs + defaults.dropFirst(bs.count)
        }
        var b = defaults
        if let v = d.num("voice_low_cut"), v > 20 { b[0].hz = v; b[0].on = true }
        if let v = d.num("voice_high_cut"), v < 20000 { b[6].hz = v; b[6].on = true }
        if let v = d.num("voice_low_db") { b[1].db = v; b[1].hz = 180 }
        if let v = d.num("voice_mid_db") { b[3].db = v; b[3].hz = d.num("voice_mid_hz") ?? 1500 }
        if let v = d.num("voice_high_db") { b[5].db = v; b[5].hz = 7000 }
        return b
    }

    static func write(_ bands: [EQBand], into d: inout Dict) {
        for k in oldKeys { d.removeValue(forKey: k) }
        if bands == defaults { d.removeValue(forKey: "voice_eq") } else { d["voice_eq"] = .array(bands.map(\.json)) }
    }

    static func total(_ bands: [EQBand], _ f: Double) -> Double { bands.reduce(0) { $0 + $1.dB(at: f) } }

    static let presets: [(String, (inout [EQBand]) -> Void)] = [
        ("Phone", { b in b[0].hz = 400; b[0].on = true; b[3].hz = 1500; b[3].db = 5; b[6].hz = 3200; b[6].on = true }),
        ("Radio", { b in b[0].hz = 250; b[0].on = true; b[3].hz = 2000; b[3].db = 3; b[6].hz = 5000; b[6].on = true }),
        ("Bright", { b in b[0].hz = 100; b[0].on = true; b[5].db = 4 }),
        ("Warm", { b in b[1].hz = 180; b[1].db = 3; b[5].db = -3 }),
        ("Thin", { b in b[0].hz = 600; b[0].on = true; b[0].q = 1.4; b[4].hz = 3500; b[4].db = 3 }),
    ]
}

/// holds what the scroll-wheel monitor needs between renders
private final class EQScrollBox {
    var hover: CGPoint?
    var size: CGSize = .zero
    var monitor: Any?
    var handler: ((NSEvent) -> Bool)?
}

struct EQGraph: View {
    @Binding var bands: [EQBand]
    var spectrum: [Double]?
    @Binding var selected: Int?
    @State private var hovered: Int?
    @State private var drag: (i: Int, x: CGFloat, y: CGFloat)?
    @State private var lastClick: (i: Int, t: Date)?
    @State private var box = EQScrollBox()

    static let fLo = 20.0, fHi = 20000.0, range = 18.0, inset: CGFloat = 14

    var body: some View {
        GeometryReader { geo in
            Canvas { ctx, size in draw(&ctx, size) }
                .contentShape(Rectangle())
                .gesture(DragGesture(minimumDistance: 0)
                    .onChanged { dragChanged($0, geo.size) }
                    .onEnded { dragEnded($0) })
                .onContinuousHover(coordinateSpace: .local) { phase in
                    switch phase {
                    case .active(let p):
                        box.hover = p
                        let h = nearest(p, geo.size, within: 16)
                        if h != hovered { hovered = h }
                    case .ended:
                        box.hover = nil
                        hovered = nil
                    }
                }
                .contextMenu { menu }
                .onAppear { box.size = geo.size; install() }
                .onChange(of: geo.size) { _, s in box.size = s }
        }
        .frame(height: 250)
        .onDisappear {
            if let m = box.monitor { NSEvent.removeMonitor(m) }
            box.monitor = nil
        }
    }

    // MARK: geometry

    private func x(_ f: Double, _ w: CGFloat) -> CGFloat { w * CGFloat(log10(f / Self.fLo) / log10(Self.fHi / Self.fLo)) }
    private func freq(_ x: CGFloat, _ w: CGFloat) -> Double { Self.fLo * pow(Self.fHi / Self.fLo, Double(x / max(w, 1))) }
    private func y(_ db: Double, _ h: CGFloat) -> CGFloat { h / 2 - CGFloat(db / Self.range) * (h / 2 - Self.inset) }
    private func db(_ y: CGFloat, _ h: CGFloat) -> Double { Double((h / 2 - y) / (h / 2 - Self.inset)) * Self.range }

    private func node(_ i: Int, _ s: CGSize) -> CGPoint {
        let b = bands[i]
        let g = b.isCut ? (b.on ? b.dB(at: b.hz) : 0) : b.db
        return CGPoint(x: x(b.hz, s.width), y: y(min(Self.range, max(-Self.range, g)), s.height))
    }

    private func nearest(_ p: CGPoint, _ s: CGSize, within r: CGFloat) -> Int? {
        var best: (Int, CGFloat)?
        for i in bands.indices {
            let n = node(i, s)
            let d = hypot(n.x - p.x, n.y - p.y)
            if d <= r, d < (best?.1 ?? .infinity) { best = (i, d) }
        }
        return best?.0
    }

    /// to what a person would type: 87, 240, 1450, 12500
    static func snapHz(_ f: Double) -> Double {
        let s: Double = f < 100 ? 1 : f < 1000 ? 5 : f < 10000 ? 10 : 100
        return min(fHi, max(fLo, (f / s).rounded() * s))
    }

    // MARK: editing

    private func dragChanged(_ v: DragGesture.Value, _ s: CGSize) {
        if drag == nil {
            guard let i = nearest(v.startLocation, s, within: 16) else { selected = nil; return }
            let p = node(i, s)
            drag = (i, p.x, p.y)
            selected = i
        }
        guard let d = drag, abs(v.translation.width) + abs(v.translation.height) > 2 else { return }
        var b = bands[d.i]
        let shift = NSEvent.modifierFlags.contains(.shift) ? 0.2 : 1.0          // shift: fine moves
        b.hz = Self.snapHz(freq(min(s.width, max(0, d.x + v.translation.width * shift)), s.width))
        if b.isCut {
            b.on = true
        } else {
            let g = db(d.y + v.translation.height * shift, s.height)
            b.db = (min(Self.range, max(-Self.range, g)) * 10).rounded() / 10
        }
        bands[d.i] = b
    }

    private func dragEnded(_ v: DragGesture.Value) {
        defer { drag = nil }
        guard let d = drag, abs(v.translation.width) + abs(v.translation.height) <= 2 else { return }
        if let l = lastClick, l.i == d.i, Date().timeIntervalSince(l.t) < 0.35 {
            reset(d.i)
            lastClick = nil
        } else {
            lastClick = (d.i, Date())
        }
    }

    private func reset(_ i: Int) {
        bands[i] = i < VoiceEQ.defaults.count ? VoiceEQ.defaults[i] : EQBand(kind: .bell, hz: 1000)
    }

    private func setKind(_ i: Int, _ k: EQBand.Kind) {
        var b = bands[i]
        guard b.kind != k else { return }
        b.kind = k
        b.q = k.defaultQ
        b.on = true
        if b.isCut { b.db = 0 }
        bands[i] = b
    }

    /// scrolling over a point changes its width (Q), the way FL does it
    private func install() {
        let sel = $selected, all = $bands
        box.handler = { [weak box] e in
            guard let box, let p = box.hover else { return false }
            guard let i = nearest(p, box.size, within: 24) else { return false }
            let dy = e.hasPreciseScrollingDeltas ? Double(e.scrollingDeltaY) * 0.012 : Double(e.scrollingDeltaY) * 0.1
            guard dy != 0 else { return true }
            var band = all.wrappedValue[i]
            band.q = (min(band.qRange.upperBound, max(band.qRange.lowerBound, band.q * exp(dy))) * 100).rounded() / 100
            all.wrappedValue[i] = band
            sel.wrappedValue = i
            return true
        }
        guard box.monitor == nil else { return }
        box.monitor = NSEvent.addLocalMonitorForEvents(matching: .scrollWheel) { [weak box] e in
            (box?.handler?(e) ?? false) ? nil : e
        }
    }

    @ViewBuilder private var menu: some View {
        if let i = hovered ?? selected, i < bands.count {
            Text("Band \(i + 1)")
            ForEach(EQBand.Kind.allCases) { k in
                Button { setKind(i, k) } label: {
                    if bands[i].kind == k { Label(k.label, systemImage: "checkmark") } else { Text(k.label) }
                }
            }
            Divider()
            Button(bands[i].on ? "Turn off" : "Turn on") { bands[i].on.toggle() }
            Button("Reset band") { reset(i) }
        } else {
            Button("Flat") { bands = VoiceEQ.defaults }
        }
    }

    // MARK: drawing

    private func draw(_ ctx: inout GraphicsContext, _ s: CGSize) {
        let w = s.width, h = s.height
        ctx.fill(Path(CGRect(origin: .zero, size: s)), with: .color(Theme.rail))
        for f in [30.0, 50, 100, 200, 300, 500, 1000, 2000, 3000, 5000, 10000] {
            let gx = x(f, w)
            ctx.fill(Path(CGRect(x: gx, y: 0, width: 1, height: h)), with: .color(Theme.hair))
            if [50.0, 100, 200, 500, 1000, 2000, 5000, 10000].contains(f) {
                let t = f >= 1000 ? "\(Int(f / 1000))k" : "\(Int(f))"
                ctx.draw(Text(t).font(Theme.font(10)).foregroundColor(Theme.faint), at: CGPoint(x: gx + 4, y: h - 4), anchor: .bottomLeading)
            }
        }
        for g in [-12.0, -6, 6, 12] {
            ctx.fill(Path(CGRect(x: 0, y: y(g, h), width: w, height: 1)), with: .color(Theme.hair))
            ctx.draw(Text(g > 0 ? "+\(Int(g))" : "\(Int(g))").font(Theme.font(10)).foregroundColor(Theme.faint),
                     at: CGPoint(x: 5, y: y(g, h) - 2), anchor: .bottomLeading)
        }
        ctx.fill(Path(CGRect(x: 0, y: y(0, h), width: w, height: 1)), with: .color(Theme.clip))

        // the voice's spectrum, as it comes out of the EQ
        if let sp = spectrum, sp.count > 1 {
            var p = Path()
            p.move(to: CGPoint(x: 0, y: h))
            for (k, v) in sp.enumerated() {
                let f = Self.fLo * pow(Self.fHi / Self.fLo, Double(k) / Double(sp.count - 1))
                let lv = v + VoiceEQ.total(bands, f)
                let sy = h - CGFloat(max(0, min(1, (lv + 72) / 90))) * h * 0.96      // room for +18 dB of boost
                p.addLine(to: CGPoint(x: x(f, w), y: sy))
            }
            p.addLine(to: CGPoint(x: w, y: h))
            p.closeSubpath()
            ctx.fill(p, with: .color(Theme.pink.opacity(0.10)))
        }

        let steps = max(120, Int(w / 2))
        func curve(_ g: (Double) -> Double) -> Path {
            var p = Path()
            for k in 0...steps {
                let f = Self.fLo * pow(Self.fHi / Self.fLo, Double(k) / Double(steps))
                let pt = CGPoint(x: x(f, w), y: y(min(Self.range + 3, max(-Self.range - 3, g(f))), h))
                k == 0 ? p.move(to: pt) : p.addLine(to: pt)
            }
            return p
        }
        // the selected band on its own, shaded from the 0 dB line
        if let i = selected, i < bands.count, bands[i].active {
            var p = curve { bands[i].dB(at: $0) }
            p.addLine(to: CGPoint(x: w, y: y(0, h)))
            p.addLine(to: CGPoint(x: 0, y: y(0, h)))
            p.closeSubpath()
            ctx.fill(p, with: .color(Theme.pink.opacity(0.16)))
        }
        ctx.stroke(curve { VoiceEQ.total(bands, $0) }, with: .color(Theme.pink), lineWidth: 2)

        for i in bands.indices {
            let p = node(i, s)
            let sel = i == selected
            let r: CGFloat = sel ? 9.5 : (i == hovered ? 9 : 8)
            let dot = Path(ellipseIn: CGRect(x: p.x - r, y: p.y - r, width: 2 * r, height: 2 * r))
            let filled = bands[i].active || sel
            if filled {
                ctx.fill(dot, with: .color(sel ? Theme.pinkDeep : Theme.pink))
            } else {
                ctx.fill(dot, with: .color(.white))
                ctx.stroke(dot, with: .color(Theme.pink), lineWidth: 1.5)
            }
            ctx.draw(Text("\(i + 1)").font(Theme.font(10, .semibold)).foregroundColor(filled ? .white : Theme.pink), at: p)
        }
    }
}

/// the selected band's numbers, typed
struct EQBandRow: View {
    @Binding var band: EQBand
    let index: Int
    let reset: () -> Void

    var body: some View {
        HStack(spacing: 14) {
            Text("Band \(index + 1)").font(Theme.font(13, .semibold)).foregroundStyle(Theme.pink)
            FlatPicker(selection: Binding(get: { band.kind }, set: { k in
                guard k != band.kind else { return }
                band.kind = k
                band.q = k.defaultQ
                band.on = true
                if band.isCut { band.db = 0 }
            }), options: EQBand.Kind.allCases.map { ($0, $0.label) })
            num("Freq", Binding(get: { band.hz }, set: { band.hz = min(20000, max(20, $0.rounded())) }), "Hz", 0, 64)
            if !band.isCut {
                num("Gain", Binding(get: { band.db }, set: { band.db = (min(18, max(-18, $0)) * 10).rounded() / 10 }), "dB", 1, 48)
            }
            num(band.isCut ? "Res" : "Q", Binding(get: { band.q }, set: { band.q = min(band.qRange.upperBound, max(band.qRange.lowerBound, $0)) }), "", 2, 48)
            Toggle("On", isOn: $band.on).toggleStyle(.square).font(Theme.font(13))
            Button("Reset", action: reset).buttonStyle(.text).font(Theme.font(12))
        }
    }

    private func num(_ label: String, _ v: Binding<Double>, _ unit: String, _ digits: Int, _ width: CGFloat) -> some View {
        HStack(spacing: 5) {
            Text(label).font(Theme.font(12)).foregroundStyle(Theme.muted)
            TextField("", value: v, format: .number.precision(.fractionLength(0...digits)))
                .textFieldStyle(.box).multilineTextAlignment(.trailing)
                .font(Theme.font(13, .medium)).monospacedDigit()
                .frame(width: width)
            if !unit.isEmpty { Text(unit).font(Theme.font(12)).foregroundStyle(Theme.muted) }
        }
    }
}

struct VoiceEQSection: View {
    @Environment(Studio.self) private var studio
    let d: Binding<Dict>
    @State private var selected: Int?

    var body: some View {
        let s = d.wrappedValue
        let bands = Binding<[EQBand]>(get: { VoiceEQ.bands(d.wrappedValue) }, set: { b in
            var x = d.wrappedValue
            VoiceEQ.write(b, into: &x)
            d.wrappedValue = x
        })
        let flat = bands.wrappedValue == VoiceEQ.defaults
        EditorSection(title: "EQ", trailing: AnyView(
            HStack(spacing: 14) {
                Menu("Presets") {
                    ForEach(VoiceEQ.presets, id: \.0) { p in
                        Button(p.0) {
                            var b = VoiceEQ.defaults
                            p.1(&b)
                            bands.wrappedValue = b
                        }
                    }
                }
                .menuStyle(.borderlessButton).fixedSize().font(Theme.font(12))
                if !flat { Button("Flat") { bands.wrappedValue = VoiceEQ.defaults; selected = nil }.buttonStyle(.quiet) }
            })) {
            VStack(alignment: .leading, spacing: 12) {
                EQGraph(bands: bands, spectrum: studio.voiceShape?.db, selected: $selected)
                    .frame(maxWidth: 720)
                    .help("Drag a point to move it (shift for fine). Scroll on it to change its width. Right-click it for its shape. Double-click resets it. The shading is the voice going out.")
                if let i = selected, i < bands.wrappedValue.count {
                    EQBandRow(band: Binding(get: { bands.wrappedValue[i] }, set: { bands.wrappedValue[i] = $0 }), index: i) {
                        bands.wrappedValue[i] = i < VoiceEQ.defaults.count ? VoiceEQ.defaults[i] : EQBand(kind: .bell, hz: 1000)
                    }
                }
            }
        }
    }
}
