import AppKit
import SwiftUI

@main
struct FlipbookApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var studio = Studio.shared
    @AppStorage("showPreview") private var showPreview = true

    init() {
        Self.adoptOldSettings()
        Theme.registerFonts()
        signal(SIGPIPE, SIG_IGN)            // a helper process that quit mustn't take the app with it
        // always open on a fresh window, never one macOS remembered as closed
        UserDefaults.standard.register(defaults: ["NSQuitAlwaysKeepsWindows": false])
    }

    /// the app used to be "FLP Tutorial Maker" (com.yearofziova.flptutorialmaker): on Flipbook's first
    /// launch, bring its settings over (the last plan, column widths, open tabs, window size)
    private static func adoptOldSettings() {
        let d = UserDefaults.standard
        guard !d.bool(forKey: "adoptedOldSettings") else { return }
        d.set(true, forKey: "adoptedOldSettings")
        guard let old = d.persistentDomain(forName: "com.yearofziova.flptutorialmaker") else { return }
        for (k, v) in old where d.object(forKey: k) == nil { d.set(v, forKey: k) }
    }

    var body: some Scene {
        WindowGroup("Flipbook", id: "main") {
            ContentView()
                .environment(studio)
                .frame(minWidth: 960, minHeight: 620)
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1440, height: 900)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("New from FL Project…") { newFromProjectPanel(studio) }.keyboardShortcut("n")
                Button("Open…") { openPlanPanel(studio) }.keyboardShortcut("o")
            }
            CommandGroup(replacing: .saveItem) {
                Button("Save") { savePlan(studio) }.keyboardShortcut("s").disabled(!studio.hasPlan)
                Button("Save As…") { savePlan(studio, as: true) }.keyboardShortcut("s", modifiers: [.command, .shift])
                    .disabled(!studio.hasPlan)
            }
            CommandMenu("Scene") {
                Button("Add Playlist Scene") { studio.add(kind: "playlist") }.disabled(!studio.hasPlan)
                Button("Add Piano Roll Scene") { studio.add(kind: "pianoroll") }.disabled(!studio.hasPlan)
                Button("Add Sample Scene") { studio.add(kind: "waveform") }.disabled(!studio.hasPlan)
                Divider()
                Button("Duplicate") { if let id = studio.selectedSceneID { studio.duplicate(id) } }
                    .keyboardShortcut("d").disabled(studio.selectedSceneID == nil)
                Button("Move Up") { if let id = studio.selectedSceneID { studio.move(id, by: -1) } }
                    .keyboardShortcut(.upArrow, modifiers: [.command, .option]).disabled(studio.selectedSceneID == nil)
                Button("Move Down") { if let id = studio.selectedSceneID { studio.move(id, by: 1) } }
                    .keyboardShortcut(.downArrow, modifiers: [.command, .option]).disabled(studio.selectedSceneID == nil)
            }
            CommandMenu("Video") {
                Button("Listen") { studio.listenNow() }.keyboardShortcut("l").disabled(!studio.hasPlan || studio.busy)
                Button("Preview Scene") { if let id = studio.selectedSceneID { studio.previewScene(id) } }
                    .keyboardShortcut("p", modifiers: [.command, .shift])
                    .disabled(studio.selectedSceneID == nil || studio.busy)
                Button(showPreview ? "Hide Preview" : "Show Preview") { withAnimation(Motion.snappy) { showPreview.toggle() } }
                    .keyboardShortcut("p", modifiers: [.command, .option]).disabled(!studio.hasPlan)
                Button("Render Video") { studio.render() }.keyboardShortcut("r").disabled(!studio.hasPlan || studio.busy)
                Divider()
                Button("Stop") { studio.stopJob() }.keyboardShortcut(".").disabled(!studio.busy)
            }
        }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var opened = false

    func application(_ application: NSApplication, open urls: [URL]) {
        guard let u = urls.first else { return }
        opened = true
        Studio.shared.open(u)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        NSApp.activate(ignoringOtherApps: true)
        let studio = Studio.shared
        if let arg = CommandLine.arguments.dropFirst().first(where: { ["json", "flp"].contains(($0 as NSString).pathExtension.lowercased()) }) {
            studio.open(URL(fileURLWithPath: arg))
        } else if !opened, !studio.hasPlan, let last = UserDefaults.standard.string(forKey: "lastPlan"),
                  FileManager.default.fileExists(atPath: last) {
            studio.open(URL(fileURLWithPath: last))
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }

    func applicationShouldSaveApplicationState(_ app: NSApplication) -> Bool { false }
    func applicationShouldRestoreApplicationState(_ app: NSApplication) -> Bool { false }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        let studio = Studio.shared
        if studio.busy {
            let a = NSAlert()
            a.messageText = "A render is still running."
            a.informativeText = "Quitting stops it."
            a.addButton(withTitle: "Keep Going")
            a.addButton(withTitle: "Stop and Quit")
            if a.runModal() == .alertFirstButtonReturn { return .terminateCancel }
            studio.stopJob()
        }
        if studio.dirty {
            let a = NSAlert()
            a.messageText = "Save the changes to \u{201C}\(studio.title)\u{201D}?"
            a.addButton(withTitle: "Save")
            a.addButton(withTitle: "Don't Save")
            a.addButton(withTitle: "Cancel")
            switch a.runModal() {
            case .alertFirstButtonReturn: return savePlan(studio) ? .terminateNow : .terminateCancel
            case .alertSecondButtonReturn: return .terminateNow
            default: return .terminateCancel
            }
        }
        return .terminateNow
    }
}
