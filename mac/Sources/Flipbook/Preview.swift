import AppKit
import SwiftUI

/// A still of the scene being edited, redrawn as you edit it. A `fltut stills` process stays
/// running with the project and its audio loaded, so an edit comes back in a fraction of a second;
/// one picture is asked for at a time and only the newest edit waits behind it. The play button's
/// clips are made there too, from what's already loaded.
@MainActor @Observable
final class Stills {
    static let shared = Stills()

    var image: NSImage?
    var path: String?
    /// what the picture shows: "intro" or a scene's id
    var shown: String?
    var at: Double?
    var end: Double = 0
    var barSec: Double = 0
    var busy = false
    var error: String?
    /// where you scrubbed to, per scene ("intro" or its id); none: a moment where everything's in
    var chosen: [String: Double] = [:]
    /// the overlays of what the picture shows: where each sits and whether it's up
    var boxes: [OverlayBox] = []
    /// the reactions up in it, and where each sits
    var reactions: [ReactionBox] = []
    /// each overlay's height over its width (fractions of the frame), by its src, once a picture has shown it
    var ratios: [String: Double] = [:]
    /// the overlay picked in each scene's list ("intro" or its id), for its box on the picture
    var picked: [String: Int] = [:]

    @ObservationIgnored private var proc: Process?
    @ObservationIgnored private var input: FileHandle?
    @ObservationIgnored private var waiting = false
    @ObservationIgnored private var queued: (target: String, payload: Dict)?
    @ObservationIgnored private var last: (target: String, payload: Dict)?
    @ObservationIgnored private var sent: [Int: String] = [:]
    @ObservationIgnored private var sentOverlays: [Int: [String]] = [:]
    @ObservationIgnored private var nextID = 1
    @ObservationIgnored private var buf = Data()
    /// goes up when the preview is reset, so a stopped process's last words are ignored
    @ObservationIgnored private var generation = 0
    /// the last picture of each scene ("intro" or its id), so going back to one shows it at once
    /// (and asks for nothing when nothing changed)
    @ObservationIgnored private var shots: [String: Shot] = [:]
    @ObservationIgnored private var sentKey: [Int: String] = [:]

    private struct Shot {
        let key: String
        let image: NSImage
        let path: String
        let at: Double?
        let end: Double
        let barSec: Double
        let boxes: [OverlayBox]
        let reactions: [ReactionBox]
    }

    /// a clip for the play button: the one waiting its turn, and the one being made
    @ObservationIgnored private var clipQueued: Clip?
    @ObservationIgnored private var clipSent: Clip?

    private final class Clip {
        let request: Dict
        /// made ahead in the background: it gives way to anything asked for (see `want`)
        var quiet: Bool
        let progress: (Double, Double?) -> Void
        let stream: ((ClipStream) -> Void)?
        let done: (String?) -> Void
        var id = 0
        var stopped = false
        init(_ request: Dict, _ quiet: Bool, _ progress: @escaping (Double, Double?) -> Void, _ stream: ((ClipStream) -> Void)?,
             _ done: @escaping (String?) -> Void) {
            self.request = request
            self.quiet = quiet
            self.progress = progress
            self.stream = stream
            self.done = done
        }
    }

    /// a clip that plays while it's made ("stream": true): its soundtrack, then each part as it's done
    enum ClipStream {
        case audio(URL, frames: Int, fps: Int, parts: Int)
        case part(Int, URL, f0: Int, f1: Int)
    }

    /// stop drawing and forget everything (the project closed, or another one is opening)
    func reset() {
        generation += 1
        proc?.terminate()
        proc = nil
        for c in [clipSent, clipQueued].compactMap({ $0 }) { c.done("Stopped.") }
        clipSent = nil
        clipQueued = nil
        input = nil
        waiting = false
        queued = nil
        last = nil
        sent = [:]
        sentOverlays = [:]
        shots = [:]
        sentKey = [:]
        buf = Data()
        image = nil
        path = nil
        shown = nil
        at = nil
        busy = false
        error = nil
        chosen = [:]
        boxes = []
        reactions = []
        picked = [:]
    }

    /// draw this (the newest ask replaces any still waiting)
    func show(_ target: String, _ payload: Dict) {
        last = (target, payload)
        if let shot = shots[target] {
            apply(shot, target)                             // its last picture, right away
            if shot.key == key(target, payload) {           // and that's still what it looks like
                queued = nil
                pump()
                return
            }
        }
        queued = (target, payload)
        pump()
    }

    private func apply(_ s: Shot, _ target: String) {
        image = s.image
        path = s.path
        shown = target
        at = s.at
        end = s.end
        barSec = s.barSec
        boxes = s.boxes
        reactions = s.reactions
        error = nil
    }

    /// what a picture depends on: the request, the moment, and the FL project as it is on disk
    private func key(_ target: String, _ payload: Dict) -> String {
        var p = payload
        p["at"] = chosen[target].map { JSON.number($0) } ?? .null
        let project = payload["plan"]?.object?.str("project") ?? ""
        let mtime = ((try? FileManager.default.attributesOfItem(atPath: project))?[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
        let e = JSONEncoder()
        e.outputFormatting = .sortedKeys
        return "\(mtime)|" + String(decoding: (try? e.encode(JSON.object(p))) ?? Data(), as: UTF8.self)
    }

    /// the picture at another moment of the same scene
    func scrub(_ target: String, to t: Double?) {
        chosen[target] = t
        guard let last, last.target == target else { return }
        queued = last
        pump()
    }

    /// make a quick clip of `request` ({"plan", "out", "max_seconds", "stream", "workers"}): ahead of
    /// any still waiting, unless it's `quiet` (made ahead in the background): that one waits for the
    /// pictures and stops for any asked for after it ("Stopped."). `progress` gets how far it is and
    /// (streaming) how many frames it draws a second; `stream` its soundtrack and parts as they're
    /// done. `done` gets nil once it's all there, else what went wrong ("Stopped." after `stopClip`).
    /// Returns the clip, for `stopClip` and `want`.
    @discardableResult
    func clip(_ request: Dict, quiet: Bool = false, progress: @escaping (Double, Double?) -> Void,
              stream: ((ClipStream) -> Void)? = nil, done: @escaping (String?) -> Void) -> AnyObject {
        clipQueued?.done("Stopped.")
        let c = Clip(request, quiet, progress, stream, done)
        clipQueued = c
        pump()
        return c
    }

    /// stop the clip being made (or waiting): `which` (from `clip`), else whichever it is
    func stopClip(_ which: AnyObject? = nil) {
        if let c = clipQueued, which == nil || which === c {
            clipQueued = nil
            c.done("Stopped.")
        }
        if let c = clipSent, !c.stopped, which == nil || which === c {
            c.stopped = true
            if let p = proc, p.isRunning { kill(p.processIdentifier, SIGUSR1) }
        }
    }

    /// the quiet clip `which` is wanted now: it no longer gives way. false if it's stopping or gone
    func want(_ which: AnyObject) -> Bool {
        guard let c = which as? Clip, !c.stopped, c === clipSent || c === clipQueued else { return false }
        c.quiet = false
        pump()
        return true
    }

    private func pump() {
        // (one made ahead in the background gives way to anything asked for)
        if waiting, let c = clipSent, c.quiet, !c.stopped, queued != nil || clipQueued != nil {
            c.stopped = true
            if let p = proc, p.isRunning { kill(p.processIdentifier, SIGUSR1) }
        }
        if !waiting, let c = clipQueued, !(c.quiet && queued != nil) {
            clipQueued = nil
            guard start() else { c.done("The preview couldn't start."); return pump() }
            let id = nextID
            nextID += 1
            c.id = id
            guard let data = try? JSONEncoder().encode(JSON.object(["id": .number(Double(id)), "clip": .object(c.request)]))
            else { c.done("Couldn't send the clip."); return pump() }
            clipSent = c
            waiting = true
            busy = queued != nil
            do { try input?.write(contentsOf: data + Data([0x0A])) } catch { stopped() }
            return
        }
        guard !waiting, let q = queued else { busy = queued != nil || (waiting && clipSent == nil); return }
        queued = nil
        guard start() else {
            error = "The preview couldn't start."
            busy = false
            return
        }
        var r = q.payload
        let id = nextID
        nextID += 1
        r["id"] = .number(Double(id))
        r["at"] = chosen[q.target].map { JSON.number($0) } ?? .null
        sent[id] = q.target
        sentKey[id] = key(q.target, q.payload)
        let key = q.target == "intro" ? "intro_overlays" : "overlays"
        sentOverlays[id] = (q.payload["scene"]?.object?[key]?.array ?? []).map { $0.object?.str("src") ?? $0.string ?? "" }
        guard let data = try? JSONEncoder().encode(JSON.object(r)) else { return }
        waiting = true
        busy = true
        do { try input?.write(contentsOf: data + Data([0x0A])) } catch { stopped() }
    }

    private func start() -> Bool {
        if let p = proc, p.isRunning { return true }
        let p = Backend.process(["stills"])
        let inp = Pipe(), out = Pipe()
        p.standardInput = inp
        p.standardOutput = out
        p.standardError = FileHandle.nullDevice
        let gen = generation
        out.fileHandleForReading.readabilityHandler = { [weak self] h in
            let d = h.availableData
            guard !d.isEmpty else { return }
            Task { @MainActor in if self?.generation == gen { self?.received(d) } }
        }
        p.terminationHandler = { [weak self] _ in Task { @MainActor in if self?.generation == gen { self?.stopped() } } }
        do { try p.run() } catch { return false }
        proc = p
        input = inp.fileHandleForWriting
        buf = Data()
        return true
    }

    private struct Answer: Decodable {
        let id: Int?
        let path: String?
        let at: Double?
        let end: Double?
        let bar_sec: Double?
        let overlays: [OverlayBox]?
        let reactions: [ReactionBox]?
        let message: String?
        let p: Double?
        let rate: Double?
        let i: Int?
        let f0: Int?
        let f1: Int?
        let fps: Int?
        let frames: Int?
        let parts: Int?
    }

    private func received(_ d: Data) {
        buf.append(d)
        while let nl = buf.firstIndex(of: 0x0A) {
            let line = String(decoding: buf[buf.startIndex..<nl], as: UTF8.self)
            buf.removeSubrange(buf.startIndex...nl)
            for tag in ["@@still ", "@@error ", "@@clip ", "@@progress ", "@@audio ", "@@part "] where line.hasPrefix(tag) {
                guard let a = try? JSONDecoder().decode(Answer.self, from: Data(line.dropFirst(tag.count).utf8)) else { continue }
                if let c = clipSent, a.id == c.id {
                    if tag == "@@progress " {
                        if let p = a.p { c.progress(p, a.rate) }
                    } else if tag == "@@audio " {
                        if !c.stopped, let p = a.path, let f = a.frames, let r = a.fps, let n = a.parts {
                            c.stream?(.audio(URL(fileURLWithPath: p), frames: f, fps: r, parts: n))
                        }
                    } else if tag == "@@part " {
                        if !c.stopped, let i = a.i, let p = a.path, let f0 = a.f0, let f1 = a.f1 {
                            c.stream?(.part(i, URL(fileURLWithPath: p), f0: f0, f1: f1))
                        }
                    } else {
                        clipSent = nil
                        waiting = false
                        // (a Stop that came too late to stop it still counts)
                        if tag == "@@clip ", c.stopped, let p = a.path { try? FileManager.default.removeItem(atPath: p) }
                        c.done(tag == "@@clip " && !c.stopped ? nil : c.stopped ? "Stopped." : a.message ?? "Couldn't make the clip.")
                        pump()
                    }
                } else if tag == "@@still " || tag == "@@error " {
                    answered(a, ok: tag == "@@still ")
                }
            }
        }
    }

    private func answered(_ a: Answer, ok: Bool) {
        waiting = false
        let target = a.id.flatMap { sent.removeValue(forKey: $0) }
        let k = a.id.flatMap { sentKey.removeValue(forKey: $0) }
        if ok, let p = a.path, let data = try? Data(contentsOf: URL(fileURLWithPath: p)), let img = NSImage(data: data) {
            let shot = Shot(key: k ?? "", image: img, path: p, at: a.at, end: a.end ?? 0, barSec: a.bar_sec ?? 0, boxes: a.overlays ?? [],
                             reactions: a.reactions ?? [])
            if let target { shots[target] = shot }
            if let list = sentOverlays.removeValue(forKey: a.id ?? -1) {
                for b in shot.boxes where list.indices.contains(b.i) && b.w > 0 { ratios[list[b.i]] = b.h / b.w }
            }
            // (only if it's still what you're looking at: you may have moved on while it drew)
            if let target, target == last?.target {
                apply(shot, target)
                if target == "intro" { Recents.shared.offerCover(img, for: Studio.shared.planURL) }
            }
        } else if !ok {
            error = a.message.map(plainError) ?? "Couldn't draw this scene."
            shown = target
            sentOverlays.removeValue(forKey: a.id ?? -1)
        }
        pump()
    }

    private func stopped() {
        proc = nil
        input = nil
        if let c = clipSent {
            clipSent = nil
            waiting = false
            c.done(c.stopped ? "Stopped." : "The preview stopped. Press play to try again.")
        }
        if waiting {
            waiting = false
            error = "The preview stopped. It starts again on your next edit."
        }
        busy = false
    }
}

extension Studio {
    /// what the preview draws for a pane: the hook (with the first scene behind it) for the intro and
    /// the settings, else the scene on its own
    func stillRequest(for pane: Pane?) -> (target: String, payload: Dict)? {
        guard info != nil else { return nil }
        let included = scenes.filter { $0.d.flag("skip") != true }
        var target = "intro"
        var spec: Dict
        var intro = true
        switch pane {
        case .scene(let id)?:
            guard let item = scenes.first(where: { $0.id == id }) else { return nil }
            target = id.uuidString
            spec = item.d
            spec["audio"] = playing(id)                     // (a build-up's sounds under it too)
            spec.removeValue(forKey: "stack")
            intro = false
        default:
            guard let first = included.first ?? scenes.first else { return nil }
            spec = first.d
            for (k, v) in self.intro { spec[k] = v }
        }
        let last = target == "intro" ? included.count <= 1 : included.last.map { $0.id.uuidString == target } ?? false
        return (target, ["plan": .object(top), "scene": .object(spec), "intro": .bool(intro),
                         "last": .bool(last), "width": .number(640)])
    }
}

/// an overlay on the picture: its place in the list, its middle and size (fractions of the frame), and whether it's up
struct OverlayBox: Decodable, Hashable {
    let i: Int
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let on: Bool
}

/// a reaction up in the picture: its place in the scene's list, its middle and its box, tilt and all (fractions of the
/// frame), and its size (its longer side in px) as planned and as it's drawn
struct ReactionBox: Decodable, Hashable {
    let i: Int
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let px: Double?
    let size: Double?
}

// MARK: the pane

struct PreviewPane: View {
    @Environment(Studio.self) private var studio
    private let stills = Stills.shared

    var body: some View {
        let req = studio.stillRequest(for: studio.pane)
        let target = req?.target
        let current = target != nil && stills.shown == target
        VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .firstTextBaseline) {
                Text("PREVIEW").font(Theme.font(11, .semibold)).tracking(1.2).foregroundStyle(Theme.muted)
                Spacer()
                if stills.busy {
                    Text("Drawing…").font(Theme.font(11)).foregroundStyle(Theme.faint)
                        .transition(.opacity)
                }
            }
            .animation(Motion.fade, value: stills.busy)
            frame(current: current, target: target)
            if let target {
                controls(target, current: current)
                    .transition(.opacity)
            }
            if let e = stills.error, current, !clipShowing(target) {
                Text(e).font(Theme.font(11)).foregroundStyle(Theme.pinkDeep)
                    .fixedSize(horizontal: false, vertical: true)
                    .transition(.reveal)
            }
            Spacer(minLength: 0)
        }
        .padding(18)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Theme.rail)
        .animation(Motion.fade, value: current)
        .animation(Motion.fade, value: stills.error)
        // another scene, or an edit: the picture comes back (the clip is kept while it's still right)
        .onChange(of: target) { PanePlayer.shared.halt() }
        .onChange(of: req.map { JSON.object($0.payload) }) { if PanePlayer.shared.showing { PanePlayer.shared.halt() } }
        // waits a moment after each edit, so typing doesn't ask for a picture per key
        .task(id: req.map { [JSON.string($0.target), JSON.object($0.payload)] }) {
            guard let req else { return }
            try? await Task.sleep(for: .milliseconds(stills.shown == req.target ? 160 : 20))
            if Task.isCancelled { return }
            stills.show(req.target, req.payload)
            studio.warmLater()                             // (and its clip, made ahead for play)
        }
    }

    private func clipShowing(_ target: String?) -> Bool {
        let pp = PanePlayer.shared
        return target != nil && pp.showing && pp.target == target
    }

    private func frame(current: Bool, target: String?) -> some View {
        let clip = clipShowing(target)
        return ZStack {
            Color.white
            if let img = stills.image {
                Image(nsImage: img)
                    .resizable()
                    .interpolation(.high)
                    .aspectRatio(contentMode: .fit)
                    .id(stills.path)
                    .transition(.opacity)
            } else if studio.info == nil {
                Text("Waiting for the project…").font(Theme.font(12)).foregroundStyle(Theme.faint)
            }
            if clip {
                ClipView(player: PanePlayer.shared.player, stream: PanePlayer.shared.stream.layer,
                         streaming: PanePlayer.shared.streaming)
                    .transition(.opacity)
                    .onTapGesture { let pp = PanePlayer.shared; pp.playing ? pp.pause() : pp.play() }
            }
        }
        .aspectRatio(1080.0 / 1920.0, contentMode: .fit)
        .frame(maxWidth: .infinity)
        .opacity(clip || current || stills.image == nil ? 1 : 0.45)
        .overlay { if current, !clip, let t = stills.shown { OverlayHandles(target: t) } }
        .overlay(alignment: .top) { BusyLine(on: (stills.busy && !clip) || (target.flatMap(studio.makingPreview) != nil)) }
        .animation(Motion.fade, value: stills.path)
        .help(clip ? "Click to pause or play" : "What this looks like in the video. It redraws as you edit; press play to watch it with sound.")
    }

    /// play, then the line to move through it: the clip's while it's showing, else the picture's
    private func controls(_ target: String, current: Bool) -> some View {
        let pp = PanePlayer.shared
        let clip = clipShowing(target)
        let making = studio.makingPreview(target)
        return HStack(alignment: .top, spacing: 12) {
            PanePlayButton(target: target)
            VStack(alignment: .leading, spacing: 6) {
                if clip {
                    FlatSlider(value: Binding(get: { pp.time }, set: { pp.seek($0) }), range: 0...max(0.01, pp.duration),
                               onDrag: { pp.scrub($0) })
                    HStack(spacing: 8) {
                        Text(clock(pp.time)).font(Theme.font(11, .medium)).monospacedDigit().foregroundStyle(Theme.ink)
                        Spacer()
                        Text(clock(pp.duration)).font(Theme.font(11)).monospacedDigit().foregroundStyle(Theme.faint)
                        PaneMuteButton().padding(.vertical, -4)
                    }
                } else if let making {
                    ProgressView(value: making.progress ?? 0).progressViewStyle(.linear).tint(Theme.pink)
                        .padding(.vertical, 2)
                    Text(making.progress.map { "Making the preview… \(Int($0 * 100))%" } ?? "Making the preview…")
                        .font(Theme.font(11)).monospacedDigit().foregroundStyle(Theme.muted)
                } else if current, stills.end > 0, stills.error == nil {
                    scrubber(target)
                } else {
                    Text(target == "intro" ? "Play the intro into the drop" : "Play this scene")
                        .font(Theme.font(11)).foregroundStyle(Theme.muted)
                        .frame(height: 30)
                }
            }
            .padding(.top, clip || making != nil || (current && stills.end > 0) ? 2 : 0)
        }
        .animation(Motion.fade, value: clip)
        .animation(Motion.fade, value: making == nil)
    }

    @ViewBuilder
    private func scrubber(_ target: String) -> some View {
        let t = stills.chosen[target] ?? stills.at ?? 0
        VStack(alignment: .leading, spacing: 6) {
            FlatSlider(value: Binding(get: { t }, set: { stills.scrub(target, to: $0) }), range: 0...max(0.01, stills.end))
            HStack(spacing: 8) {
                Text(when(t, target)).font(Theme.font(11, .medium)).monospacedDigit().foregroundStyle(Theme.ink)
                    .contentTransition(.numericText(value: t))
                Spacer()
                if stills.chosen[target] != nil {
                    ResetButton(help: "Back to a moment where everything's in") { stills.scrub(target, to: nil) }
                        .transition(.opacity)
                }
                Text(target == "intro" ? "drops at \(String(format: "%.1f", stills.end)) s"
                     : String(format: "%.1f s", stills.end))
                    .font(Theme.font(11)).monospacedDigit().foregroundStyle(Theme.faint)
            }
            .animation(Motion.quick, value: stills.chosen[target] != nil)
        }
    }

    /// "bar 3, beat 2" for a scene (FL's numbers), seconds for the hook
    private func when(_ t: Double, _ target: String) -> String {
        guard target != "intro", stills.barSec > 0 else { return String(format: "%.1f s", t) }
        let start = studio.scenes.first { $0.id.uuidString == target }?.d.num("start_bar") ?? 0
        let beats = t / (stills.barSec / 4)
        let bar = Int(start + (beats / 4).rounded(.down)) + 1
        let beat = Int(beats.truncatingRemainder(dividingBy: 4)) + 1
        return "Bar \(bar), beat \(beat)"
    }
}

/// a short pink line running along the top while a picture is being drawn
struct BusyLine: View {
    var on: Bool

    var body: some View {
        TimelineView(.animation(minimumInterval: 1 / 60, paused: !on)) { ctx in
            let p = ctx.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 1.1) / 1.1
            GeometryReader { g in
                let w = g.size.width * 0.3
                Rectangle().fill(Theme.pink)
                    .frame(width: w, height: 2)
                    .offset(x: (g.size.width + w) * p - w)
            }
        }
        .frame(height: 2)
        .clipped()
        .opacity(on ? 1 : 0)
        .animation(on ? Motion.fade.delay(0.12) : Motion.fade, value: on)
    }
}
