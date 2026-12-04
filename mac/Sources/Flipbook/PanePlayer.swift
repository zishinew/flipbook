import AppKit
import AVFoundation
import SwiftUI

/// The preview pane's player. Press play and what's selected (a scene, or the hook into the first
/// scene) is made as a quick video, and plays in the pane where the picture was, sound and all,
/// while it's still being made (StreamPlayer). The finished clip is kept while the plan says the
/// same, so playing it again starts at once; an edit puts the picture back.
@MainActor @Observable
final class PanePlayer {
    static let shared = PanePlayer()

    let player = AVPlayer()
    /// the clip while it's being made; the file takes over once it's in and this has played out
    @ObservationIgnored let stream = StreamPlayer()
    private(set) var streaming = false
    /// the clip played through while it was being made (its file, coming in after, waits for play)
    @ObservationIgnored private var playedOut = false
    /// it started playing (while it's made), and whether it may (see StreamPlayer)
    @ObservationIgnored var onStart: (() -> Void)?
    @ObservationIgnored var mayStart: (() -> Bool)?
    /// what the clip is of ("intro" or a scene's id), and the plan it was made from
    private(set) var target: String?
    private var key: Data?
    private var url: URL?
    /// the clip is in the frame (not the still)
    private(set) var showing = false
    private(set) var playing = false
    private(set) var time: Double = 0
    private(set) var duration: Double = 0
    var muted = UserDefaults.standard.bool(forKey: "previewMuted") {
        didSet {
            player.isMuted = muted
            stream.muted = muted
            UserDefaults.standard.set(muted, forKey: "previewMuted")
        }
    }
    /// the playbar's being dragged (and whether it was playing before)
    @ObservationIgnored private var scrubbing = false
    @ObservationIgnored private var resume = false
    @ObservationIgnored private var ticker: Any?
    @ObservationIgnored private var ended: NSObjectProtocol?

    private init() {
        player.isMuted = muted
        stream.muted = muted
        player.actionAtItemEnd = .pause
        ticker = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 30), queue: .main) { [weak self] t in
            MainActor.assumeIsolated {
                guard let self, !self.streaming, !self.scrubbing else { return }
                self.time = t.seconds.isFinite ? t.seconds : 0
                self.playing = self.player.rate != 0
            }
        }
        stream.onStart = { [weak self] in
            guard let self else { return }
            withAnimation(Motion.fade) { self.showing = true }
            self.playing = true
            self.onStart?()
        }
        stream.mayStart = { [weak self] in self?.mayStart?() ?? true }
        stream.onTime = { [weak self] t in
            guard let self, self.streaming, !self.scrubbing else { return }
            self.time = t
            self.playing = self.stream.playing
        }
        stream.onEnd = { [weak self] in
            guard let self else { return }
            self.playedOut = true
            self.endStream()
            self.finished()
        }
    }

    /// a clip being made, to play as it comes: its soundtrack and length (the parts follow)
    func streamBegin(target: String, key: Data, audio: URL, frames: Int, fps: Int, parts: Int, play: Bool) {
        player.pause()
        player.replaceCurrentItem(with: nil)
        if let old = url { try? FileManager.default.removeItem(at: old) }
        url = nil
        self.target = target
        self.key = key
        streaming = true
        playedOut = false
        time = 0
        playing = false
        stream.begin(audio: audio, frames: frames, fps: fps, parts: parts, play: play)
        duration = stream.duration
    }

    func streamPart(_ i: Int, _ url: URL, f0: Int, f1: Int) {
        if streaming { stream.part(i, url, f0: f0, f1: f1) }
    }

    func streamProgress(_ p: Double, rate: Double?) {
        if streaming { stream.progress(p, rate: rate ?? 0) }
    }

    /// the clip being made stopped or failed: whatever of it was playing goes
    func dropStream(_ target: String) {
        guard streaming, self.target == target, url == nil else { return }
        endStream()
        self.target = nil
        key = nil
        playing = false
        withAnimation(Motion.fade) { showing = false }
    }

    private func endStream() {
        stream.stop()
        streaming = false
    }

    func has(_ target: String, _ key: Data) -> Bool { self.target == target && self.key == key && url != nil }
    /// it's being made (or still playing as it was made) from this plan
    func streams(_ target: String, _ key: Data) -> Bool { streaming && self.target == target && self.key == key }

    /// the clip just made: into the frame, and playing if you're still on it. If it's the clip
    /// that's been playing while it was made, that plays on: the file is kept for next time.
    func load(_ url: URL, target: String, key: Data, play: Bool) {
        let same = self.target == target && self.key == key
        let live = streaming && same && stream.started && !stream.ended
        if streaming, !live { endStream() }
        if let old = self.url, old != url { try? FileManager.default.removeItem(at: old) }
        self.url = url
        self.target = target
        self.key = key
        let item = AVPlayerItem(url: url)
        player.replaceCurrentItem(with: item)
        if let ended { NotificationCenter.default.removeObserver(ended) }
        ended = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.finished() }
        }
        if streaming { return }
        time = 0
        duration = 0
        Task {
            if let d = try? await item.asset.load(.duration), d.seconds.isFinite { duration = d.seconds }
        }
        if play, !(same && playedOut) { self.play() }
    }

    func play() {
        if streaming {
            stream.play()
            if stream.started {
                withAnimation(Motion.fade) { showing = true }
                playing = stream.playing
            }
            return
        }
        guard url != nil else { return }
        if duration > 0, time >= duration - 0.05 { player.seek(to: .zero) }
        withAnimation(Motion.fade) { showing = true }
        player.play()
        playing = true
    }

    func pause() {
        if streaming { stream.pause() }
        player.pause()
        playing = false
    }

    /// (while it's still being made: through what's drawn, or waiting for the drawing further on; once
    /// the file's in, the file takes over from there)
    func seek(_ t: Double) {
        let t = min(max(0, t), max(0, duration))
        if streaming {
            guard url != nil else {
                stream.seek(t)
                time = t
                return
            }
            let was = stream.playing
            endStream()
            if was { player.play() }
        }
        time = t
        player.seek(to: CMTime(seconds: t, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
    }

    /// dragging the playbar: it holds still under your hand, and plays on from where you let go
    func scrub(_ on: Bool) {
        guard on != scrubbing else { return }
        if on {
            resume = streaming ? stream.wanted : playing      // (playing, or waiting a moment for the drawing)
            pause()
            scrubbing = true
        } else {
            scrubbing = false
            if resume { play() }
        }
    }

    /// back to the picture (the clip stays for next time)
    func halt() {
        pause()
        withAnimation(Motion.fade) { showing = false }
    }

    /// at the end: back to the picture you edit (the play button starts the clip over)
    private func finished() {
        playing = false
        withAnimation(Motion.fade) { showing = false }
    }
}

/// the clip, filling the frame: just the picture, no controls (the pane has its own). While it's
/// being made, the stream's picture; then the file's.
struct ClipView: NSViewRepresentable {
    let player: AVPlayer
    let stream: CALayer
    let streaming: Bool

    final class LayerView: NSView {
        let layerView = AVPlayerLayer()
        var streamLayer: CALayer?
        override init(frame: NSRect) {
            super.init(frame: frame)
            wantsLayer = true
            layerView.videoGravity = .resizeAspect
            layerView.backgroundColor = NSColor.white.cgColor
            layer?.addSublayer(layerView)
        }
        required init?(coder: NSCoder) { nil }
        override func layout() {
            super.layout()
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            layerView.frame = bounds
            streamLayer?.frame = bounds
            CATransaction.commit()
        }
        func show(_ stream: CALayer, streaming: Bool) {
            CATransaction.begin()
            CATransaction.setDisableActions(true)
            if streamLayer !== stream || stream.superlayer !== layer {
                streamLayer = stream
                layer?.addSublayer(stream)
                stream.frame = bounds
            }
            stream.isHidden = !streaming
            layerView.isHidden = streaming
            CATransaction.commit()
        }
    }

    func makeNSView(context: Context) -> LayerView {
        let v = LayerView()
        v.layerView.player = player
        v.show(stream, streaming: streaming)
        return v
    }

    func updateNSView(_ v: LayerView, context: Context) {
        if v.layerView.player !== player { v.layerView.player = player }
        v.show(stream, streaming: streaming)
    }
}

/// the play button under the preview: play, pause, or (while the clip is being made) its progress
/// in a ring, which stops it when pressed
struct PanePlayButton: View {
    @Environment(Studio.self) private var studio
    let target: String
    @State private var hover = false

    var body: some View {
        let pp = PanePlayer.shared
        let making = studio.makingPreview(target)
        // (it plays while it's still being made: in the frame, or left for another scene and come back to)
        let mine = pp.target == target && (pp.showing || (pp.streaming && !pp.stream.wanted))
        let playing = mine && pp.showing && pp.playing
        Button {
            if playing { pp.pause() }
            else if mine || making == nil { studio.playInPane(target) }     // (on again, or made again after an edit)
            else { studio.stopClip() }
        } label: {
            ZStack {
                Circle().fill(hover ? Theme.pinkDeep : Theme.pink)
                if let making {
                    Circle().stroke(Color.white.opacity(0.35), lineWidth: 2).padding(mine ? 2 : 5)
                    Circle().trim(from: 0, to: max(0.04, making.progress ?? 0.04))
                        .stroke(Color.white, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                        .rotationEffect(.degrees(-90)).padding(mine ? 2 : 5)
                        .animation(Motion.snappy, value: making.progress)
                    if mine {
                        Image(systemName: playing ? "pause.fill" : "play.fill")
                            .font(.system(size: 10, weight: .bold)).foregroundStyle(.white)
                            .offset(x: playing ? 0 : 1)
                    } else {
                        Rectangle().fill(Color.white).frame(width: 7, height: 7)
                    }
                } else {
                    Image(systemName: playing ? "pause.fill" : "play.fill")
                        .font(.system(size: 12, weight: .bold)).foregroundStyle(.white)
                        .offset(x: playing ? 0 : 1)
                        .contentTransition(.symbolEffect(.replace))
                }
            }
            .frame(width: 30, height: 30)
            .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
        .disabled(making == nil && !playing && studio.clipBusy && !mine)
        .help(playing ? "Pause"
              : mine ? "Play"
              : making != nil ? "Stop making the preview"
              : target == "intro" ? "Play the intro into the drop, with sound" : "Play this scene, with sound")
        .accessibilityLabel(playing ? "Pause" : mine ? "Play" : making != nil ? "Stop" : "Play")
    }
}

/// the sound on or off for the pane's player
struct PaneMuteButton: View {
    @State private var hover = false

    var body: some View {
        let pp = PanePlayer.shared
        Button { pp.muted.toggle() } label: {
            Image(systemName: pp.muted ? "speaker.slash.fill" : "speaker.wave.2.fill")
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(hover ? Theme.ink : Theme.muted)
                .frame(width: 22, height: 22)
                .contentShape(Rectangle())
                .contentTransition(.symbolEffect(.replace))
        }
        .buttonStyle(.plain)
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
        .help(pp.muted ? "Sound on" : "Sound off")
        .accessibilityLabel(pp.muted ? "Unmute" : "Mute")
    }
}

