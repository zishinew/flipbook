import AppKit
import SwiftUI

/// the plan at one moment: what Undo goes back to
struct Snapshot: Equatable {
    var top: Dict
    var intro: Dict
    var scenes: [SceneItem]
}

struct History {
    var undo: [Snapshot] = []
    var redo: [Snapshot] = []
    /// the plan after the last edit counted
    var last: Snapshot?
    var lastEdit = Date.distantPast
    var restoring = false
}

extension Studio {
    private var now: Snapshot { Snapshot(top: top, intro: intro, scenes: scenes) }

    /// a new plan: nothing to undo
    func startHistory() {
        history = History(last: now)
        undoCount = 0
        redoCount = 0
    }

    /// after every change to the plan: the state before it becomes an undo step, unless it's part of
    /// the same burst (a slider dragged, a word typed: under a second apart)
    func noteEdit() {
        guard !history.restoring, let last = history.last else { return }
        let cur = now
        guard cur != last else { return }
        if Date().timeIntervalSince(history.lastEdit) > 0.9 {
            history.undo.append(last)
            if history.undo.count > 200 { history.undo.removeFirst() }
        }
        history.redo.removeAll()
        history.last = cur
        history.lastEdit = Date()
        if undoCount != history.undo.count { undoCount = history.undo.count }
        if redoCount != 0 { redoCount = 0 }
    }

    @MainActor
    func undo() {
        NSApp.keyWindow?.makeFirstResponder(nil)        // (a field being typed in commits first, then shows the change)
        guard let prev = history.undo.popLast() else { return }
        history.redo.append(now)
        restore(prev)
    }

    @MainActor
    func redo() {
        NSApp.keyWindow?.makeFirstResponder(nil)
        guard let next = history.redo.popLast() else { return }
        history.undo.append(now)
        restore(next)
    }

    @MainActor
    private func restore(_ s: Snapshot) {
        history.restoring = true
        withAnimation(Motion.snappy) {
            top = s.top
            intro = s.intro
            scenes = s.scenes
            if case .scene(let id)? = pane, !scenes.contains(where: { $0.id == id }) { pane = .intro }
        }
        history.restoring = false
        history.last = s
        history.lastEdit = .distantPast                 // (the next edit is a step of its own)
        undoCount = history.undo.count
        redoCount = history.redo.count
    }
}
