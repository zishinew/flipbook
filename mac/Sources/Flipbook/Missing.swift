import AppKit
import SwiftUI

/// a file the plan points at that isn't there any more (moved, renamed or deleted)
struct MissingFile: Hashable {
    let what: String        // "The voice line", "An overlay in “drums”"
    let path: String
    let pane: Pane
}

extension Studio {
    /// every file the video needs that can't be found; the editor marks them, and Make my video asks first
    var missingFiles: [MissingFile] {
        let fm = FileManager.default
        var out: [MissingFile] = []
        if let v = intro.str("intro_voice"), !v.isEmpty, !fm.fileExists(atPath: v) {
            out.append(MissingFile(what: "The voice line", path: v, pane: .intro))
        }
        func overlays(_ d: Dict, _ key: String, _ name: String, _ pane: Pane) {
            for o in d[key]?.array ?? [] {
                let src = o.object?.str("src") ?? o.string ?? ""
                guard !src.isEmpty, OverlayPreset.named(src) == nil, !fm.fileExists(atPath: src) else { continue }
                out.append(MissingFile(what: "An overlay in \(name)", path: src, pane: pane))
            }
        }
        overlays(intro, "intro_overlays", "the intro", .intro)
        for s in scenes where s.d.flag("skip") != true {
            let t = (s.d.str("title") ?? "a scene").replacingOccurrences(of: "\n", with: " ")
            overlays(s.d, "overlays", "\u{201C}\(t)\u{201D}", .scene(s.id))
        }
        return out
    }

    func missing(in pane: Pane) -> Bool { missingFiles.contains { $0.pane == pane } }

    /// go to where it's chosen: its scene (or the intro) on the tab that holds it
    func show(_ m: MissingFile) {
        if m.pane == .intro {
            UserDefaults.standard.set((m.what == "The voice line" ? IntroTab.voice : .extras).rawValue, forKey: "introTab.v2")
        } else {
            UserDefaults.standard.set(SceneTab.extras.rawValue, forKey: "sceneTab.v2")
        }
        withAnimation(Motion.snappy) { pane = m.pane }
    }

    /// before a render: missing files get a say (the intro would be silent, an overlay blank)
    @MainActor
    func confirmMissing() -> Bool {
        let m = missingFiles
        guard let first = m.first else { return true }
        let a = NSAlert()
        a.alertStyle = .warning
        a.messageText = m.count == 1 ? "\(first.what) can\u{2019}t be found." : "\(m.count) files can\u{2019}t be found."
        let names = m.prefix(3).map { "\u{2022} \(($0.path as NSString).lastPathComponent)" }.joined(separator: "\n")
        a.informativeText = "\(names)\n\nThey were moved or deleted, so the video would play without them."
        a.addButton(withTitle: "Show Me")
        a.addButton(withTitle: "Make It Anyway")
        a.addButton(withTitle: "Cancel")
        switch a.runModal() {
        case .alertFirstButtonReturn:
            show(first)
            return false
        case .alertSecondButtonReturn: return true
        default: return false
        }
    }
}

/// says a file the plan uses is gone, with the way to fix it
struct MissingNote: View {
    let text: String
    var fix: String = "Choose it again…"
    let action: () -> Void

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 11)).foregroundStyle(Theme.pinkDeep)
            VStack(alignment: .leading, spacing: 4) {
                Text(text).font(Theme.font(12)).foregroundStyle(Theme.pinkDeep).fixedSize(horizontal: false, vertical: true)
                Button(fix, action: action).buttonStyle(.text).font(Theme.font(12, .semibold))
            }
            .frame(maxWidth: 440, alignment: .leading)
        }
    }
}

/// what went wrong, in words a person can act on: Python's errors arrive as their last line
/// ("FileNotFoundError: [Errno 2] No such file or directory: '/…/x.wav'"), which mean little to anyone
func plainError(_ e: String) -> String {
    let line = e.split(separator: "\n").last.map { String($0).trimmingCharacters(in: .whitespaces) } ?? e
    let low = line.lowercased()
    if low.contains("no space left") { return "Your disk is full. Free some space and try again." }
    if low.contains("no such file") || low.contains("not found") || low.contains("filenotfound") {
        if let q = line.range(of: "'", options: .backwards), let p = line[..<q.lowerBound].range(of: "'", options: .backwards) {
            return "Can\u{2019}t find \((String(line[p.upperBound..<q.lowerBound]) as NSString).lastPathComponent). It was moved or deleted."
        }
        return "A file it needs can\u{2019}t be found. It was moved or deleted."
    }
    if low.contains("permission denied") || low.contains("operation not permitted") {
        return "Flipbook isn\u{2019}t allowed to use that folder. Choose another place to save."
    }
    if low.contains("memory") { return "Ran out of memory. Close other apps and try again." }
    if low.contains("ffmpeg") { return "Couldn\u{2019}t write the video file. Try again." }
    // "ValueError: the part of the song is empty" → "The part of the song is empty."
    var msg = line
    if let r = msg.range(of: #"^[A-Za-z_.]*(Error|Exception)\w*: "#, options: .regularExpression) { msg.removeSubrange(r) }
    if msg.isEmpty || msg.count > 160 || msg.contains("Traceback") || msg.contains("File \"") {
        return "Something went wrong. Copy the details to report it."
    }
    return msg.prefix(1).uppercased() + msg.dropFirst()
}
