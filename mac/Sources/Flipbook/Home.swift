import AppKit
import QuartzCore
import AVFoundation
import SwiftUI

/// whether the app has just started (the home screen plays its entrance once)
enum Launch {
    static var fresh = true
}

// MARK: the mark

/// Flipbook's mark: a pink page with a sound wave on it. Riffled, it's a little flipbook under a
/// thumb: the pages let go fast, several in the air at once, each bending as it lifts off the
/// binding; then they slow down, and the last one goes over onto the logo, which stays.
struct FlipbookMark: View {
    var size: CGFloat = 28
    /// turning this on flips through the pages once (a riffle always finishes, on the logo)
    var riffling = false
    /// flip through again and again, with a rest on the logo in between (while something loads)
    var looping = false
    var speed: Double = 1

    @State private var started: Date?
    @State private var run = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        Group {
            if let started {
                TimelineView(.animation) { tl in
                    RiffleFrame(size: size, t: tl.date.timeIntervalSince(started) * speed)
                }
            } else {
                MarkPage(size: size)
            }
        }
        .frame(width: size, height: size)
        .onAppear { if riffling || looping { start() } }
        .onChange(of: riffling) { _, on in if on { start() } }
        .task(id: run) {
            guard run > 0 else { return }
            try? await Task.sleep(for: .seconds(Riffle.total / speed))
            guard !Task.isCancelled else { return }
            started = nil
            guard looping else { return }
            try? await Task.sleep(for: .seconds(1.2))
            guard !Task.isCancelled else { return }
            start()
        }
    }

    private func start() {
        guard started == nil, !reduceMotion else { return }
        started = Date()
        run += 1
    }
}

/// the riffle's timing, in seconds
private enum Riffle {
    /// pages that flip, above the logo at the bottom
    static let pages = 12
    /// each page is three strips hinged together, so it can bend
    static let strips = 3
    /// when page j lets go: quick together at first, further apart towards the end
    static func start(_ j: Int) -> Double { 0.6 * pow(Double(j) / Double(pages - 1), 1.7) }
    /// how long page j takes to go over: the last ones are lazier
    static func duration(_ j: Int) -> Double { 0.16 + 0.27 * pow(Double(j) / Double(pages - 1), 2) }
    static let end = start(pages - 1) + duration(pages - 1)
    /// the little thump once the last page is down
    static let total = end + 0.42

    static func progress(_ j: Int, at t: Double) -> Double { min(1, max(0, (t - start(j)) / duration(j))) }
}

private func smoothstep(_ x: Double) -> Double {
    let c = min(1, max(0, x))
    return c * c * (3 - 2 * c)
}

/// the stack at time t into a riffle
private struct RiffleFrame: View {
    let size: CGFloat
    let t: Double

    var body: some View {
        let prog = (0..<Riffle.pages).map { Riffle.progress($0, at: t) }
        // the page lying flat under everything that's in the air (the logo, once they've all gone)
        let under = prog.firstIndex(of: 0)
        let above = (under ?? Riffle.pages) - 1
        let cast = above >= 0 ? 0.55 * sin(.pi * prog[above]) : 0
        let press = smoothstep(t / 0.12) * (1 - smoothstep((t - Riffle.end + 0.3) / 0.3))
        let after = t - Riffle.end
        let thump = after > 0 ? 0.055 * exp(-7 * after) * sin(18 * after) : 0

        ZStack(alignment: .topLeading) {
            MarkPage(page: under ?? 0, size: size)
                .overlay(
                    LinearGradient(stops: [.init(color: .black.opacity(0.42), location: 0),
                                           .init(color: .black.opacity(0.14), location: 0.55),
                                           .init(color: .clear, location: 1)],
                                   startPoint: .leading, endPoint: .trailing)
                        .opacity(cast)
                )
            // the ones in the air, the top page drawn last
            ForEach((0..<Riffle.pages).reversed().filter { prog[$0] > 0 && prog[$0] < 1 }, id: \.self) { j in
                FlyingPage(page: j, p: prog[j], size: size)
            }
        }
        .frame(width: size, height: size)
        .scaleEffect(1 + 0.025 * press - thump)
        .rotationEffect(.degrees(-2 * press))
    }
}

/// one page going over: the binding side swings round (slow off the stack, fast through the
/// middle) while the rest of the page lags behind and catches up
private struct FlyingPage: View {
    let page: Int
    let p: Double
    let size: CGFloat

    var body: some View {
        let e = p < 0.5 ? 4 * p * p * p : 1 - pow(-2 * p + 2, 3) / 2
        let lift = -118 * e
        let bend = 21 * sin(.pi * p) * (1 - 0.35 * p)
        let angles = [lift, bend * 0.7, bend]
        ZStack(alignment: .topLeading) {
            ForEach(0..<Riffle.strips, id: \.self) { k in
                let turned = angles[0...k].reduce(0, +)
                let s = sin(min(90, abs(turned)) * .pi / 180)
                MarkPage(page: page, size: size)
                    .overlay(Color.black.opacity(0.32 * s * s))
                    .clipShape(Strip(k: k))
                    .projectionEffect(ProjectionTransform(Self.transform(strip: k, angles: angles, size: size)))
                    .opacity(abs(turned) < 90 ? 1 : 0)
            }
        }
        .opacity(1 - smoothstep((-lift - 72) / 40))
    }

    /// strip k turned about its own hinge, then carried round by the strips before it, in perspective
    static func transform(strip k: Int, angles: [Double], size: CGFloat) -> CATransform3D {
        let w = size / CGFloat(Riffle.strips)
        var m = CATransform3DIdentity
        for i in stride(from: k, through: 0, by: -1) {
            let x = CGFloat(i) * w
            let hinge = CATransform3DConcat(
                CATransform3DConcat(CATransform3DMakeTranslation(-x, 0, 0),
                                    CATransform3DMakeRotation(CGFloat(angles[i] * .pi / 180), 0, 1, 0)),
                CATransform3DMakeTranslation(x, 0, 0))
            m = CATransform3DConcat(m, hinge)
        }
        var eye = CATransform3DIdentity
        eye.m34 = -1 / (size * 3.2)
        let c = size / 2
        let view = CATransform3DConcat(CATransform3DConcat(CATransform3DMakeTranslation(-c, -c, 0), eye),
                                       CATransform3DMakeTranslation(c, c, 0))
        return CATransform3DConcat(m, view)
    }
}

/// one of a page's strips (a hair wider than its share, so no seam shows between them)
private struct Strip: Shape {
    let k: Int
    func path(in r: CGRect) -> Path {
        let w = r.width / CGFloat(Riffle.strips)
        let extra: CGFloat = k < Riffle.strips - 1 ? 0.6 : 0
        return Path(CGRect(x: r.minX + CGFloat(k) * w, y: r.minY, width: w + extra, height: r.height))
    }
}

/// one page of the mark: pink, with a sound wave and its mirror image in white (a waveform).
/// Page 0 is the logo; through the riffle the wave travels one whole cycle, its swing dipping and
/// coming back, so the riffle ends on the logo again.
struct MarkPage: View {
    var page = 0
    let size: CGFloat

    var body: some View {
        let u = Double(page) / Double(Riffle.pages)
        ZStack {
            Rectangle().fill(Theme.pink)
            MirrorWave(phase: -u * 2 * .pi, amp: 1 - 0.34 * sin(.pi * u))
                .stroke(Color.white, style: StrokeStyle(lineWidth: max(1.3, size * 0.062), lineCap: .round, lineJoin: .round))
        }
        .frame(width: size, height: size)
    }
}

/// the drawing in the mark: two waves, one the mirror of the other, meeting at both ends
/// (the same curve make_mac_app.sh draws for the app icon)
struct MirrorWave: Shape {
    var phase: Double = 0
    var amp: Double = 1

    func path(in r: CGRect) -> Path {
        var p = Path()
        for sign in [1.0, -1.0] {
            for i in 0...64 {
                let u = Double(i) / 64
                let y = 0.5 + sign * 0.19 * amp * pow(sin(.pi * u), 1.1) * sin(3 * .pi * u + phase)
                let pt = CGPoint(x: r.minX + r.width * (0.22 + 0.56 * u), y: r.minY + r.height * y)
                if i == 0 { p.move(to: pt) } else { p.addLine(to: pt) }
            }
        }
        return p
    }
}

/// the mark and the word
struct Wordmark: View {
    var size: CGFloat = 44
    var riffling = false
    /// letters rise in one after another (the entrance)
    var lettersIn = true

    var body: some View {
        HStack(alignment: .center, spacing: size * 0.3) {
            FlipbookMark(size: size * 1.04, riffling: riffling)
            HStack(spacing: 0) {
                ForEach(Array("flipbook".enumerated()), id: \.offset) { i, c in
                    Text(String(c))
                        .font(Theme.font(size, .semibold)).tracking(-size * 0.025)
                        .foregroundStyle(Theme.ink)
                        .opacity(lettersIn ? 1 : 0)
                        .offset(y: lettersIn ? 0 : size * 0.35)
                        .animation(.spring(response: 0.5, dampingFraction: 0.8).delay(0.12 + Double(i) * 0.035), value: lettersIn)
                }
            }
            .offset(y: -size * 0.04)
        }
        .fixedSize()
    }
}

// MARK: home

/// The first thing you see: your projects, newest first, as the videos they make; a new one from an FL
/// project; open, search, drop. On launch the mark riffles in the middle, then settles in the corner.
struct Home: View {
    @Environment(Studio.self) private var studio
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let ns: Namespace.ID
    var dropping = false

    private var recents: Recents { Recents.shared }
    @State private var splash = Launch.fresh
    @State private var lettersIn = !Launch.fresh
    @State private var appeared = false
    @State private var search = ""
    @AppStorage("homeSort") private var sort = "recent"
    @State private var focusedID: String?
    @State private var columns = 4
    @State private var logoHover = false
    @FocusState private var searchFocused: Bool
    @FocusState private var gridFocused: Bool

    static let tileMin: CGFloat = 158
    static let gutter: CGFloat = 26

    var body: some View {
        ZStack(alignment: .topLeading) {
            HStack(spacing: 0) {
                rail
                Rectangle().fill(Theme.hair).frame(width: 1)
                main
            }
            .opacity(splash ? 0 : 1)
            logo
        }
        .background(Color.white)
        .overlay {
            if splash { Color.clear.contentShape(Rectangle()).onTapGesture { settle(skip: true) } }
        }
        .ignoresSafeArea(.container, edges: .top)
        .task { await entrance() }
    }

    // MARK: the entrance

    private func entrance() async {
        guard splash else {
            try? await Task.sleep(for: .milliseconds(30))
            withAnimation(.easeOut(duration: 0.3)) { appeared = true }
            gridFocused = true
            offerGuide()
            return
        }
        Launch.fresh = false
        if reduceMotion {
            splash = false
            lettersIn = true
            appeared = true
            offerGuide()
            return
        }
        try? await Task.sleep(for: .milliseconds(60))
        lettersIn = true
        try? await Task.sleep(for: .milliseconds(1250))
        settle(skip: false)
    }

    private func settle(skip: Bool) {
        guard splash else { return }
        lettersIn = true
        withAnimation(.spring(response: skip ? 0.4 : 0.62, dampingFraction: 0.86)) { splash = false }
        Task {
            try? await Task.sleep(for: .milliseconds(skip ? 60 : 200))
            withAnimation(.easeOut(duration: 0.3)) { appeared = true }
            gridFocused = true
            offerGuide()
        }
    }

    /// the very first time: the guide to FL Studio and Flipbook, once home has come in
    private func offerGuide() {
        Task {
            try? await Task.sleep(for: .milliseconds(450))
            if studio.opening == nil, !studio.hasPlan { GuideModel.shared.offerGuide() }
        }
    }

    /// one logo: big in the middle while the app starts, then at the top of the rail
    private var logo: some View {
        GeometryReader { g in
            Wordmark(size: 44, riffling: splash || logoHover, lettersIn: lettersIn)
                .scaleEffect(splash ? 1 : 0.43, anchor: .topLeading)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: splash ? .center : .topLeading)
                .padding(.leading, splash ? 0 : 24)
                .padding(.top, splash ? 0 : Chrome.barHeight + 20)
                .offset(y: splash ? -12 : 0)
                .frame(width: g.size.width, height: g.size.height, alignment: .topLeading)
        }
        .allowsHitTesting(false)
    }

    // MARK: the rail

    private var rail: some View {
        VStack(alignment: .leading, spacing: 0) {
            Color.clear.frame(height: Chrome.barHeight + 20 + 22)
                .overlay { WindowDragArea() }
                .onHover { h in logoHover = h }
                .padding(.bottom, 30)
            VStack(alignment: .leading, spacing: 8) {
                Button { newFromProjectPanel(studio) } label: {
                    RailLabel(icon: "plus", title: "New project", key: "⌘N")
                }
                .buttonStyle(RailButtonStyle(pink: true))
                .help("Start a video from an FL Studio project: Flipbook plans the scenes for you")
                Button { openPlanPanel(studio) } label: {
                    RailLabel(icon: "folder", title: "Open…", key: "⌘O")
                }
                .buttonStyle(RailButtonStyle())
                .help("Open a saved plan (.json), or an FL project to start a new one")
            }
            .padding(.horizontal, 16)
            .opacity(appeared ? 1 : 0).offset(y: appeared ? 0 : 8)
            .animation(.spring(response: 0.5, dampingFraction: 0.86).delay(0.02), value: appeared)
            Spacer(minLength: 20)
            VStack(alignment: .leading, spacing: 6) {
                Text("Drop an FL project or a plan anywhere in the window.")
                    .font(Theme.font(11)).foregroundStyle(Theme.faint)
                    .fixedSize(horizontal: false, vertical: true)
                Text(version).font(Theme.font(10.5, .medium)).foregroundStyle(Theme.faint.opacity(0.8))
            }
            .padding(.horizontal, 24).padding(.bottom, 20)
            .opacity(appeared ? 1 : 0)
            .animation(.easeOut(duration: 0.4).delay(0.2), value: appeared)
        }
        .frame(width: 236)
        .background(Theme.rail)
    }

    private var version: String {
        let v = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "dev"
        return "Flipbook \(v)"
    }

    // MARK: the projects

    private var shown: [Recents.Entry] {
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        var e = recents.entries
        if !q.isEmpty {
            e = e.filter { x in
                [x.name, x.hook ?? "", x.project.map { ($0 as NSString).lastPathComponent } ?? ""]
                    .contains { $0.lowercased().contains(q) }
            }
        }
        if sort == "name" { e.sort { $0.name.localizedStandardCompare($1.name) == .orderedAscending } }
        return e
    }

    private var main: some View {
        VStack(alignment: .leading, spacing: 0) {
            WindowDragArea().frame(height: Chrome.barHeight)
            header
                .padding(.horizontal, 40).padding(.top, 14).padding(.bottom, 22)
                .opacity(appeared ? 1 : 0).offset(y: appeared ? 0 : 8)
                .animation(.spring(response: 0.5, dampingFraction: 0.86), value: appeared)
            GeometryReader { g in
                ScrollViewReader { proxy in
                    ScrollView {
                        grid
                            .padding(.horizontal, 40).padding(.bottom, 48).padding(.top, 4)
                    }
                    .scrollIndicators(.automatic)
                    .onChange(of: focusedID) { _, id in
                        if let id { withAnimation(Motion.snappy) { proxy.scrollTo(id) } }
                    }
                }
                .onAppear { columns = Self.columns(for: g.size.width) }
                .onChange(of: g.size.width) { _, w in columns = Self.columns(for: w) }
            }
        }
        .background(Color.white)
        .focusable()
        .focused($gridFocused)
        .focusEffectDisabled()
        .onMoveCommand(perform: move)
        .onKeyPress(.return) { openFocused(); return .handled }
        .onDeleteCommand { if let id = focusedID, id != "new" { withAnimation(Motion.snappy) { recents.remove(id) } } }
        .onExitCommand { if !search.isEmpty { search = "" } else { focusedID = nil } }
        .background {
            Button("") { searchFocused = true }.keyboardShortcut("f").opacity(0).allowsHitTesting(false)
        }
    }

    private static func columns(for width: CGFloat) -> Int {
        max(1, Int((width - 80 + gutter) / (tileMin + gutter)))
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 12) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(recents.entries.isEmpty ? "Make your first video" : "Recent projects")
                    .font(Theme.font(24, .semibold)).foregroundStyle(Theme.ink)
                if !recents.entries.isEmpty {
                    Text(search.isEmpty ? "\(recents.entries.count)" : "\(shown.count) of \(recents.entries.count)")
                        .font(Theme.font(13, .medium)).monospacedDigit().foregroundStyle(Theme.faint)
                        .contentTransition(.numericText(value: Double(shown.count)))
                        .animation(Motion.quick, value: shown.count)
                }
            }
            Spacer(minLength: 20)
            if recents.entries.count > 1 {
                HStack(spacing: 7) {
                    Image(systemName: "magnifyingglass").font(.system(size: 11, weight: .medium)).foregroundStyle(Theme.faint)
                    TextField("Search", text: $search)
                        .textFieldStyle(.plain).font(Theme.font(12.5))
                        .focused($searchFocused)
                        .onSubmit { if let first = shown.first { open(first) } }
                    if !search.isEmpty {
                        Button { search = "" } label: { Image(systemName: "xmark.circle.fill").font(.system(size: 11)) }
                            .buttonStyle(.plain).foregroundStyle(Theme.faint).transition(.opacity)
                    }
                }
                .padding(.horizontal, 9).frame(width: 210, height: 28)
                .background(Theme.field)
                .overlay(alignment: .bottom) {
                    Rectangle().fill(Theme.pink).frame(height: 1.5)
                        .scaleEffect(x: searchFocused ? 1 : 0).opacity(searchFocused ? 1 : 0)
                }
                .animation(Motion.snappy, value: searchFocused)
                .animation(Motion.quick, value: search.isEmpty)
                .help("Find a project by its name, its hook or its FL project (⌘F)")
                Segments(selection: $sort, options: [("recent", "Recent"), ("name", "Name")])
                    .help("Newest first, or by name")
            }
        }
    }

    @ViewBuilder private var grid: some View {
        let items = shown
        if recents.entries.isEmpty {
            HStack(alignment: .top, spacing: 40) {
                NewProjectTile(dropping: dropping, focused: focusedID == "new") { newFromProjectPanel(studio) }
                    .frame(width: 196)
                    .id("new")
                    .modifier(Arrive(on: appeared, index: 0, still: reduceMotion))
                FirstTime()
                    .modifier(Arrive(on: appeared, index: 2, still: reduceMotion))
            }
        } else {
            VStack(alignment: .leading, spacing: 18) {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: Self.tileMin, maximum: 200), spacing: Self.gutter, alignment: .top)],
                          alignment: .leading, spacing: 34) {
                    if search.isEmpty {
                        NewProjectTile(dropping: dropping, focused: focusedID == "new") { newFromProjectPanel(studio) }
                            .id("new")
                            .modifier(Arrive(on: appeared, index: 0, still: reduceMotion))
                    }
                    ForEach(Array(items.enumerated()), id: \.element.id) { i, e in
                        ProjectTile(entry: e, ns: ns, focused: focusedID == e.id,
                                    flying: studio.opening?.path == e.path,
                                    open: { open(e) })
                            .id(e.id)
                            .modifier(Arrive(on: appeared, index: i + 1, still: reduceMotion))
                            .transition(.opacity.combined(with: .scale(scale: 0.96)))
                    }
                }
                if items.isEmpty {
                    Text("Nothing called \u{201C}\(search)\u{201D}.")
                        .font(Theme.font(13)).foregroundStyle(Theme.muted)
                        .transition(.opacity)
                }
            }
            .animation(Motion.snappy, value: items.map(\.id))
        }
    }

    // MARK: keys

    private var order: [String] { (search.isEmpty ? ["new"] : []) + shown.map(\.id) }

    private func move(_ dir: MoveCommandDirection) {
        let ids = order
        guard !ids.isEmpty else { return }
        guard let cur = focusedID, let i = ids.firstIndex(of: cur) else {
            focusedID = ids.count > 1 ? ids[1] : ids[0]
            return
        }
        var j = i
        switch dir {
        case .left: j = i - 1
        case .right: j = i + 1
        case .up: j = i - columns
        case .down: j = i + columns
        @unknown default: break
        }
        if j >= 0, j < ids.count { withAnimation(Motion.quick) { focusedID = ids[j] } }
    }

    private func openFocused() {
        guard let id = focusedID else { return }
        if id == "new" { newFromProjectPanel(studio); return }
        if let e = recents.entries.first(where: { $0.id == id }) { open(e) }
    }

    private func open(_ e: Recents.Entry) {
        guard e.exists else { missing(e); return }
        Task { @MainActor in
            let cover = await recents.cover(for: e)
            await studio.openProject(e.url, cover: cover)
        }
    }

    /// a plan that's been moved or deleted: find it, or let it go
    private func missing(_ e: Recents.Entry) {
        let a = NSAlert()
        a.messageText = "\u{201C}\(e.name)\u{201D} isn't where it was."
        a.informativeText = "It was at \(e.path). It may have been moved, renamed or deleted."
        a.addButton(withTitle: "Find It…")
        a.addButton(withTitle: "Remove from Recents")
        a.addButton(withTitle: "Cancel")
        switch a.runModal() {
        case .alertFirstButtonReturn:
            let p = NSOpenPanel()
            p.allowedContentTypes = [.json]
            p.message = "Where's \u{201C}\(e.name)\u{201D} now?"
            p.directoryURL = e.url.deletingLastPathComponent()
            if p.runModal() == .OK, let u = p.url {
                recents.relocate(e.path, to: u)
                studio.open(u)
            }
        case .alertSecondButtonReturn:
            withAnimation(Motion.snappy) { recents.remove(e.path) }
        default: break
        }
    }
}

/// tiles come in one after another, rising a little
private struct Arrive: ViewModifier {
    let on: Bool
    let index: Int
    var still = false

    func body(content: Content) -> some View {
        content
            .opacity(on ? 1 : 0)
            .offset(y: on || still ? 0 : 16)
            .animation(.spring(response: 0.55, dampingFraction: 0.84).delay(Double(min(index, 14)) * 0.035), value: on)
    }
}

private struct RailLabel: View {
    let icon: String
    let title: String
    let key: String

    var body: some View {
        HStack(spacing: 9) {
            Image(systemName: icon).font(.system(size: 12, weight: .semibold)).frame(width: 14)
            Text(title).font(Theme.font(13, .semibold))
            Spacer(minLength: 6)
            Text(key).font(Theme.font(11, .medium)).opacity(0.6)
        }
    }
}

/// the rail's two actions: full width, flat (pink for the main one)
private struct RailButtonStyle: ButtonStyle {
    var pink = false

    func makeBody(configuration: Configuration) -> some View { Look(configuration: configuration, pink: pink) }

    private struct Look: View {
        let configuration: ButtonStyleConfiguration
        let pink: Bool
        @State private var hover = false

        var body: some View {
            configuration.label
                .foregroundStyle(pink ? Color.white : Theme.ink)
                .padding(.horizontal, 12).frame(maxWidth: .infinity).frame(height: 36)
                .background {
                    Rectangle().fill(pink
                        ? (configuration.isPressed ? Theme.pinkDeep : hover ? Color(red: 1, green: 0.27, blue: 0.5) : Theme.pink)
                        : (configuration.isPressed ? Color(white: 0.86) : hover ? Color(white: 0.91) : Color(white: 0.94)))
                }
                .scaleEffect(configuration.isPressed ? 0.98 : 1)
                .contentShape(Rectangle())
                .onHover { h in withAnimation(Motion.quick) { hover = h } }
                .animation(Motion.quick, value: configuration.isPressed)
        }
    }
}

/// what to do when there's nothing here yet
private struct FirstTime: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Start with an FL Studio project.")
                .font(Theme.font(17, .semibold)).foregroundStyle(Theme.ink)
            Text("Flipbook reads its patterns, sounds and arrangement, plans the scenes of a how-to-make-beats video, and you shape it from there: the hook, the sounds, the look, the transitions.")
                .font(Theme.font(13)).foregroundStyle(Theme.muted).lineSpacing(3)
                .fixedSize(horizontal: false, vertical: true)
            Text("For the real synth sounds, export your mixer tracks as stems next to the .flp first (File ▸ Export ▸ Wave file, Split mixer tracks).")
                .font(Theme.font(12)).foregroundStyle(Theme.faint).lineSpacing(2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: 420, alignment: .leading)
        .padding(.top, 8)
    }
}

// MARK: tiles

struct NewProjectTile: View {
    var dropping = false
    var focused = false
    let action: () -> Void
    @State private var hover = false

    var body: some View {
        Button(action: action) {
            VStack(alignment: .leading, spacing: 0) {
                ZStack {
                    Rectangle().fill(dropping ? Theme.pink : hover ? Theme.pinkWash : Theme.field)
                    VStack(spacing: 12) {
                        Image(systemName: dropping ? "arrow.down" : "plus")
                            .font(.system(size: 30, weight: .light))
                            .foregroundStyle(dropping ? Color.white : Theme.pink)
                            .scaleEffect(hover || dropping ? 1.12 : 1)
                            .contentTransition(.symbolEffect(.replace))
                        Text(dropping ? "Drop it here" : "From an FL project")
                            .font(Theme.font(11.5, .medium))
                            .foregroundStyle(dropping ? Color.white : Theme.muted)
                    }
                }
                .aspectRatio(9 / 16, contentMode: .fit)
                .offset(y: hover ? -3 : 0)
                TileRule(on: hover || focused)
                Text("New project").font(Theme.font(13, .semibold)).foregroundStyle(Theme.ink).padding(.top, 8)
                Text("⌘N").font(Theme.font(11)).foregroundStyle(Theme.faint).padding(.top, 3)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { h in withAnimation(.spring(response: 0.3, dampingFraction: 0.8)) { hover = h } }
        .animation(.spring(response: 0.3, dampingFraction: 0.8), value: dropping)
    }
}

/// the pink line under a tile: it grows from the left under the pointer, or when the keys are on it
private struct TileRule: View {
    let on: Bool

    var body: some View {
        Rectangle().fill(Theme.pink).frame(height: 2)
            .scaleEffect(x: on ? 1 : 0.001, anchor: .leading)
            .opacity(on ? 1 : 0)
            .padding(.top, 8)
            .animation(.spring(response: 0.34, dampingFraction: 0.85), value: on)
    }
}

struct ProjectTile: View {
    let entry: Recents.Entry
    let ns: Namespace.ID
    var focused = false
    /// its cover is flying to the loading screen
    var flying = false
    let open: () -> Void
    @State private var hover = false
    @State private var playing = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ProjectCover(entry: entry, playing: playing && !flying)
                .aspectRatio(9 / 16, contentMode: .fit)
                .overlay(alignment: .topTrailing) {
                    if hover && !flying {
                        TileMenu(entry: entry, open: open).padding(6).transition(.opacity)
                    }
                }
                .matchedGeometryEffect(id: "cover-\(entry.path)", in: ns, isSource: !flying)
                .opacity(flying ? 0 : 1)
                .offset(y: hover ? -3 : 0)
            TileRule(on: hover || focused)
            Text(entry.name)
                .font(Theme.font(13, .semibold)).foregroundStyle(entry.exists ? Theme.ink : Theme.muted)
                .lineLimit(1).padding(.top, 8)
            Text(meta)
                .font(Theme.font(11)).monospacedDigit().foregroundStyle(Theme.muted)
                .lineLimit(1).padding(.top, 3)
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: open)
        .onHover { h in withAnimation(.spring(response: 0.3, dampingFraction: 0.8)) { hover = h } }
        .task(id: hover) {
            // the video plays once the pointer rests on it, not as it passes over
            guard hover else { playing = false; return }
            try? await Task.sleep(for: .milliseconds(380))
            if !Task.isCancelled { withAnimation(.easeOut(duration: 0.25)) { playing = true } }
        }
        .contextMenu { TileActions(entry: entry, open: open) }
        .help(entry.project.map { "From \(($0 as NSString).lastPathComponent)" } ?? entry.path)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
        .accessibilityAction(named: "Open", open)
    }

    private var meta: String {
        guard entry.exists else { return "Moved or deleted" }
        var parts = ["Edited " + ago(entry.edited)]
        if let s = entry.seconds, s > 0 { parts.append(clock(s)) }
        else if entry.scenes > 0 { parts.append(entry.scenes == 1 ? "1 scene" : "\(entry.scenes) scenes") }
        return parts.joined(separator: " · ")
    }
}

/// what you can do with a project, in its menu and on right-click
private struct TileActions: View {
    let entry: Recents.Entry
    let open: () -> Void
    @Environment(Studio.self) private var studio

    var body: some View {
        Button("Open") { open() }
        if let v = entry.videoURL {
            Button("Play the Video") { studio.preview = VideoItem(url: v) }
            Button("Show the Video in Finder") { NSWorkspace.shared.activateFileViewerSelecting([v]) }
        }
        if entry.exists {
            Button("Show the Plan in Finder") { NSWorkspace.shared.activateFileViewerSelecting([entry.url]) }
        }
        Divider()
        Button("Remove from Recents") { withAnimation(Motion.snappy) { Recents.shared.remove(entry.path) } }
    }
}

/// the "…" on a tile under the pointer
private struct TileMenu: View {
    let entry: Recents.Entry
    let open: () -> Void
    @State private var hover = false

    var body: some View {
        Menu { TileActions(entry: entry, open: open) } label: {
            Image(systemName: "ellipsis").font(.system(size: 12, weight: .bold))
                .foregroundStyle(Theme.ink)
                .frame(width: 26, height: 22)
                .background(Color.white.opacity(hover ? 1 : 0.88))
                .contentShape(Rectangle())
        }
        .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden)
        .fixedSize()
        .onHover { hover = $0 }
        .help("More")
    }
}

/// a project's picture: its hook as the preview drew it, a frame of its video, or (never opened here)
/// its hook set in type; the rendered video plays in it while the pointer rests there
struct ProjectCover: View {
    let entry: Recents.Entry
    var playing = false
    @State private var image: NSImage?

    var body: some View {
        ZStack {
            Color.white
            if let image {
                Image(nsImage: image).resizable().interpolation(.high).scaledToFill()
                    .transition(.opacity)
            } else {
                TypeCover(hook: entry.hook, accent: entry.accent)
            }
            if playing, let v = entry.videoURL {
                LoopingVideo(url: v).transition(.opacity)
            }
            if !entry.exists {
                ZStack {
                    Color.white.opacity(0.72)
                    VStack(spacing: 6) {
                        Image(systemName: "questionmark.folder").font(.system(size: 20, weight: .light))
                        Text("Not found").font(Theme.font(11, .medium))
                    }
                    .foregroundStyle(Theme.muted)
                }
            }
        }
        .clipped()
        .overlay { Rectangle().strokeBorder(Color.black.opacity(0.06), lineWidth: 1) }
        .task(id: Recents.shared.coverVersion) {
            let img = await Recents.shared.cover(for: entry)
            if img !== image { withAnimation(.easeOut(duration: 0.2)) { image = img } }
        }
    }
}

/// a cover made of the hook's words (the key words in pink), for a project with no picture yet
struct TypeCover: View {
    let hook: String?
    let accent: [String]?

    var body: some View {
        GeometryReader { g in
            if let hook, !hook.isEmpty {
                let keys = Set((accent ?? []).map(wordKey))
                let words = hook.split(whereSeparator: \.isWhitespace).map(String.init)
                let text = words.enumerated().reduce(Text("")) { t, w in
                    let on = keys.contains(wordKey(w.element))
                    return t + Text((w.offset == 0 ? "" : " ") + w.element)
                        .foregroundColor(on ? Theme.pink : Theme.ink)
                }
                text.font(Theme.font(g.size.width * 0.15, .bold)).tracking(-0.5)
                    .lineSpacing(-g.size.width * 0.02)
                    .minimumScaleFactor(0.4)
                    .multilineTextAlignment(.leading)
                    .padding(g.size.width * 0.09)
                    .frame(width: g.size.width, height: g.size.height, alignment: .center)
            } else {
                FlipbookMark(size: g.size.width * 0.24)
                    .opacity(0.25)
                    .frame(width: g.size.width, height: g.size.height)
            }
        }
    }
}

/// a muted video, looping, filling its frame
struct LoopingVideo: NSViewRepresentable {
    let url: URL

    final class Host: NSView {
        let player = AVQueuePlayer()
        var looper: AVPlayerLooper?
        let layerView = AVPlayerLayer()

        override init(frame: NSRect) {
            super.init(frame: frame)
            wantsLayer = true
            layerView.player = player
            layerView.videoGravity = .resizeAspectFill
            layer?.addSublayer(layerView)
            player.isMuted = true
        }

        required init?(coder: NSCoder) { fatalError() }

        override func layout() {
            super.layout()
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            layerView.frame = bounds
            CATransaction.commit()
        }

        func play(_ url: URL) {
            let item = AVPlayerItem(url: url)
            looper = AVPlayerLooper(player: player, templateItem: item)
            player.play()
        }
    }

    func makeNSView(context: Context) -> Host {
        let h = Host()
        h.play(url)
        return h
    }

    func updateNSView(_ v: Host, context: Context) {}

    static func dismantleNSView(_ v: Host, coordinator: ()) {
        v.player.pause()
        v.player.removeAllItems()
        v.looper = nil
    }
}

// MARK: the loading screen

/// Between home and the editor: the project's cover (flown in from its tile), its name, and what's
/// being read, each step with what was found in it, then the editor fades in.
struct OpeningView: View {
    let ns: Namespace.ID
    let opening: Studio.Opening
    private let stills = Stills.shared

    var body: some View {
        ZStack {
            Color.white
            if let info = opening.picking {
                SectionPicker(info: info, name: opening.name)
                    .transition(.opacity)
            } else {
                loading.transition(.opacity)
            }
        }
        .contentShape(Rectangle())
    }

    private var loading: some View {
        ZStack {
            VStack(spacing: 0) {
                cover
                    .frame(width: 198, height: 352)
                Text(opening.name)
                    .font(Theme.font(26, .semibold)).foregroundStyle(Theme.ink)
                    .lineLimit(1).truncationMode(.middle)
                    .padding(.top, 30)
                Text(opening.isNew ? "New project" : "Opening")
                    .font(Theme.font(11, .semibold)).tracking(1.2).textCase(.uppercase)
                    .foregroundStyle(Theme.pink)
                    .padding(.top, 8)
                steps.padding(.top, 26)
            }
            .frame(maxWidth: 360)
            .offset(y: -10)
        }
    }

    @ViewBuilder private var cover: some View {
        let frame = stills.shown == "intro" ? stills.image : nil
        ZStack {
            if let img = opening.cover ?? frame {
                Image(nsImage: img).resizable().interpolation(.high).scaledToFill()
                    .frame(width: 198, height: 352).clipped()
                    .transition(.opacity)
            } else {
                ZStack {
                    Theme.field
                    FlipbookMark(size: 64, looping: true)
                }
                .transition(.opacity)
            }
        }
        .frame(width: 198, height: 352)
        .clipped()
        .overlay { Rectangle().strokeBorder(Color.black.opacity(0.06), lineWidth: 1) }
        .matchedGeometryEffect(id: "cover-\(opening.path)", in: ns)
        .animation(.easeOut(duration: 0.35), value: frame != nil)
    }

    private var steps: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(opening.steps) { s in
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    ZStack {
                        if s.done {
                            Image(systemName: "checkmark").font(.system(size: 9.5, weight: .heavy)).foregroundStyle(Theme.pink)
                                .transition(.scale(scale: 0.4).combined(with: .opacity))
                        } else {
                            Pulse()
                        }
                    }
                    .frame(width: 12)
                    Text(s.title).font(Theme.font(13, s.done ? .regular : .medium))
                        .foregroundStyle(s.done ? Theme.muted : Theme.ink)
                        .lineLimit(1).truncationMode(.middle)
                    Spacer(minLength: 12)
                    if let d = s.detail {
                        Text(d).font(Theme.font(12)).monospacedDigit().foregroundStyle(Theme.faint)
                            .lineLimit(1)
                            .transition(.opacity.combined(with: .offset(x: 6)))
                    }
                }
                .transition(.opacity.combined(with: .offset(y: 6)))
            }
            ZStack(alignment: .leading) {
                Rectangle().fill(Theme.field)
                Rectangle().fill(Theme.pink)
                    .scaleEffect(x: max(0.02, opening.progress), anchor: .leading)
                    .animation(.spring(response: 0.5, dampingFraction: 0.9), value: opening.progress)
            }
            .frame(height: 2)
            .padding(.top, 8)
        }
        .frame(width: 320, alignment: .leading)
        .frame(minHeight: 120, alignment: .top)
    }
}

/// a small pink square that breathes: the step that's going on
private struct Pulse: View {
    @State private var on = false

    var body: some View {
        Rectangle().fill(Theme.pink).frame(width: 6, height: 6)
            .scaleEffect(on ? 1 : 0.55)
            .opacity(on ? 1 : 0.45)
            .onAppear { withAnimation(.easeInOut(duration: 0.55).repeatForever(autoreverses: true)) { on = true } }
    }
}

// MARK: dropping a file on the window

struct DropOverlay: View {
    var body: some View {
        ZStack {
            Color.white.opacity(0.93)
            VStack(spacing: 18) {
                FlipbookMark(size: 56, riffling: true)
                Text("Drop to open it").font(Theme.font(20, .semibold)).foregroundStyle(Theme.ink)
                Text("An FL project starts a new video. A plan opens where you left it.")
                    .font(Theme.font(12.5)).foregroundStyle(Theme.muted)
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
    }
}
