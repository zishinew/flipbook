import AppKit
import SwiftUI

/// The window's own chrome: no system title bar, toolbar or floating sidebar. Three flat columns
/// (scenes on light grey, the editor on white, the preview on light grey) split by hairlines, and
/// one bar across the top with the actions.
enum Chrome {
    /// the bar is as tall as the hidden title bar's traffic lights need, so its words line up with them
    static let barHeight: CGFloat = 34
}

struct Workspace: View {
    @Environment(Studio.self) private var studio
    @AppStorage("showPreview") private var showPreview = true
    @AppStorage("sidebarWidth") private var sidebarWidth: Double = 264
    @AppStorage("previewWidth") private var previewWidth: Double = 300
    @State private var guide = GuideModel.shared

    var body: some View {
        HStack(spacing: 0) {
            Sidebar().frame(width: sidebarWidth)
                .tourAnchor("sidebar")
            ResizeHandle(width: $sidebarWidth, range: 220...400)
            VStack(spacing: 0) {
                TopBar(showPreview: $showPreview)
                HStack(spacing: 0) {
                    DetailView()
                        .safeAreaInset(edge: .bottom, spacing: 0) { BottomBar() }
                        .tourAnchor("editor")
                    if showPreview {
                        HStack(spacing: 0) {
                            ResizeHandle(width: $previewWidth, range: 240...520, fromRight: true)
                            PreviewPane().frame(width: previewWidth)
                                .tourAnchor("preview")
                        }
                        .transition(.move(edge: .trailing).combined(with: .opacity))
                    }
                }
            }
            .background(Color.white)
        }
        .ignoresSafeArea(.container, edges: .top)
        .overlayPreferenceValue(TourAnchorKey.self) { anchors in
            if guide.touring {
                GeometryReader { g in
                    EditorTour(rects: anchors.mapValues { g[$0] }, size: g.size)
                }
                .ignoresSafeArea()
                .transition(.opacity)
            }
        }
        // Part of the song: the picker over the editor, then the scenes planned again
        .sheet(isPresented: Binding(get: { studio.repicking != nil }, set: { if !$0 { studio.chooseSection(nil) } })) {
            if let info = studio.repicking {
                SectionPicker(info: info, name: info.name, section: studio.section)
                    .frame(minWidth: 860, idealWidth: 1040, minHeight: 560, idealHeight: 660)
            }
        }
        // the first time a project opens, once it has settled in: the tour
        .task(id: studio.opening == nil) {
            guard studio.opening == nil else { return }
            try? await Task.sleep(for: .milliseconds(700))
            if !Task.isCancelled { guide.offerTour() }
        }
    }
}

// MARK: the top bar

struct TopBar: View {
    @Environment(Studio.self) private var studio
    @Binding var showPreview: Bool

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
            Text("/").font(Theme.font(13)).foregroundStyle(Color(white: 0.8))
                .padding(.trailing, 6)
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(studio.title).font(Theme.font(13, .semibold)).foregroundStyle(Theme.ink).lineLimit(1)
                if studio.dirty {
                    Text("Edited").font(Theme.font(11, .medium)).foregroundStyle(Theme.faint)
                        .transition(.opacity)
                }
            }
            .animation(Motion.fade, value: studio.dirty)
            Spacer(minLength: 16)
            HStack(spacing: 2) {
                Button { studio.listenNow() } label: { Label("Listen", systemImage: "headphones") }
                    .buttonStyle(BarButtonStyle())
                    .disabled(studio.busy)
                    .help("Hear the whole soundtrack from the selected scene (⌘L)")
                Button { withAnimation(Motion.snappy) { showPreview.toggle() } } label: {
                    Label(showPreview ? "Hide preview" : "Show preview", systemImage: "sidebar.right")
                        .labelStyle(.iconOnly)
                }
                .buttonStyle(BarButtonStyle(on: showPreview))
                .help(showPreview ? "Hide the preview (⌥⌘P)" : "Show the preview: the scene as it looks, to play with sound (⌥⌘P)")
                Button(studio.busy && studio.job?.kind == .render ? "Making\u{2026}" : "Make my video") { renderVideo(studio) }
                    .buttonStyle(PinkButtonStyle(compact: true))
                    .disabled(studio.busy)
                    .help(studio.chosenVideoURL.map { "Render the whole video to \(($0.path as NSString).abbreviatingWithTildeInPath). Saves the plan first. Right-click to render somewhere else. (⌘R)" }
                          ?? "Render the whole video. The first time, you choose where it goes. Saves the plan first. (⌘R)")
                    .contextMenu {
                        Button("Make Video As\u{2026}") { renderVideo(studio, choosing: true) }
                        if let v = studio.chosenVideoURL, FileManager.default.fileExists(atPath: v.path) {
                            Button("Show the Video in Finder") { NSWorkspace.shared.activateFileViewerSelecting([v]) }
                        }
                    }
                    .padding(.leading, 10)
            }
            .tourAnchor("actions")
        }
        .padding(.leading, 12).padding(.trailing, 12)
        .frame(height: Chrome.barHeight)
        .background { WindowDragArea() }
        .overlay(alignment: .bottom) { Rectangle().fill(Theme.hair).frame(height: 1) }
    }
}

/// a bar action: icon and words in ink, a grey square under the pointer (`on`: pink, for a toggle that's on)
struct BarButtonStyle: ButtonStyle {
    var on = false

    func makeBody(configuration: Configuration) -> some View { Look(configuration: configuration, on: on) }

    private struct Look: View {
        let configuration: ButtonStyleConfiguration
        let on: Bool
        @State private var hover = false
        @Environment(\.isEnabled) private var enabled

        var body: some View {
            configuration.label
                .labelStyle(BarLabelStyle())
                .font(Theme.font(12.5, .medium))
                .foregroundStyle(!enabled ? Theme.faint : on ? Theme.pink : Theme.ink.opacity(0.8))
                .padding(.horizontal, 9).frame(height: 26)
                .background { Rectangle().fill(configuration.isPressed ? Color(white: 0.9) : hover && enabled ? Theme.field : Color.white.opacity(0.001)) }
                .contentShape(Rectangle())
                .onHover { h in withAnimation(Motion.quick) { hover = h } }
                .animation(Motion.quick, value: configuration.isPressed)
                .animation(Motion.quick, value: on)
        }
    }
}

struct BarLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 7) {
            configuration.icon.font(.system(size: 13, weight: .regular))
            configuration.title
        }
    }
}

// MARK: column edges

/// the hairline between two columns; drag it to resize the column (`fromRight`: the column is on its right)
struct ResizeHandle: View {
    @Binding var width: Double
    let range: ClosedRange<Double>
    var fromRight = false
    @State private var start: Double?
    @State private var hover = false

    var body: some View {
        Rectangle()
            .fill(start != nil ? Theme.pink : hover ? Color(white: 0.78) : Theme.hair)
            .frame(width: 1)
            .overlay {
                Color.white.opacity(0.001)
                    .frame(width: 9)
                    .contentShape(Rectangle())
                    .onHover { h in
                        withAnimation(Motion.quick) { hover = h }
                        if h { NSCursor.resizeLeftRight.push() } else { NSCursor.pop() }
                    }
                    .gesture(DragGesture(minimumDistance: 1, coordinateSpace: .global)
                        .onChanged { v in
                            if start == nil { start = width }
                            let d = Double(v.translation.width) * (fromRight ? -1 : 1)
                            width = min(range.upperBound, max(range.lowerBound, (start ?? width) + d))
                        }
                        .onEnded { _ in start = nil })
            }
            .zIndex(1)
            .animation(Motion.quick, value: start != nil)
    }
}

// MARK: window plumbing

/// an empty patch of the window that moves it when dragged (and zooms it on a double-click, as the
/// title bar would)
struct WindowDragArea: NSViewRepresentable {
    final class DragView: NSView {
        override var mouseDownCanMoveWindow: Bool { true }

        override func mouseDown(with e: NSEvent) {
            guard let w = window else { return }
            if e.clickCount == 2 {
                switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") {
                case "Minimize": w.performMiniaturize(nil)
                case "None": break
                default: w.performZoom(nil)
                }
            } else {
                w.performDrag(with: e)
            }
        }
    }

    func makeNSView(context: Context) -> NSView { DragView() }
    func updateNSView(_ v: NSView, context: Context) {}
}

/// hands back the window a view is in
struct WindowReader: NSViewRepresentable {
    let found: (NSWindow?) -> Void

    func makeNSView(context: Context) -> NSView {
        let v = NSView()
        DispatchQueue.main.async { found(v.window) }
        return v
    }

    func updateNSView(_ v: NSView, context: Context) {
        DispatchQueue.main.async { if v.window != nil { found(v.window) } }
    }
}

/// the traffic lights, centred in the top bar: an empty toolbar gives the title bar the bar's height,
/// and a transparent title bar lets the app's own bar show through it
func fitChrome(_ w: NSWindow) {
    guard w.toolbar == nil else { return }
    let t = NSToolbar(identifier: "fltut.chrome")
    t.displayMode = .iconOnly
    t.allowsUserCustomization = false
    w.toolbar = t
    w.toolbarStyle = .unified
    w.titleVisibility = .hidden
    w.titlebarAppearsTransparent = true
    w.titlebarSeparatorStyle = .none
    w.styleMask.insert(.fullSizeContentView)
}
