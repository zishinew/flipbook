import AppKit
import AVFoundation
import SwiftUI

/// The preview pane's player. Press play and what's selected (a scene, or the hook into the first
/// scene) is made as a quick video, then plays in the pane where the picture was, sound and all.
/// The clip is kept while the plan says the same, so playing it again starts at once; an edit puts
/// the picture back.
@MainActor @Observable
final class PanePlayer {
    static let shared = PanePlayer()

    let player = AVPlayer()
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
            UserDefaults.standard.set(muted, forKey: "previewMuted")
        }
    }
    @ObservationIgnored private var ticker: Any?
    @ObservationIgnored private var ended: NSObjectProtocol?

    private init() {
        player.isMuted = muted
        player.actionAtItemEnd = .pause
        ticker = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 30), queue: .main) { [weak self] t in
            MainActor.assumeIsolated {
                guard let self else { return }
                self.time = t.seconds.isFinite ? t.seconds : 0
                self.playing = self.player.rate != 0
            }
        }
    }

    func has(_ target: String, _ key: Data) -> Bool { self.target == target && self.key == key && url != nil }

    /// the clip just made: into the frame, and playing if you're still on it
    func load(_ url: URL, target: String, key: Data, play: Bool) {
        if let old = self.url, old != url { try? FileManager.default.removeItem(at: old) }
        self.url = url
        self.target = target
        self.key = key
        let item = AVPlayerItem(url: url)
        player.replaceCurrentItem(with: item)
        time = 0
        duration = 0
        Task {
            if let d = try? await item.asset.load(.duration), d.seconds.isFinite { duration = d.seconds }
        }
        if let ended { NotificationCenter.default.removeObserver(ended) }
        ended = NotificationCenter.default.addObserver(forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.finished() }
        }
        if play { self.play() }
    }

    func play() {
        guard url != nil else { return }
        if duration > 0, time >= duration - 0.05 { player.seek(to: .zero) }
        withAnimation(Motion.fade) { showing = true }
        player.play()
        playing = true
    }

    func pause() {
        player.pause()
        playing = false
    }

    func seek(_ t: Double) {
        time = t
        player.seek(to: CMTime(seconds: t, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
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

/// the clip, filling the frame: just the picture, no controls (the pane has its own)
struct ClipView: NSViewRepresentable {
    let player: AVPlayer

    final class LayerView: NSView {
        let layerView = AVPlayerLayer()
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
            CATransaction.commit()
        }
    }

    func makeNSView(context: Context) -> LayerView {
        let v = LayerView()
        v.layerView.player = player
        return v
    }

    func updateNSView(_ v: LayerView, context: Context) {
        if v.layerView.player !== player { v.layerView.player = player }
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
        let playing = pp.showing && pp.playing && pp.target == target
        Button {
            if making != nil { studio.stopClip() }
            else if playing { pp.pause() }
            else { studio.playInPane(target) }
        } label: {
            ZStack {
                Circle().fill(hover ? Theme.pinkDeep : Theme.pink)
                if let making {
                    Circle().stroke(Color.white.opacity(0.35), lineWidth: 2).padding(5)
                    Circle().trim(from: 0, to: max(0.04, making.progress ?? 0.04))
                        .stroke(Color.white, style: StrokeStyle(lineWidth: 2, lineCap: .round))
                        .rotationEffect(.degrees(-90)).padding(5)
                        .animation(Motion.snappy, value: making.progress)
                    Rectangle().fill(Color.white).frame(width: 7, height: 7)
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
        .disabled(making == nil && !playing && studio.clipBusy && !(pp.target == target && pp.showing))
        .help(making != nil ? "Stop making the preview"
              : playing ? "Pause"
              : target == "intro" ? "Play the intro into the drop, with sound" : "Play this scene, with sound")
        .accessibilityLabel(making != nil ? "Stop" : playing ? "Pause" : "Play")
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

