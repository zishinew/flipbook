import AppKit
import SwiftUI

/// The first screen once a project opens: the video Flipbook already planned, its preview, the one
/// button that makes it, and the few things people change (the opening line, the scenes, the colour,
/// the part of the song). Every other setting is behind More options (the Workspace).
struct QuickView: View {
    @Environment(Studio.self) private var studio
    @FocusState private var typingHook: Bool

    var body: some View {
        VStack(spacing: 0) {
            QuickBar()
            HStack(spacing: 0) {
                PreviewPane().frame(width: 320)
                Rectangle().fill(Theme.hair).frame(width: 1)
                ScrollView {
                    content
                        .frame(maxWidth: 640, alignment: .leading)
                        .padding(.horizontal, 44).padding(.top, 34).padding(.bottom, 60)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .background(Color.white)
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    if let l = studio.listen {
                        VStack(spacing: 0) {
                            Rectangle().fill(Theme.hair).frame(height: 1)
                            ListenRow(listen: l)
                        }
                        .background(Color.white)
                        .transition(.move(edge: .bottom).combined(with: .opacity))
                    }
                }
                .animation(Motion.snappy, value: studio.listen == nil)
            }
        }
        .background(Color.white)
        .ignoresSafeArea(.container, edges: .top)
        .sheet(isPresented: Binding(get: { studio.repicking != nil }, set: { if !$0 { studio.chooseSection(nil) } })) {
            if let info = studio.repicking {
                SectionPicker(info: info, name: info.name, section: studio.section)
                    .frame(minWidth: 860, idealWidth: 1040, minHeight: 560, idealHeight: 660)
            }
        }
        .onChange(of: typingHook) { _, on in if on { withAnimation(Motion.snappy) { studio.pane = .intro } } }
    }

    private var included: Int { studio.scenes.filter { $0.d.flag("skip") != true }.count }

    private var name: String {
        studio.info?.name ?? studio.projectPath.map { (($0 as NSString).lastPathComponent as NSString).deletingPathExtension } ?? studio.title
    }

    @ViewBuilder private var content: some View {
        VStack(alignment: .leading, spacing: 34) {
            // the project, and the one button that matters
            VStack(alignment: .leading, spacing: 0) {
                Text(name).font(Theme.font(30, .medium)).foregroundStyle(Theme.ink).lineLimit(1)
                Text("About \(clock(studio.estimatedSeconds)) \u{00B7} \(included == 1 ? "1 scene" : "\(included) scenes")")
                    .font(Theme.font(13)).monospacedDigit().foregroundStyle(Theme.muted)
                    .padding(.top, 6)
                HStack(spacing: 12) {
                    MakeButton()
                    Button { studio.listenNow() } label: { Label("Hear it", systemImage: "headphones") }
                        .buttonStyle(FlatButtonStyle())
                        .disabled(studio.busy || studio.replanning || included == 0)
                        .help("The soundtrack, from the scene you're looking at (\u{2318}L)")
                }
                .padding(.top, 20)
                if let job = studio.job {
                    JobRow(job: job)
                        .padding(.horizontal, -8)
                        .background(Theme.rail)
                        .padding(.top, 14)
                        .transition(.opacity)
                } else {
                    Text(included == 0 ? "Tick at least one scene." : "Or change something below first.")
                        .font(Theme.font(12.5)).foregroundStyle(Theme.muted)
                        .padding(.top, 12)
                }
            }
            .animation(Motion.fade, value: studio.job == nil)

            block("Opening line", "On screen and spoken before the beat drops.") {
                TextField("how to make beats like\u{2026}", text: Binding(
                    get: { studio.intro.str("intro_text") ?? "" },
                    set: { studio.intro = studio.hookEdit(studio.intro, $0) }))
                    .textFieldStyle(.plain)
                    .font(Theme.font(18, .semibold)).foregroundStyle(Theme.ink)
                    .focused($typingHook)
                    .padding(.horizontal, 14).frame(height: 46)
                    .background(Theme.field)
                    .overlay(Rectangle().strokeBorder(typingHook ? Theme.pink : .clear, lineWidth: 1.5))
            }

            block("Scenes", "Click one to see it. Untick it to leave it out.") {
                VStack(spacing: 4) {
                    ForEach(Array(studio.scenes.enumerated()), id: \.element.id) { i, item in
                        let on = item.d.flag("skip") != true
                        let n = studio.scenes[...i].filter { $0.d.flag("skip") != true }.count
                        QuickSceneRow(item: item, n: on ? n : nil)
                    }
                }
                .opacity(studio.replanning ? 0.45 : 1)
                .disabled(studio.replanning)
            }

            block("Colour") {
                AccentPicker(hex: Binding(get: { studio.top.str("accent") }, set: { v in
                    if let v, v.lowercased() != VideoLook.defaultAccent { studio.top["accent"] = .string(v) } else { studio.top.removeValue(forKey: "accent") }
                }), size: 28)
            }

            partOfTheSong

            VStack(alignment: .leading, spacing: 16) {
                Rectangle().fill(Theme.hair).frame(height: 1)
                HStack(spacing: 22) {
                    Button("More options") { withAnimation(Motion.snappy) { studio.simple = false } }
                        .buttonStyle(.text).font(Theme.font(13, .medium))
                        .help("Every setting: each scene's sounds and picture, the voice and its effects, overlays, timing")
                    Button("Other projects") { studio.closeProject() }
                        .buttonStyle(.quiet).font(Theme.font(13, .medium))
                }
            }
        }
    }

    @ViewBuilder private var partOfTheSong: some View {
        let s = studio.section
        let picked = s != nil && studio.info?.suggested_section.map { $0.count == 2 && Int($0[0].rounded()) == s!.0 && Int($0[1].rounded()) == s!.1 } == true
        block("Part of the song", "The scenes come from these bars." + (picked ? " Flipbook picked the drop." : "")) {
            HStack(spacing: 14) {
                if let s {
                    Text("Bars \(s.0 + 1)\u{2013}\(s.1)").font(Theme.font(15, .semibold)).monospacedDigit().foregroundStyle(Theme.ink)
                    if let spb = studio.info?.sec_per_bar {
                        Text("\(Int((Double(s.1 - s.0) * spb).rounded())) s").font(Theme.font(13)).monospacedDigit().foregroundStyle(Theme.muted)
                    }
                }
                Button("Change\u{2026}") { Task { await studio.changeSection() } }
                    .buttonStyle(FlatButtonStyle())
                    .disabled(studio.info == nil || studio.busy || studio.replanning)
                if studio.replanning {
                    ProgressView().controlSize(.small)
                    Text("Planning the scenes\u{2026}").font(Theme.font(12.5)).foregroundStyle(Theme.muted)
                }
            }
        }
    }

    private func block<C: View>(_ title: String, _ note: String? = nil, @ViewBuilder _ content: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(Theme.font(15, .semibold)).foregroundStyle(Theme.ink)
                if let note { Text(note).font(Theme.font(12.5)).foregroundStyle(Theme.muted) }
            }
            content()
        }
    }
}

/// the simple screen's top bar: back to your projects, the project, and every setting
struct QuickBar: View {
    @Environment(Studio.self) private var studio

    var body: some View {
        HStack(spacing: 2) {
            Button { studio.closeProject() } label: {
                HStack(spacing: 7) {
                    FlipbookMark(size: 13)
                    Text("Projects")
                }
            }
            .buttonStyle(BarButtonStyle())
            .help("Back to your projects (\u{21E7}\u{2318}W)")
            Text("/").font(Theme.font(13)).foregroundStyle(Color(white: 0.8)).padding(.trailing, 6)
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(studio.planURL == nil ? (studio.info?.name ?? studio.title) : studio.title)
                    .font(Theme.font(13, .semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                if studio.dirty {
                    Text("Edited").font(Theme.font(11, .medium)).foregroundStyle(Theme.faint).transition(.opacity)
                }
            }
            .animation(Motion.fade, value: studio.dirty)
            Spacer(minLength: 16)
            Button { withAnimation(Motion.snappy) { studio.simple = false } } label: {
                Label("More options", systemImage: "slider.horizontal.3")
            }
            .buttonStyle(BarButtonStyle())
            .help("Every setting, scene by scene")
        }
        .padding(.leading, 80).padding(.trailing, 12)                // the traffic lights sit on the left
        .frame(height: Chrome.barHeight)
        .background { WindowDragArea() }
        .overlay(alignment: .bottom) { Rectangle().fill(Theme.hair).frame(height: 1) }
    }
}

/// Make my video: big and pink; while it renders, how far along it is
struct MakeButton: View {
    @Environment(Studio.self) private var studio

    var body: some View {
        let rendering = studio.busy && studio.job?.kind == .render
        let none = !studio.scenes.contains { $0.d.flag("skip") != true }
        Button { renderVideo(studio) } label: {
            HStack(spacing: 9) {
                if rendering {
                    Text("Making your video\u{2026}" + (studio.job?.progress.map { " \(Int($0 * 100))%" } ?? ""))
                        .monospacedDigit()
                } else {
                    Text("Make my video")
                    Image(systemName: "arrow.right").font(.system(size: 13, weight: .bold))
                }
            }
        }
        .buttonStyle(BigPinkButtonStyle())
        .disabled(studio.busy || studio.replanning || none)
        .help(studio.chosenVideoURL.map { "Saves the video to \(($0.path as NSString).abbreviatingWithTildeInPath) (\u{2318}R)" }
              ?? "Makes the whole video. The first time, you choose where it's saved. (\u{2318}R)")
    }
}

struct BigPinkButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { Look(configuration: configuration) }

    private struct Look: View {
        let configuration: ButtonStyleConfiguration
        @Environment(\.isEnabled) private var enabled
        @State private var hover = false

        var body: some View {
            configuration.label
                .font(Theme.font(15, .semibold))
                .foregroundStyle(.white)
                .padding(.horizontal, 22).frame(height: 44)
                .background {
                    Rectangle().fill(!enabled ? Theme.faint : configuration.isPressed ? Theme.pinkDeep
                                     : hover ? Color(red: 1, green: 0.27, blue: 0.5) : Theme.pink)
                }
                .scaleEffect(configuration.isPressed ? 0.98 : 1)
                .contentShape(Rectangle())
                .onHover { h in withAnimation(Motion.quick) { hover = h } }
                .animation(Motion.quick, value: configuration.isPressed)
        }
    }
}

/// a scene on the simple screen: a tick (in the video or left out), its number, its title to edit,
/// what it shows. Click it to see it in the preview.
struct QuickSceneRow: View {
    @Environment(Studio.self) private var studio
    let item: SceneItem
    /// its number in the video; nil when it's left out
    let n: Int?
    @State private var hover = false
    @FocusState private var typing: Bool

    var body: some View {
        let on = n != nil
        let selected = on && studio.pane == .scene(item.id)
        HStack(spacing: 12) {
            Button {
                withAnimation(Motion.fade) {
                    studio.setIncluded(item.id, !on)
                    if !on { studio.pane = .scene(item.id) } else if selected { studio.pane = .intro }
                }
            } label: {
                ZStack {
                    Rectangle().fill(on ? Theme.pink : Color.white)
                    Rectangle().strokeBorder(on ? Theme.pink : Color(white: 0.75), lineWidth: 1.5)
                    if on { Image(systemName: "checkmark").font(.system(size: 10, weight: .heavy)).foregroundStyle(.white) }
                }
                .frame(width: 18, height: 18)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .help(on ? "Leave this scene out" : "Put this scene back")
            .accessibilityLabel(on ? "In the video" : "Left out")
            Text(n.map(String.init) ?? "")
                .font(Theme.font(12, .semibold)).monospacedDigit()
                .foregroundStyle(Theme.pink)
                .frame(width: 18, alignment: .trailing)
            TextField("untitled", text: title)
                .textFieldStyle(.plain)
                .font(Theme.font(14, .medium))
                .foregroundStyle(on ? Theme.ink : Theme.faint)
                .strikethrough(!on, color: Theme.faint)
                .focused($typing)
                .disabled(!on)
            Spacer(minLength: 8)
            Text(kindNames[item.d.str("kind") ?? ""] ?? "").font(Theme.font(12)).foregroundStyle(Theme.muted)
        }
        .padding(.horizontal, 12).frame(height: 42)
        .background(selected ? Color.white : hover && on ? Theme.hover : Theme.field)
        .overlay(Rectangle().strokeBorder(selected ? Theme.ink : .clear, lineWidth: 1.5))
        .contentShape(Rectangle())
        .onTapGesture { if on { withAnimation(Motion.snappy) { studio.pane = .scene(item.id) } } }
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
        .onChange(of: typing) { _, t in if t { withAnimation(Motion.snappy) { studio.pane = .scene(item.id) } } }
    }

    /// the title on one line (a title can break onto two in the video)
    private var title: Binding<String> {
        let d = studio.scene(item.id)
        return Binding(get: { (d.wrappedValue.str("title") ?? "").replacingOccurrences(of: "\n", with: " ") },
                       set: { v in
                           let shown = (d.wrappedValue.str("title") ?? "").replacingOccurrences(of: "\n", with: " ")
                           if v != shown { d.wrappedValue["title"] = .string(v) }
                       })
    }
}
