import AVFoundation

/// A preview clip that plays while it's still being made (PanePlayer). The preview's workers draw
/// the clip in short parts, in time order, each encoded on its own; the soundtrack goes in first,
/// then each part as it's done. Playing starts once the drawing won't fall behind, and holds (the
/// sound too) if a part is late, so the picture and the sound never drift apart. What's in can be
/// skipped through (seek); a spot that isn't drawn yet waits for the drawing.
@MainActor
final class StreamPlayer {
    let layer = AVSampleBufferDisplayLayer()
    private let sound = AVSampleBufferAudioRenderer()
    private let sync = AVSampleBufferRenderSynchronizer()

    /// what the clip is: seconds, frames a second, frames, parts
    private(set) var duration: Double = 0
    private var fps = 30
    private var frames = 0
    private var count = 0
    /// parts done (by number, with their frames: f0 up to f1), and the next one to read into the player
    private var parts: [Int: (url: URL, f0: Int, f1: Int)] = [:]
    private var next = 0
    private var reading = false
    /// the pictures' format (the same for every part: kept so the player sees no change)
    private var format: CMVideoFormatDescription?
    /// the video read so far reaches this far (seconds)
    private var through: Double = 0
    /// every part's pictures read so far, and the whole soundtrack: kept to play again from anywhere
    private var shots: [[CMSampleBuffer]] = []
    private var soundAll: [CMSampleBuffer] = []
    /// where it plays from since the last seek (seconds): what's read goes in from there on
    private var from: Double = 0
    /// read, waiting for the renderers to take them
    private var videoQueue: [CMSampleBuffer] = []
    private var soundQueue: [CMSampleBuffer] = []
    private var asking = (video: false, sound: false)
    /// the soundtrack's been read (it starts with it)
    private var soundIn = false
    /// how far the drawing is (0...1) and how fast it goes (frames a second)
    private var drawn: Double = 0
    private var rate: Double = 0
    private(set) var started = false
    private(set) var ended = false
    /// to play: false when paused by you (or you've moved on)
    private(set) var wanted = false
    private var holding = false
    private var gen = 0
    private var ticker: Any?

    /// whether it may start now (it's still what you want to see: not edited since); else it waits for play
    var mayStart: (() -> Bool)?
    /// it started playing / the time / it played to the end
    var onStart: (() -> Void)?
    var onTime: ((Double) -> Void)?
    var onEnd: (() -> Void)?

    var playing: Bool { started && !ended && wanted && !holding }
    var muted: Bool {
        get { sound.isMuted }
        set { sound.isMuted = newValue }
    }
    var time: Double {
        let t = sync.currentTime().seconds
        return t.isFinite ? min(max(0, t), duration) : 0
    }

    init() {
        layer.videoGravity = .resizeAspect
        layer.backgroundColor = CGColor(gray: 1, alpha: 1)
        sync.addRenderer(layer.sampleBufferRenderer)
        sync.addRenderer(sound)
    }

    /// a new clip: its soundtrack (read in now), how many frames it has and how many parts it comes in
    func begin(audio: URL, frames: Int, fps: Int, parts: Int, play: Bool) {
        stop()
        gen += 1
        self.fps = max(1, fps)
        duration = Double(frames) / Double(self.fps)
        self.frames = frames
        count = parts
        wanted = play
        let g = gen
        Task {
            let bufs = await Self.sound(audio)
            guard g == self.gen else { return }
            self.soundAll = bufs
            self.soundQueue += self.sound(from: self.from)
            self.soundIn = true
            self.feed()
            self.check()
        }
        ticker = sync.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 30), queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
    }

    /// part `i` is done: frames `f0` up to `f1`
    func part(_ i: Int, _ url: URL, f0: Int, f1: Int) {
        parts[i] = (url, f0, f1)
        read()
    }

    /// how far the drawing is, and its speed
    func progress(_ p: Double, rate: Double) {
        drawn = p
        if rate > 0 { self.rate = rate }
        check()
    }

    func play() {
        wanted = true
        if ended { return }
        check()
    }

    func pause() {
        wanted = false
        if started { sync.setRate(0, time: sync.currentTime()) }
    }

    /// on to `t` (seconds): what's drawn plays from there (each part starts on a key frame: its
    /// pictures before t are decoded, not shown); further on than that, it waits for the drawing
    func seek(_ t: Double) {
        guard started, !ended else { return }
        let t = min(max(0, t), max(0, duration - 1 / Double(fps)))
        from = t
        let video = layer.sampleBufferRenderer
        if asking.video { video.stopRequestingMediaData() }
        if asking.sound { sound.stopRequestingMediaData() }
        asking = (false, false)
        video.flush(removingDisplayedImage: false, completionHandler: nil)
        sound.flush()
        videoQueue = shots.flatMap { pictures($0, from: t) }
        soundQueue = sound(from: t)
        holding = wanted
        sync.setRate(0, time: CMTime(seconds: t, preferredTimescale: 6000))
        feed()
        check()
        onTime?(t)
    }

    /// everything let go (the layer keeps no picture)
    func stop() {
        gen += 1
        if let ticker { sync.removeTimeObserver(ticker) }
        ticker = nil
        sync.setRate(0, time: .zero)
        let video = layer.sampleBufferRenderer
        if asking.video { video.stopRequestingMediaData() }
        if asking.sound { sound.stopRequestingMediaData() }
        asking = (false, false)
        video.flush(removingDisplayedImage: true, completionHandler: nil)
        sound.flush()
        videoQueue = []
        soundQueue = []
        shots = []
        soundAll = []
        from = 0
        soundIn = false
        parts = [:]
        next = 0
        reading = false
        format = nil
        through = 0
        drawn = 0
        rate = 0
        started = false
        ended = false
        holding = false
        wanted = false
        duration = 0
    }

    // MARK: inside

    /// the parts in order, each read in once the one before it is
    private func read() {
        guard !reading, let p = parts[next] else { return }
        reading = true
        let g = gen, fps = fps, last = format
        Task {
            let (bufs, format) = await Self.pictures(p.url, from: p.f0, fps: fps, format: last)
            guard g == self.gen else { return }
            self.format = format
            self.shots.append(bufs)
            self.videoQueue += self.pictures(bufs, from: self.from)
            self.through = Double(p.f1) / Double(fps)
            self.next += 1
            self.reading = false
            self.feed()
            self.read()
            self.check()
        }
    }

    private var allIn: Bool { count > 0 && next >= count }

    /// start once the first part's in and the drawing will be done well before the clip plays out (all
    /// of it in: at once); hold when the picture catches up with the drawing, go again once it's ahead
    private func check() {
        guard wanted, !ended, soundIn, next > 0 else { return }
        let left = rate > 0 ? (1 - drawn) * Double(frames) / rate : .infinity
        let now = started ? time : 0
        let ahead = allIn || left <= (duration - now) * 0.85 - 0.4      // (the speed wavers: some to spare)
        if !started {
            guard ahead else { return }
            if let mayStart, !mayStart() {
                wanted = false
                return
            }
            started = true
            sync.setRate(1, time: .zero)
            onStart?()
        } else if holding || sync.rate == 0 {
            guard allIn || (through - now >= 0.5 && ahead) else { return }
            holding = false
            sync.setRate(1, time: sync.currentTime())
        }
    }

    private func tick() {
        guard started else { return }
        let t = time
        onTime?(t)
        if !ended, t >= duration - 0.5 / Double(fps) {
            ended = true
            sync.setRate(0, time: sync.currentTime())
            onEnd?()
            return
        }
        if !allIn, !holding, sync.rate != 0, t >= through - 0.05 {     // the drawing's behind: wait for it
            holding = true
            sync.setRate(0, time: sync.currentTime())
        }
    }

    /// a part's pictures to play from `t` on: none if it's over by then, and those before t (from its
    /// key frame) decoded but not shown
    private func pictures(_ bufs: [CMSampleBuffer], from t: Double) -> [CMSampleBuffer] {
        let cut = Int((t * Double(fps)).rounded(.down))
        guard let last = bufs.last, frame(last) >= cut else { return [] }
        return bufs.map { sb in
            guard frame(sb) < cut else { return sb }
            var copy: CMSampleBuffer?
            guard CMSampleBufferCreateCopy(allocator: kCFAllocatorDefault, sampleBuffer: sb, sampleBufferOut: &copy) == noErr,
                  let copy, !copy.sampleAttachments.isEmpty else { return sb }
            if !sb.sampleAttachments.isEmpty, sb.sampleAttachments[0][.notSync] != nil { copy.sampleAttachments[0][.notSync] = true }
            copy.sampleAttachments[0][.doNotDisplay] = true
            return copy
        }
    }

    private func frame(_ sb: CMSampleBuffer) -> Int {
        Int((sb.presentationTimeStamp.seconds * Double(fps)).rounded())
    }

    /// the soundtrack from `t` on (the second it's in, cut to start right at t)
    private func sound(from t: Double) -> [CMSampleBuffer] {
        guard t > 0 else { return soundAll }
        var out: [CMSampleBuffer] = []
        for sb in soundAll {
            let s = sb.presentationTimeStamp.seconds, d = sb.duration.seconds
            if s >= t { out.append(sb); continue }
            guard d.isFinite, s + d > t else { continue }
            let n = CMSampleBufferGetNumSamples(sb)
            let k = min(n - 1, max(0, Int((t - s) / d * Double(n))))
            var cut: CMSampleBuffer?
            if CMSampleBufferCopySampleBufferForRange(allocator: kCFAllocatorDefault, sampleBuffer: sb,
                                                      sampleRange: CFRange(location: k, length: n - k),
                                                      sampleBufferOut: &cut) == noErr, let cut {
                out.append(cut)
            } else {
                out.append(sb)
            }
        }
        return out
    }

    /// what's read goes to the renderers as they're ready for it
    private func feed() {
        let video = layer.sampleBufferRenderer
        if !videoQueue.isEmpty, !asking.video {
            asking.video = true
            video.requestMediaDataWhenReady(on: .main) { [weak self] in
                MainActor.assumeIsolated {
                    guard let self else { return }
                    while video.isReadyForMoreMediaData, !self.videoQueue.isEmpty {
                        video.enqueue(self.videoQueue.removeFirst())
                    }
                    if self.videoQueue.isEmpty {
                        video.stopRequestingMediaData()
                        self.asking.video = false
                    }
                }
            }
        }
        if !soundQueue.isEmpty, !asking.sound {
            asking.sound = true
            sound.requestMediaDataWhenReady(on: .main) { [weak self] in
                MainActor.assumeIsolated {
                    guard let self else { return }
                    while self.sound.isReadyForMoreMediaData, !self.soundQueue.isEmpty {
                        self.sound.enqueue(self.soundQueue.removeFirst())
                    }
                    if self.soundQueue.isEmpty {
                        self.sound.stopRequestingMediaData()
                        self.asking.sound = false
                    }
                }
            }
        }
    }

    /// the soundtrack's samples: read straight in (it's 16-bit PCM, as fltut writes it), else through
    /// AVFoundation (whose loading can stall for seconds the first time)
    nonisolated private static func sound(_ url: URL) async -> [CMSampleBuffer] {
        if let data = try? Data(contentsOf: url), let bufs = pcm(data) { return bufs }
        let asset = AVURLAsset(url: url)
        guard let track = try? await asset.loadTracks(withMediaType: .audio).first,
              let reader = try? AVAssetReader(asset: asset) else { return [] }
        let out = AVAssetReaderTrackOutput(track: track, outputSettings: nil)
        out.alwaysCopiesSampleData = false
        guard reader.canAdd(out) else { return [] }
        reader.add(out)
        guard reader.startReading() else { return [] }
        var bufs: [CMSampleBuffer] = []
        while let sb = out.copyNextSampleBuffer() { bufs.append(sb) }
        return bufs
    }

    /// a 16-bit PCM WAV's samples, a second to a buffer (nil: not one)
    nonisolated private static func pcm(_ d: Data) -> [CMSampleBuffer]? {
        func u16(_ i: Int) -> Int { Int(d[i]) | Int(d[i + 1]) << 8 }
        func u32(_ i: Int) -> Int { u16(i) | u16(i + 2) << 16 }
        guard d.count >= 12, d.prefix(4) == Data("RIFF".utf8), d[8..<12] == Data("WAVE".utf8) else { return nil }
        var i = 12, format = 0, channels = 0, rate = 0, bits = 0
        var body: Range<Int>?
        while i + 8 <= d.count {
            let id = String(decoding: d[i..<i + 4], as: UTF8.self), n = u32(i + 4), at = i + 8
            if id == "fmt ", n >= 16, at + 16 <= d.count {
                (format, channels, rate, bits) = (u16(at), u16(at + 2), u32(at + 4), u16(at + 14))
            } else if id == "data" {
                body = at..<min(d.count, at + n)
                break
            }
            i = at + n + (n & 1)
        }
        guard format == 1, bits == 16, channels > 0, rate > 0, let body else { return nil }
        let frame = 2 * channels
        var asbd = AudioStreamBasicDescription(
            mSampleRate: Float64(rate), mFormatID: kAudioFormatLinearPCM,
            mFormatFlags: kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked,
            mBytesPerPacket: UInt32(frame), mFramesPerPacket: 1, mBytesPerFrame: UInt32(frame),
            mChannelsPerFrame: UInt32(channels), mBitsPerChannel: 16, mReserved: 0)
        var desc: CMAudioFormatDescription?
        guard CMAudioFormatDescriptionCreate(allocator: kCFAllocatorDefault, asbd: &asbd, layoutSize: 0, layout: nil,
                                             magicCookieSize: 0, magicCookie: nil, extensions: nil,
                                             formatDescriptionOut: &desc) == noErr, let desc else { return nil }
        let total = body.count / frame
        var out: [CMSampleBuffer] = []
        var f = 0
        while f < total {
            let n = min(rate, total - f)
            let a = body.lowerBound + f * frame, len = n * frame
            guard let block = try? CMBlockBuffer(length: len, flags: .assureMemoryNow),
                  (try? d.withUnsafeBytes { try block.replaceDataBytes(with: UnsafeRawBufferPointer(rebasing: $0[a..<a + len])) }) != nil,
                  let sb = try? CMSampleBuffer(dataBuffer: block, formatDescription: desc, numSamples: n,
                                               presentationTimeStamp: CMTime(value: CMTimeValue(f), timescale: CMTimeScale(rate)),
                                               packetDescriptions: []) else { return nil }
            out.append(sb)
            f += n
        }
        return out
    }

    /// a part's pictures, ready for the player (it decodes them). A part is raw H.264 as x264 writes
    /// it: its SPS and PPS, then a key frame and the rest, with no B-frames (the preview's preset), so
    /// they come in the order they show: picture k at (from + k) / fps. `format`: the last part's.
    nonisolated private static func pictures(_ url: URL, from f0: Int, fps: Int, format last: CMVideoFormatDescription?)
        async -> ([CMSampleBuffer], CMVideoFormatDescription?) {
        guard let data = try? Data(contentsOf: url) else { return ([], last) }
        var sps: Data?, pps: Data?
        var pictures: [(nals: [Data], key: Bool)] = []
        for n in units(data) {
            guard n.count > 1 else { continue }
            switch n[0] & 0x1F {
            case 7: sps = n
            case 8: pps = n
            case 1, 5:      // a slice: a new picture if it's the picture's first (first_mb_in_slice is 0)
                if n[1] & 0x80 != 0 || pictures.isEmpty { pictures.append(([n], n[0] & 0x1F == 5)) }
                else { pictures[pictures.count - 1].nals.append(n) }
            default: break  // (SEI, AUD: not needed to show it)
            }
        }
        var format = last
        if let sps, let pps, let made = try? CMVideoFormatDescription(h264ParameterSets: [sps, pps], nalUnitHeaderLength: 4),
           last.map({ !CMFormatDescriptionEqual($0, otherFormatDescription: made) }) ?? true {
            format = made
        }
        guard let format else { return ([], last) }
        var out: [CMSampleBuffer] = []
        for (k, p) in pictures.enumerated() {
            var bytes = Data(capacity: p.nals.reduce(0) { $0 + 4 + $1.count })
            for n in p.nals {
                withUnsafeBytes(of: UInt32(n.count).bigEndian) { bytes.append(contentsOf: $0) }
                bytes.append(n)
            }
            let at = CMTime(value: CMTimeValue(f0 + k), timescale: CMTimeScale(fps))
            guard let block = try? CMBlockBuffer(length: bytes.count, flags: .assureMemoryNow),
                  (try? bytes.withUnsafeBytes { try block.replaceDataBytes(with: $0) }) != nil,
                  let sb = try? CMSampleBuffer(dataBuffer: block, formatDescription: format, numSamples: 1,
                                               sampleTimings: [CMSampleTimingInfo(duration: CMTime(value: 1, timescale: CMTimeScale(fps)),
                                                                                  presentationTimeStamp: at, decodeTimeStamp: at)],
                                               sampleSizes: [bytes.count]) else { continue }
            if !p.key { sb.sampleAttachments[0][.notSync] = true }
            out.append(sb)
        }
        return (out, format)
    }

    /// the NAL units of Annex-B H.264, start codes off
    nonisolated private static func units(_ d: Data) -> [Data] {
        d.withUnsafeBytes { (raw: UnsafeRawBufferPointer) -> [Data] in
            let b = raw.bindMemory(to: UInt8.self)
            guard let base = b.baseAddress else { return [] }
            var out: [Data] = []
            var i = 0, start = -1
            func cut(_ end: Int) {
                var e = end
                while e > start, b[e - 1] == 0 { e -= 1 }       // (a unit never ends in a zero byte: those go with the next start code)
                if e > start { out.append(Data(bytes: base + start, count: e - start)) }
            }
            while i + 2 < b.count {
                if b[i] == 0, b[i + 1] == 0, b[i + 2] == 1 {
                    if start >= 0 { cut(i) }
                    i += 3
                    start = i
                } else {
                    i += 1
                }
            }
            if start >= 0 { cut(b.count) }
            return out
        }
    }
}
