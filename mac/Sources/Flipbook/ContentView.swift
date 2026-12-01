import AppKit
import AVKit
import SwiftUI
import UniformTypeIdentifiers

struct ContentView: View {
    @Environment(Studio.self) private var studio
    @AppStorage("showPreview") private var showPreview = true
    @State private var window: NSWindow?

    /// the preview takes a column of its own: widen the window (smoothly, within the screen) so the
    /// editor keeps its width
    private func roomForPreview() {
        guard let w = window, let screen = w.screen?.visibleFrame, !w.styleMask.contains(.fullScreen) else { return }
        let want = min(1420, screen.width)
        guard w.frame.width < want - 1 else { return }
        var f = w.frame
        let grow = want - f.width
        f.size.width = want
        f.origin.x = max(screen.minX, min(f.origin.x - grow / 2, screen.maxX - want))
        DispatchQueue.main.async { w.setFrame(f, display: true, animate: true) }
    }

    var body: some View {
        @Bindable var studio = studio
        Group {
            if studio.hasPlan {
                Workspace()
                    .onAppear { if showPreview { roomForPreview() } }
                    .onChange(of: window) { if showPreview { roomForPreview() } }
                    .onChange(of: showPreview) { if showPreview { roomForPreview() } }
            } else {
                Welcome()
            }
        }
        .background(WindowReader { w in
            if window !== w { window = w }
        })
        .overlay {
            if studio.loadingProject {
                ZStack {
                    Color.white.opacity(0.88)
                    HStack(spacing: 12) {
                        ProgressView().controlSize(.small)
                        Text("Reading the project and planning the scenes…").font(Theme.font(14))
                    }
                }
                .ignoresSafeArea()
                .transition(.opacity)
            }
        }
        .animation(Motion.fade, value: studio.loadingProject)
        .navigationTitle(studio.title)
        .dropDestination(for: URL.self) { urls, _ in
            guard let u = urls.first(where: { ["flp", "json"].contains($0.pathExtension.lowercased()) }) else { return false }
            studio.open(u)
            return true
        }
        .sheet(item: $studio.preview) { VideoSheet(item: $0) }
        .alert("Hmm", isPresented: Binding(get: { studio.alert != nil }, set: { if !$0 { studio.alert = nil } })) {
            Button("OK") {}
        } message: { Text(studio.alert ?? "") }
        .tint(Theme.pink)
        .preferredColorScheme(.light)
    }
}

// MARK: sidebar

/// the project, then the video's parts in order. Flat rows on light grey; the one you're on turns
/// white with a pink edge, and that edge slides from row to row
struct Sidebar: View {
    @Environment(Studio.self) private var studio
    @Namespace private var ns
    @State private var dragging: UUID?
    @FocusState private var focused: Bool

    var body: some View {
        VStack(spacing: 0) {
            WindowDragArea().frame(height: Chrome.barHeight)          // the traffic lights sit here
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        row(.settings) { ProjectRow() }
                        HStack(alignment: .firstTextBaseline) {
                            Text("VIDEO").font(Theme.font(10.5, .semibold)).tracking(1.2).foregroundStyle(Theme.faint)
                            Spacer()
                            Text(clock(studio.estimatedSeconds)).font(Theme.font(10.5, .medium)).monospacedDigit()
                                .foregroundStyle(Theme.faint)
                                .contentTransition(.numericText(value: studio.estimatedSeconds))
                                .animation(Motion.snappy, value: studio.estimatedSeconds)
                        }
                        .padding(.horizontal, 16).padding(.top, 20).padding(.bottom, 6)
                        row(.intro) {
                            NavText(n: nil, title: "Intro",
                                    caption: (studio.intro.str("intro_text") ?? "").isEmpty ? "no hook yet" : studio.intro.str("intro_text")!,
                                    selected: studio.pane == .intro || studio.pane == nil)
                        }
                        ForEach(Array(studio.scenes.enumerated()), id: \.element.id) { n, item in
                            row(.scene(item.id)) { SceneRow(item: item, n: n + 1, selected: studio.pane == .scene(item.id)) }
                                .contextMenu { sceneMenu(item.id) }
                                .onDrag {
                                    dragging = item.id
                                    return NSItemProvider(object: item.id.uuidString as NSString)
                                }
                                .onDrop(of: [.text], delegate: SceneDrop(target: item.id, dragging: $dragging, studio: studio))
                        }
                    }
                    .padding(.bottom, 14)
                }
                .scrollIndicators(.automatic)
                .onChange(of: studio.pane) { _, p in
                    if let p { withAnimation(Motion.snappy) { proxy.scrollTo(p) } }
                }
            }
            footer
        }
        .background(Theme.rail)
        .focusable()
        .focused($focused)
        .focusEffectDisabled()
        .onMoveCommand(perform: step)
        .onDeleteCommand { if let id = studio.selectedSceneID { withAnimation(Motion.snappy) { studio.delete(id) } } }
    }

    private func row<C: View>(_ pane: Pane, @ViewBuilder _ content: () -> C) -> some View {
        let on = studio.pane == pane || (studio.pane == nil && pane == .intro)
        return SidebarItem(selected: on, ns: ns) { content() }
            .id(pane)
            .onTapGesture {
                focused = true
                dragging = nil                                   // (a drag let go outside the rows ends here)
                withAnimation(Motion.snappy) { studio.pane = pane }
            }
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
            .accessibilityAction { withAnimation(Motion.snappy) { studio.pane = pane } }
    }

    private var footer: some View {
        VStack(spacing: 0) {
            Rectangle().fill(Theme.hair).frame(height: 1)
            HStack(spacing: 10) {
                AddSceneMenu()
                Spacer()
                let n = studio.scenes.filter { $0.d.flag("skip") != true }.count
                Text(n == 1 ? "1 scene" : "\(n) scenes")
                    .font(Theme.font(11)).monospacedDigit().foregroundStyle(Theme.faint)
                    .contentTransition(.numericText(value: Double(n)))
                    .animation(Motion.snappy, value: n)
            }
            .padding(.horizontal, 16).frame(height: 40)
        }
    }

    /// ↑ ↓ go through the rows
    private func step(_ dir: MoveCommandDirection) {
        let order: [Pane] = [.settings, .intro] + studio.scenes.map { .scene($0.id) }
        let i = order.firstIndex(of: studio.pane ?? .intro) ?? 1
        let j = dir == .up ? max(0, i - 1) : dir == .down ? min(order.count - 1, i + 1) : i
        guard j != i else { return }
        withAnimation(Motion.snappy) { studio.pane = order[j] }
    }

    @ViewBuilder private func sceneMenu(_ id: UUID) -> some View {
        Button("Preview This Scene") { studio.previewScene(id) }.disabled(studio.busy)
        Button("Listen From Here") { studio.listenNow(from: id) }.disabled(studio.busy)
        Divider()
        Button(studio.included(id) ? "Leave Out of Video" : "Put Back in Video") {
            withAnimation(Motion.fade) { studio.setIncluded(id, !studio.included(id)) }
        }
        Button("Duplicate") { withAnimation(Motion.snappy) { studio.duplicate(id) } }
        Button("Move Up") { withAnimation(Motion.snappy) { studio.move(id, by: -1) } }
        Button("Move Down") { withAnimation(Motion.snappy) { studio.move(id, by: 1) } }
        Divider()
        Button("Delete", role: .destructive) { withAnimation(Motion.snappy) { studio.delete(id) } }
    }
}

/// a row's ground: white with a pink edge when it's the one you're on (one shape that slides between
/// rows), a faint grey under the pointer
struct SidebarItem<Content: View>: View {
    let selected: Bool
    let ns: Namespace.ID
    @ViewBuilder var content: Content
    @State private var hover = false

    var body: some View {
        content
            .padding(.leading, 16).padding(.trailing, 12).padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                ZStack(alignment: .leading) {
                    if hover && !selected { Color.black.opacity(0.035) }
                    if selected {
                        ZStack(alignment: .leading) {
                            Color.white
                            Rectangle().fill(Theme.pink).frame(width: 2)
                        }
                        .matchedGeometryEffect(id: "selection", in: ns)
                    }
                }
            }
            .contentShape(Rectangle())
            .onHover { h in withAnimation(Motion.quick) { hover = h } }
    }
}

/// the project row: its name, tempo and the way to its settings
struct ProjectRow: View {
    @Environment(Studio.self) private var studio

    var body: some View {
        let name = studio.info?.name ?? studio.projectPath.map { (($0 as NSString).lastPathComponent as NSString).deletingPathExtension } ?? "Project"
        HStack(alignment: .center, spacing: 10) {
            VStack(alignment: .leading, spacing: 3) {
                Text(name).font(Theme.font(14, .semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                Text(studio.info.map { "\(Int($0.tempo)) BPM · \(Int($0.song_bars.rounded(.up))) bars" } ?? "Reading the project…")
                    .font(Theme.font(11)).monospacedDigit().foregroundStyle(Theme.muted).lineLimit(1)
            }
            Spacer(minLength: 0)
            Image(systemName: "slider.horizontal.3").font(.system(size: 12, weight: .medium))
                .foregroundStyle(studio.pane == .settings ? Theme.pink : Theme.faint)
                .help("Project settings")
        }
    }
}

/// a row's words: an optional number, the title, a caption
struct NavText: View {
    let n: Int?
    let title: String
    let caption: String
    var selected = false

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(n.map(String.init) ?? "")
                .font(Theme.font(11, .medium)).monospacedDigit()
                .foregroundStyle(selected ? Theme.pink : Theme.faint)
                .frame(width: 16, alignment: .trailing)
            VStack(alignment: .leading, spacing: 3) {
                Text(title.replacingOccurrences(of: "\n", with: " "))
                    .font(Theme.font(13, selected ? .semibold : .medium)).foregroundStyle(Theme.ink).lineLimit(1)
                Text(caption.replacingOccurrences(of: "\n", with: " "))
                    .font(Theme.font(11)).foregroundStyle(Theme.muted).lineLimit(1)
            }
        }
    }
}

struct AddSceneMenu: View {
    @Environment(Studio.self) private var studio
    var body: some View {
        Menu {
            Button("Playlist (the beat)") { withAnimation(Motion.snappy) { studio.add(kind: "playlist") } }
            Button("Piano roll (a pattern)") { withAnimation(Motion.snappy) { studio.add(kind: "pianoroll") } }
            Button("Sample (a waveform)") { withAnimation(Motion.snappy) { studio.add(kind: "waveform") } }
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "plus").font(.system(size: 11, weight: .bold))
                Text("Add scene").font(Theme.font(12.5, .medium))
            }
            .foregroundStyle(Theme.pink)
            .contentShape(Rectangle())
        }
        .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden)
        .fixedSize()
        .help("Add a playlist, piano roll or sample scene after the selected one")
    }
}

/// a scene row: its number, title and what it is; an eye to leave it out (always there once it's out)
struct SceneRow: View {
    @Environment(Studio.self) private var studio
    let item: SceneItem
    let n: Int
    var selected = false
    @State private var hover = false

    var body: some View {
        let s = item.d
        let on = s.flag("skip") != true
        HStack(alignment: .center, spacing: 8) {
            NavText(n: n, title: s.str("title") ?? "untitled", caption: caption(s), selected: selected)
                .opacity(on ? 1 : 0.4)
            Spacer(minLength: 0)
            if let g = s.num("gain_db"), g != 0, !hover {
                Text(dB(g)).font(Theme.font(10)).monospacedDigit().foregroundStyle(Theme.faint)
            }
            if hover || !on {
                Button { withAnimation(Motion.fade) { studio.setIncluded(item.id, !on) } } label: {
                    Image(systemName: on ? "eye" : "eye.slash").font(.system(size: 11, weight: .medium)).frame(width: 18, height: 18)
                        .contentTransition(.symbolEffect(.replace))
                }
                .buttonStyle(.quiet)
                .help(on ? "Leave out of the video" : "Put back in the video")
                .transition(.opacity)
            }
        }
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
    }

    private func caption(_ s: Dict) -> String {
        let kind = kindNames[s.str("kind") ?? ""] ?? "Scene"
        let start = Int(s.num("start_bar") ?? 0) + 1
        let bars = Int(s.num("bars") ?? 4)
        var parts = [kind]
        if s.str("audio") == "sample" { parts.append("\(bars) bars of the sample") }
        else { parts.append("bars \(start)–\(start + bars - 1)") }
        switch s["audio"] {
        case .string("mix")?: parts.append("full mix")
        case .array(let a)?: parts.append(a.count == 1 ? (studio.info?.channelName(a[0].int ?? 0) ?? "1 sound") : "\(a.count) sounds")
        default: break
        }
        if s.flag("seamless") == true { parts.append("flows on") }
        return parts.joined(separator: " · ")
    }
}

/// dragging a scene over another moves it there
struct SceneDrop: DropDelegate {
    let target: UUID
    @Binding var dragging: UUID?
    let studio: Studio

    func dropEntered(info: DropInfo) {
        guard let d = dragging, d != target, let from = studio.index(of: d), let to = studio.index(of: target) else { return }
        withAnimation(Motion.snappy) {
            studio.scenes.move(fromOffsets: IndexSet(integer: from), toOffset: to > from ? to + 1 : to)
        }
    }

    func dropUpdated(info: DropInfo) -> DropProposal? { DropProposal(operation: .move) }

    func performDrop(info: DropInfo) -> Bool {
        dragging = nil
        return true
    }

    func dropExited(info: DropInfo) {}
}

// MARK: detail

struct DetailView: View {
    @Environment(Studio.self) private var studio

    var body: some View {
        // laid out in exactly the column's width: nothing in an editor can push the window wider
        GeometryReader { g in
        ZStack {
            ScrollView {
                Group {
                    switch studio.pane {
                    case .scene(let id)? where studio.index(of: id) != nil: SceneEditor(id: id)
                    case .settings?: SettingsEditor()
                    default: IntroEditor()
                    }
                }
                .frame(maxWidth: 760, alignment: .leading)
                .padding(.horizontal, 44).padding(.top, 34).padding(.bottom, 60)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .id(studio.pane)                      // each scene opens at its top
            .transition(.asymmetric(insertion: .opacity.combined(with: .offset(y: 8)), removal: .identity))
        }
        .animation(Motion.fade, value: studio.pane)
        .frame(width: g.size.width, height: g.size.height)
        }
        .background(Color.white)
    }
}

// MARK: bottom bar: jobs and the soundtrack player

struct BottomBar: View {
    @Environment(Studio.self) private var studio

    var body: some View {
        VStack(spacing: 0) {
            if studio.job != nil || studio.listen != nil {
                VStack(spacing: 0) {
                    Rectangle().fill(Theme.hair).frame(height: 1)
                    if let job = studio.job { JobRow(job: job).transition(.opacity) }
                    if let l = studio.listen {
                        if studio.job != nil { Rectangle().fill(Theme.hair).frame(height: 1) }
                        ListenRow(listen: l).transition(.opacity)
                    }
                }
                .background(Color.white)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(Motion.snappy, value: studio.job == nil)
        .animation(Motion.snappy, value: studio.listen == nil)
        .animation(Motion.fade, value: studio.job?.finished)
    }
}

struct JobRow: View {
    @Environment(Studio.self) private var studio
    let job: Job

    var body: some View {
        HStack(spacing: 14) {
            if !job.finished {
                Group {
                    if let p = job.progress { ProgressView(value: p) } else { ProgressView().progressViewStyle(.linear) }
                }
                .frame(width: 200).tint(Theme.pink)
                Text(job.title).font(Theme.font(13, .semibold))
                Text(job.progress.map { "\(Int($0 * 100))%" } ?? job.status)
                    .font(Theme.font(12)).foregroundStyle(Theme.muted).lineLimit(1)
                Spacer()
                if let r = job.remaining { Text(r).font(Theme.font(12)).foregroundStyle(Theme.muted) }
                Button("Stop") { studio.stopJob() }.buttonStyle(FlatButtonStyle())
            } else if let e = job.error {
                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.pinkDeep)
                Text(e == "Stopped." ? "\(job.title): stopped" : "\(job.title) failed")
                    .font(Theme.font(13, .semibold))
                if e != "Stopped." {
                    Text(e.split(separator: "\n").last.map(String.init) ?? e)
                        .font(Theme.font(12)).foregroundStyle(Theme.muted).lineLimit(1).help(e)
                }
                Spacer()
                if e != "Stopped." {
                    Button("Copy details") {
                        NSPasteboard.general.clearContents()
                        NSPasteboard.general.setString(e, forType: .string)
                    }.buttonStyle(.text).font(Theme.font(12))
                }
                closeButton
            } else {
                Image(systemName: "checkmark").foregroundStyle(Theme.pink).fontWeight(.bold)
                Text(job.kind == .render ? "Video ready" : "Preview ready").font(Theme.font(13, .semibold))
                Text(job.output.lastPathComponent).font(Theme.font(12)).foregroundStyle(Theme.muted).lineLimit(1)
                Text("in \(clock(Date().timeIntervalSince(job.started)))").font(Theme.font(12)).foregroundStyle(Theme.faint)
                Spacer()
                Button("Play") { studio.preview = VideoItem(url: job.output, temporary: job.kind == .preview) }
                    .buttonStyle(PinkButtonStyle())
                if job.kind == .render {
                    Button("Show in Finder") { NSWorkspace.shared.activateFileViewerSelecting([job.output]) }
                        .buttonStyle(FlatButtonStyle())
                }
                closeButton
            }
        }
        .padding(.horizontal, 20).frame(height: 48)
    }

    private var closeButton: some View {
        Button { studio.job = nil } label: { Image(systemName: "xmark") }
            .buttonStyle(.borderless).foregroundStyle(Theme.muted).help("Dismiss")
    }
}

struct ListenRow: View {
    @Environment(Studio.self) private var studio
    let listen: Listen

    var body: some View {
        HStack(spacing: 14) {
            Button { listen.toggle() } label: {
                Image(systemName: listen.playing ? "pause.fill" : "play.fill").frame(width: 16)
            }
            .buttonStyle(.borderless).font(.system(size: 15)).foregroundStyle(Theme.ink)
            .keyboardShortcut(.space, modifiers: [])
            Text("\(clock(listen.time)) / \(clock(listen.duration))")
                .font(Theme.font(12)).monospacedDigit().foregroundStyle(Theme.muted)
                .frame(width: 76, alignment: .leading)
            SceneStrip(listen: listen)
            if listen.snapshot != studio.encoded() {
                Button("Edited. Listen again") { studio.listenNow() }
                    .buttonStyle(.text).font(Theme.font(12)).disabled(studio.busy)
            }
            Button { listen.stop(); studio.listen = nil } label: { Image(systemName: "xmark") }
                .buttonStyle(.borderless).foregroundStyle(Theme.muted).help("Close the player")
        }
        .padding(.horizontal, 20).frame(height: 52)
    }
}

/// the soundtrack laid out scene by scene; click to jump there
struct SceneStrip: View {
    @Environment(Studio.self) private var studio
    let listen: Listen

    var body: some View {
        GeometryReader { g in
            let w = g.size.width, dur = max(listen.duration, 0.01)
            ZStack(alignment: .topLeading) {
                ForEach(Array(listen.ids.enumerated()), id: \.element) { i, id in
                    let a = listen.starts[i]
                    let b = i + 1 < listen.starts.count ? listen.starts[i + 1] : dur
                    let sel = studio.selectedSceneID == id
                    let title = studio.scenes.first { $0.id == id }?.d.str("title")?.replacingOccurrences(of: "\n", with: " ") ?? ""
                    ZStack(alignment: .leading) {
                        Rectangle().fill(sel ? Theme.pink.opacity(0.18) : Color(white: 0.955))
                        Text(title).font(Theme.font(10, sel ? .semibold : .regular))
                            .foregroundStyle(sel ? Theme.pinkDeep : Theme.muted)
                            .lineLimit(1).padding(.horizontal, 5)
                    }
                    .frame(width: max(1, CGFloat((b - a) / dur) * w - 1), height: 26)
                    .clipped()
                    .offset(x: CGFloat(a / dur) * w)
                }
                Rectangle().fill(Theme.pink).frame(width: 2, height: 32)
                    .offset(x: CGFloat(listen.time / dur) * w - 1, y: -3)
            }
            .frame(height: 26)
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0).onChanged { v in
                let t = Double(max(0, min(v.location.x, w)) / w) * dur
                listen.seek(t)
            }.onEnded { v in
                let t = Double(max(0, min(v.location.x, w)) / w) * dur
                if let id = listen.scene(at: t) { studio.pane = .scene(id) }
                if !listen.playing { listen.play() }
            })
        }
        .frame(height: 26)
    }
}

// MARK: welcome and video

struct Welcome: View {
    @Environment(Studio.self) private var studio

    var body: some View {
        VStack(alignment: .leading, spacing: 22) {
            Text("Flipbook").font(Theme.font(40, .semibold))
            Text("Turn an FL Studio project into a how-to-make-beats video.")
                .font(Theme.font(17)).foregroundStyle(Theme.muted)
            HStack(spacing: 12) {
                Button("New from an FL project…") { newFromProjectPanel(studio) }.buttonStyle(PinkButtonStyle())
                Button("Open a plan…") { openPlanPanel(studio) }.buttonStyle(FlatButtonStyle())
            }
            if let last = UserDefaults.standard.string(forKey: "lastPlan"), FileManager.default.fileExists(atPath: last) {
                Button("Reopen \((last as NSString).lastPathComponent)") { studio.open(URL(fileURLWithPath: last)) }
                    .buttonStyle(.text).font(Theme.font(13))
            }
            Text("Or drop an .flp or a plan anywhere in this window.").font(Theme.font(12)).foregroundStyle(Theme.faint)
        }
        .padding(60)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .background(Color.white)
        .overlay(alignment: .top) { WindowDragArea().frame(height: Chrome.barHeight) }
        .ignoresSafeArea(.container, edges: .top)
    }
}

struct VideoSheet: View {
    @Environment(\.dismiss) private var dismiss
    let item: VideoItem
    @State private var player: AVPlayer

    init(item: VideoItem) {
        self.item = item
        _player = State(initialValue: AVPlayer(url: item.url))
    }

    var body: some View {
        VStack(spacing: 0) {
            PlayerView(player: player)
                .frame(width: 405, height: 720)
                .background(Color.black)
            HStack(spacing: 12) {
                Text(item.temporary ? "Preview (30 fps, quick quality)" : item.url.lastPathComponent)
                    .font(Theme.font(12)).foregroundStyle(Theme.muted).lineLimit(1)
                Spacer()
                if !item.temporary {
                    Button("Show in Finder") { NSWorkspace.shared.activateFileViewerSelecting([item.url]) }
                        .buttonStyle(FlatButtonStyle())
                }
                Button("Done") { dismiss() }.buttonStyle(PinkButtonStyle()).keyboardShortcut(.defaultAction)
            }
            .padding(14)
        }
        .onAppear { player.play() }
        .onDisappear { player.pause() }
    }
}

/// AppKit's player view (SwiftUI's VideoPlayer doesn't load in a plain SwiftPM app)
struct PlayerView: NSViewRepresentable {
    let player: AVPlayer
    func makeNSView(context: Context) -> AVPlayerView {
        let v = AVPlayerView()
        v.player = player
        v.controlsStyle = .floating
        v.videoGravity = .resizeAspect
        return v
    }
    func updateNSView(_ v: AVPlayerView, context: Context) { v.player = player }
}
