import AppKit
import AVKit
import SwiftUI
import UniformTypeIdentifiers

struct ContentView: View {
    @Environment(Studio.self) private var studio
    @AppStorage("showPreview") private var showPreview = true
    @State private var window: NSWindow?
    @State private var dropping = false
    @State private var guide = GuideModel.shared
    @Namespace private var ns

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
        screens
            .background(WindowReader { w in
                if window !== w { window = w }
            })
            .overlay {
                if let o = studio.opening {
                    OpeningView(ns: ns, opening: o)
                        .ignoresSafeArea()
                        .transition(.opacity)
                        .zIndex(2)
                }
            }
            .overlay {
                if dropping && studio.opening == nil && studio.hasPlan { DropOverlay().transition(.opacity) }
            }
            .overlay {
                if guide.showingGuide { Guide().transition(.opacity).zIndex(3) }
            }
            .animation(Motion.fade, value: dropping)
            .navigationTitle(studio.title)
            .dropDestination(for: URL.self) { urls, _ in
                guard let u = urls.first(where: { ["flp", "json"].contains($0.pathExtension.lowercased()) }) else { return false }
                studio.open(u)
                return true
            } isTargeted: { dropping = $0 }
            .sheet(item: $studio.preview) { VideoSheet(item: $0) }
            .alert("Hmm", isPresented: Binding(get: { studio.alert != nil }, set: { if !$0 { studio.alert = nil } })) {
                Button("OK") {}
            } message: { Text(studio.alert ?? "") }
            .tint(Theme.pink)
            .preferredColorScheme(.light)
    }

    /// home, or the editor: the editor settles in from a touch larger, home from a touch smaller
    @ViewBuilder private var screens: some View {
        ZStack {
            if studio.hasPlan {
                Workspace()
                    .onAppear { if showPreview { roomForPreview() } }
                    .onChange(of: window) { if showPreview { roomForPreview() } }
                    .onChange(of: showPreview) { if showPreview { roomForPreview() } }
                    .transition(.asymmetric(insertion: .opacity.combined(with: .scale(scale: 1.012)),
                                            removal: .opacity.combined(with: .scale(scale: 0.988))))
            } else {
                Home(ns: ns, dropping: dropping)
                    .transition(.asymmetric(insertion: .opacity.combined(with: .scale(scale: 0.988)),
                                            removal: .opacity))
            }
        }
    }
}

// MARK: sidebar

/// The project, its two whole-video rows (the look and settings; the part of the song), then the
/// video in order: the intro and the scenes in it. Scenes left out wait folded at the bottom. Flat
/// rows on light grey; the one you're on turns white with a pink edge, and that edge slides from row
/// to row
struct Sidebar: View {
    @Environment(Studio.self) private var studio
    @Namespace private var ns
    @State private var dragging: UUID?
    @FocusState private var focused: Bool
    @AppStorage("showLeftOut") private var showLeftOut = false

    var body: some View {
        let inVideo = studio.scenes.filter { $0.d.flag("skip") != true }
        let leftOut = studio.scenes.filter { $0.d.flag("skip") == true }
        let openLeft = showLeftOut || leftOut.contains { studio.pane == .scene($0.id) }
        VStack(spacing: 0) {
            WindowDragArea().frame(height: Chrome.barHeight)          // the traffic lights sit here
            ScrollViewReader { proxy in
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        ProjectHeader()
                            .padding(.horizontal, 16).padding(.top, 6).padding(.bottom, 10)
                        row(.settings) {
                            ToolRow(icon: "paintpalette", title: "Look & settings", detail: nil, selected: studio.pane == .settings)
                        }
                        PartOfSongRow()
                        sectionHeader("VIDEO") {
                            Text(clock(studio.estimatedSeconds)).font(Theme.font(10.5, .medium)).monospacedDigit()
                                .foregroundStyle(Theme.faint)
                                .contentTransition(.numericText(value: studio.estimatedSeconds))
                                .animation(Motion.snappy, value: studio.estimatedSeconds)
                        }
                        row(.intro) {
                            HStack(spacing: 8) {
                                NavText(n: nil, title: "Intro",
                                        caption: (studio.intro.str("intro_text") ?? "").isEmpty ? "no hook yet" : studio.intro.str("intro_text")!,
                                        selected: studio.pane == .intro || studio.pane == nil)
                                Spacer(minLength: 0)
                                if studio.missing(in: .intro) { MissingBadge() }
                            }
                        }
                        ForEach(Array(inVideo.enumerated()), id: \.element.id) { n, item in
                            sceneRow(item, n: n + 1)
                        }
                        if inVideo.isEmpty {
                            Text("No scenes in the video. Add one below.")
                                .font(Theme.font(11.5)).foregroundStyle(Theme.faint)
                                .padding(.horizontal, 42).padding(.vertical, 8)
                        }
                        if !leftOut.isEmpty {
                            Button { withAnimation(Motion.snappy) { showLeftOut.toggle() } } label: {
                                HStack(spacing: 6) {
                                    Text("LEFT OUT").font(Theme.font(10.5, .semibold)).tracking(1.2)
                                    Text("\(leftOut.count)").font(Theme.font(10.5, .medium)).monospacedDigit()
                                    Spacer()
                                    Image(systemName: "chevron.right").font(.system(size: 9, weight: .bold))
                                        .rotationEffect(.degrees(openLeft ? 90 : 0))
                                }
                                .foregroundStyle(Theme.faint)
                                .padding(.horizontal, 16).padding(.top, 22).padding(.bottom, 6)
                                .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                            .help(openLeft ? "Hide the scenes left out of the video" : "Show the scenes left out of the video")
                            if openLeft {
                                ForEach(leftOut, id: \.id) { item in sceneRow(item, n: nil) }
                            }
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

    private func sectionHeader<T: View>(_ title: String, @ViewBuilder trailing: () -> T) -> some View {
        HStack(alignment: .firstTextBaseline) {
            Text(title).font(Theme.font(10.5, .semibold)).tracking(1.2).foregroundStyle(Theme.faint)
            Spacer()
            trailing()
        }
        .padding(.horizontal, 16).padding(.top, 22).padding(.bottom, 6)
    }

    private func sceneRow(_ item: SceneItem, n: Int?) -> some View {
        row(.scene(item.id)) { SceneRow(item: item, n: n, selected: studio.pane == .scene(item.id)) }
            .contextMenu { sceneMenu(item.id) }
            .onDrag {
                dragging = item.id
                return NSItemProvider(object: item.id.uuidString as NSString)
            }
            .onDrop(of: [.text], delegate: SceneDrop(target: item.id, dragging: $dragging, studio: studio))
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

    /// ↑ ↓ go through the rows you can see
    private func step(_ dir: MoveCommandDirection) {
        let inVideo = studio.scenes.filter { $0.d.flag("skip") != true }.map { Pane.scene($0.id) }
        let leftOut = studio.scenes.filter { $0.d.flag("skip") == true }.map { Pane.scene($0.id) }
        let open = showLeftOut || leftOut.contains { $0 == studio.pane }
        let order: [Pane] = [.settings, .intro] + inVideo + (open ? leftOut : [])
        let i = order.firstIndex(of: studio.pane ?? .intro) ?? 1
        let j = dir == .up ? max(0, i - 1) : dir == .down ? min(order.count - 1, i + 1) : i
        guard j != i else { return }
        withAnimation(Motion.snappy) { studio.pane = order[j] }
    }

    @ViewBuilder private func sceneMenu(_ id: UUID) -> some View {
        Button("Play in Preview") { studio.pane = .scene(id); studio.playInPane(id.uuidString) }.disabled(studio.clipBusy)
        Button("Listen From Here") { studio.listenNow(from: id) }.disabled(studio.busy)
        Divider()
        Button(studio.included(id) ? "Leave Out of Video" : "Put Back in Video") {
            withAnimation(Motion.snappy) { studio.setIncluded(id, !studio.included(id)) }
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

/// the project: its name and tempo (the window's title is the plan's)
struct ProjectHeader: View {
    @Environment(Studio.self) private var studio

    var body: some View {
        let name = studio.info?.name ?? studio.projectPath.map { (($0 as NSString).lastPathComponent as NSString).deletingPathExtension } ?? "Project"
        VStack(alignment: .leading, spacing: 3) {
            Text(name).font(Theme.font(15, .semibold)).foregroundStyle(Theme.ink).lineLimit(1)
            Text(studio.info.map { "\(Int($0.tempo.rounded())) BPM · \(Int($0.song_bars.rounded(.up))) bars" } ?? "Reading the project…")
                .font(Theme.font(11)).monospacedDigit().foregroundStyle(Theme.muted).lineLimit(1)
        }
    }
}

/// a row for the whole video: an icon, a name, and what it's set to
struct ToolRow: View {
    let icon: String
    let title: String
    let detail: String?
    var selected = false

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: icon).font(.system(size: 12, weight: .medium))
                .foregroundStyle(selected ? Theme.pink : Theme.muted)
                .frame(width: 16)
            Text(title).font(Theme.font(13, selected ? .semibold : .medium)).foregroundStyle(Theme.ink).lineLimit(1)
            Spacer(minLength: 6)
            if let detail {
                Text(detail).font(Theme.font(11)).monospacedDigit().foregroundStyle(Theme.muted).lineLimit(1)
            }
        }
    }
}

/// which bars the scenes come from; click for the picker, and the scenes are planned again from the
/// bars you pick (the intro and the look stay)
struct PartOfSongRow: View {
    @Environment(Studio.self) private var studio
    @State private var hover = false

    var body: some View {
        let s = studio.section
        Button { Task { await studio.changeSection() } } label: {
            HStack(spacing: 10) {
                ToolRow(icon: "music.note", title: "Part of the song",
                        detail: studio.replanning ? nil : s.map { "bars \($0.0 + 1)\u{2013}\($0.1)" })
                if studio.replanning { ProgressView().controlSize(.mini) }
            }
            .padding(.leading, 16).padding(.trailing, 12).padding(.vertical, 9)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(hover ? Color.black.opacity(0.035) : .clear)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
        .disabled(studio.info == nil || studio.busy || studio.replanning)
        .help("The bars the scenes come from. Pick other bars and the scenes are planned again from them; the intro and the look stay.")
    }
}

/// a row's words: an optional number, the title, a caption
/// a file this row needs can't be found
struct MissingBadge: View {
    var body: some View {
        Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 10.5)).foregroundStyle(Theme.pinkDeep)
            .frame(width: 18, height: 18).help("A file this needs can\u{2019}t be found")
    }
}

struct NavText: View {
    let n: Int?     // (nil: a blank where the number goes)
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

/// a scene row: its number in the video, its title, what you hear and for how long, and what's on
/// screen as a small icon; an eye on hover to leave it out (or put it back)
struct SceneRow: View {
    @Environment(Studio.self) private var studio
    let item: SceneItem
    let n: Int?
    var selected = false
    @State private var hover = false

    static let icons = ["playlist": "music.note.list", "pianoroll": "pianokeys", "waveform": "waveform"]

    var body: some View {
        let s = item.d
        let on = s.flag("skip") != true
        HStack(alignment: .center, spacing: 8) {
            NavText(n: n, title: s.str("title") ?? "untitled", caption: caption(s), selected: selected)
                .opacity(on ? 1 : 0.55)
            Spacer(minLength: 0)
            if !hover, studio.missing(in: .scene(item.id)) {
                MissingBadge()
            } else if hover {
                Button { withAnimation(Motion.snappy) { studio.setIncluded(item.id, !on) } } label: {
                    Image(systemName: on ? "eye" : "eye.slash").font(.system(size: 11, weight: .medium)).frame(width: 18, height: 18)
                        .contentTransition(.symbolEffect(.replace))
                }
                .buttonStyle(.quiet)
                .help(on ? "Leave out of the video" : "Put back in the video")
                .transition(.opacity)
            } else {
                Image(systemName: Self.icons[s.str("kind") ?? ""] ?? "square")
                    .font(.system(size: 10.5, weight: .regular)).foregroundStyle(Theme.faint)
                    .frame(width: 18, height: 18)
                    .help(kindNames[s.str("kind") ?? ""] ?? "")
            }
        }
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
    }

    private func caption(_ s: Dict) -> String {
        let bars = Int((s.num("bars") ?? 4).rounded())
        var parts: [String] = []
        switch s["audio"] {
        case .string("sample")?: parts.append(s.str("label") ?? "The sample")
        case .array(let a)?: parts.append(a.count == 1 ? (studio.info?.channelName(a[0].int ?? 0) ?? "1 sound") : "\(a.count) sounds")
        default: parts.append("Full mix")
        }
        parts.append(bars == 1 ? "1 bar" : "\(bars) bars")
        if let g = s.num("gain_db"), g != 0 { parts.append(dB(g)) }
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
            let job = studio.job
            // (a preview clip only shows here when it failed: making it shows on the play button)
            let clip = studio.clipJob.flatMap { $0.error == nil ? nil : $0 }
            if job != nil || clip != nil || studio.listen != nil {
                VStack(spacing: 0) {
                    Rectangle().fill(Theme.hair).frame(height: 1)
                    if let job { JobRow(job: job).transition(.opacity) }
                    if let clip {
                        if job != nil { Rectangle().fill(Theme.hair).frame(height: 1) }
                        JobRow(job: clip).transition(.opacity)
                    }
                    if let l = studio.listen {
                        if job != nil { Rectangle().fill(Theme.hair).frame(height: 1) }
                        ListenRow(listen: l).transition(.opacity)
                    }
                }
                .background(Color.white)
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .animation(Motion.snappy, value: studio.job == nil)
        .animation(Motion.snappy, value: studio.clipJob?.error == nil)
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
                // (the engine's own lines stay in the tooltip: they mean nothing to most people)
                Text(job.progress.map { "\(Int($0 * 100))%" } ?? (job.kind == .listen ? "Mixing\u{2026}" : "Getting the sound ready\u{2026}"))
                    .font(Theme.font(12)).monospacedDigit().foregroundStyle(Theme.muted).lineLimit(1)
                    .help(job.status)
                Spacer()
                if let r = job.remaining { Text(r).font(Theme.font(12)).foregroundStyle(Theme.muted) }
                Button("Stop") { studio.stopJob() }.buttonStyle(FlatButtonStyle())
            } else if let e = job.error {
                Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Theme.pinkDeep)
                Text(e == "Stopped." ? "\(job.title): stopped"
                     : job.kind == .render ? "Your video didn\u{2019}t finish" : "\(job.title) failed")
                    .font(Theme.font(13, .semibold))
                if e != "Stopped." {
                    Text(plainError(e)).font(Theme.font(12)).foregroundStyle(Theme.muted).lineLimit(1).help(e)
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
                    .truncationMode(.middle)
                Text("made in \(clock(job.took))").font(Theme.font(12)).foregroundStyle(Theme.faint)
                    .fixedSize()
                let edited = job.kind == .render && job.snapshot.map { $0 != studio.encoded() } == true
                if edited {
                    Text("\u{00B7} before your last edits").font(Theme.font(12)).foregroundStyle(Theme.faint)
                        .fixedSize()
                }
                Spacer()
                if edited {
                    Button("Make it again") { renderVideo(studio) }.buttonStyle(FlatButtonStyle())
                }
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
        Button {
            if studio.clipJob === job { studio.clipJob = nil } else { studio.job = nil }
        } label: { Image(systemName: "xmark") }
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

// MARK: video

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
