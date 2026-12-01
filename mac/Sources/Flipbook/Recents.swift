import AppKit
import AVFoundation
import CryptoKit
import Foundation
import Observation

/// The projects you've opened, newest first: what the home screen shows. Kept in
/// ~/Library/Application Support/Flipbook (recents.json, and a cover picture per project in Covers/).
@Observable
final class Recents {
    static let shared = Recents()

    struct Entry: Codable, Identifiable, Hashable {
        var path: String
        var name: String
        var project: String?
        var hook: String?
        var accent: [String]?
        var scenes: Int = 0
        var seconds: Double?
        var tempo: Double?
        var video: String?
        var opened: Date

        var id: String { path }
        var url: URL { URL(fileURLWithPath: path) }
        var exists: Bool { FileManager.default.fileExists(atPath: path) }

        /// the rendered video, when there is one
        var videoURL: URL? {
            let fm = FileManager.default
            let cands = [video, (path as NSString).deletingPathExtension + ".mp4"].compactMap { $0 }
            return cands.first { fm.fileExists(atPath: $0) }.map { URL(fileURLWithPath: $0) }
        }

        /// when the plan was last changed (else last opened)
        var edited: Date {
            ((try? FileManager.default.attributesOfItem(atPath: path))?[.modificationDate] as? Date) ?? opened
        }
    }

    private(set) var entries: [Entry] = []
    /// goes up when a cover changes, so the pictures reload
    private(set) var coverVersion = 0

    @ObservationIgnored private var covers: [String: NSImage] = [:]
    @ObservationIgnored private var lastCoverWrite: [String: Date] = [:]
    /// the newest picture of the hook, for a project that has no file yet (written when it's saved)
    @ObservationIgnored private var pendingCover: NSImage?

    static let dir: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let d = base.appendingPathComponent("Flipbook", isDirectory: true)
        try? FileManager.default.createDirectory(at: d.appendingPathComponent("Covers"), withIntermediateDirectories: true)
        return d
    }()
    private static var file: URL { dir.appendingPathComponent("recents.json") }

    private init() {
        let dec = JSONDecoder()
        dec.dateDecodingStrategy = .iso8601
        if let data = try? Data(contentsOf: Self.file), let e = try? dec.decode([Entry].self, from: data) {
            entries = e
        } else if let last = UserDefaults.standard.string(forKey: "lastPlan"), let e = Self.entry(fromFile: last) {
            entries = [e]                                   // the app before the home screen kept only this
            write()
        }
    }

    private func write() {
        let enc = JSONEncoder()
        enc.dateEncodingStrategy = .iso8601
        enc.outputFormatting = [.prettyPrinted]
        if let data = try? enc.encode(entries) { try? data.write(to: Self.file, options: .atomic) }
    }

    // MARK: keeping the list

    /// put the open project at the top (or update it), with what the home screen says about it
    func note(_ s: Studio) {
        guard let url = s.planURL, !url.path.hasPrefix(FileManager.default.temporaryDirectory.path) else { return }
        let old = entries.first { $0.path == url.path }
        let hook = s.intro.str("intro_text")
        let words = (hook ?? "").split(whereSeparator: \.isWhitespace).map(String.init)
        let secs = s.estimatedSeconds
        var e = Entry(path: url.path,
                      name: url.deletingPathExtension().lastPathComponent,
                      project: s.projectPath,
                      hook: hook,
                      accent: Array(Studio.keyWords(s.intro, words)),
                      scenes: s.scenes.filter { $0.d.flag("skip") != true }.count,
                      seconds: secs > 0 ? secs : old?.seconds,
                      tempo: s.info?.tempo ?? old?.tempo,
                      video: s.videoURL.map(\.path) ?? old?.video,
                      opened: Date())
        if e.video.map({ !FileManager.default.fileExists(atPath: $0) }) ?? false { e.video = old?.video }
        entries.removeAll { $0.path == url.path }
        entries.insert(e, at: 0)
        if entries.count > 40 { entries.removeLast(entries.count - 40) }
        if let p = pendingCover { setCover(p, for: url.path, force: true) }
        write()
    }

    func remove(_ path: String) {
        entries.removeAll { $0.path == path }
        write()
    }

    func clear() {
        entries.removeAll()
        write()
    }

    /// a moved plan: point its entry at where it is now
    func relocate(_ path: String, to url: URL) {
        guard let i = entries.firstIndex(where: { $0.path == path }) else { return }
        entries[i].path = url.path
        entries[i].name = url.deletingPathExtension().lastPathComponent
        if let c = covers.removeValue(forKey: path) { setCover(c, for: url.path, force: true) }
        write()
    }

    /// what the home screen knows about a plan it hasn't seen opened (read from the file)
    static func entry(fromFile path: String) -> Entry? {
        guard let data = try? Data(contentsOf: URL(fileURLWithPath: path)),
              case .object(let d)? = try? JSONDecoder().decode(JSON.self, from: data) else { return nil }
        let scenes = d["scenes"]?.array?.compactMap(\.object) ?? []
        let hook = scenes.first { $0["intro_text"] != nil }?.str("intro_text")
        return Entry(path: path, name: ((path as NSString).lastPathComponent as NSString).deletingPathExtension,
                     project: d.str("project"), hook: hook, accent: nil,
                     scenes: scenes.filter { $0.flag("skip") != true }.count, seconds: nil, tempo: nil, video: nil,
                     opened: Date())
    }

    // MARK: covers

    private static func coverFile(_ path: String) -> URL {
        let h = SHA256.hash(data: Data(path.utf8)).map { String(format: "%02x", $0) }.joined().prefix(20)
        return dir.appendingPathComponent("Covers/\(h).jpg")
    }

    /// the preview drew the hook: that's the project's cover (written now and then while it's open)
    func offerCover(_ img: NSImage, for planURL: URL?) {
        pendingCover = img
        guard let u = planURL, !u.path.hasPrefix(FileManager.default.temporaryDirectory.path) else { return }
        setCover(img, for: u.path, force: false)
    }

    /// forget the picture of the project that just closed (the next one starts without one)
    func dropPending() { pendingCover = nil }

    private func setCover(_ img: NSImage, for path: String, force: Bool) {
        if !force, let t = lastCoverWrite[path], Date().timeIntervalSince(t) < 4 { return }
        guard let small = Self.scaled(img, width: 360), let jpg = Self.jpeg(small) else { return }
        try? jpg.write(to: Self.coverFile(path), options: .atomic)
        lastCoverWrite[path] = Date()
        covers[path] = small
        coverVersion += 1
    }

    /// a project's cover: the hook as the preview last drew it, else a frame of its rendered video
    @MainActor
    func cover(for e: Entry) async -> NSImage? {
        if let c = covers[e.path] { return c }
        let f = Self.coverFile(e.path)
        if let img = NSImage(contentsOf: f) {
            covers[e.path] = img
            return img
        }
        guard let v = e.videoURL else { return nil }
        let gen = AVAssetImageGenerator(asset: AVURLAsset(url: v))
        gen.appliesPreferredTrackTransform = true
        gen.maximumSize = CGSize(width: 360, height: 640)
        gen.requestedTimeToleranceBefore = .zero
        gen.requestedTimeToleranceAfter = CMTime(seconds: 0.2, preferredTimescale: 600)
        guard let (cg, _) = try? await gen.image(at: CMTime(seconds: 1.4, preferredTimescale: 600)) else { return nil }
        let img = NSImage(cgImage: cg, size: NSSize(width: cg.width, height: cg.height))
        if let jpg = Self.jpeg(img) { try? jpg.write(to: f, options: .atomic) }
        covers[e.path] = img
        return img
    }

    private static func scaled(_ img: NSImage, width: CGFloat) -> NSImage? {
        guard img.size.width > 0 else { return nil }
        let size = NSSize(width: width, height: (width * img.size.height / img.size.width).rounded())
        let out = NSImage(size: size)
        out.lockFocus()
        NSGraphicsContext.current?.imageInterpolation = .high
        img.draw(in: NSRect(origin: .zero, size: size), from: .zero, operation: .copy, fraction: 1)
        out.unlockFocus()
        return out
    }

    private static func jpeg(_ img: NSImage) -> Data? {
        guard let tiff = img.tiffRepresentation, let rep = NSBitmapImageRep(data: tiff) else { return nil }
        return rep.representation(using: .jpeg, properties: [.compressionFactor: 0.86])
    }
}

/// "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", "Nov 28"
func ago(_ d: Date, now: Date = Date()) -> String {
    let s = now.timeIntervalSince(d)
    if s < 60 { return "just now" }
    if s < 3600 { return "\(Int(s / 60)) min ago" }
    if s < 86400, Calendar.current.isDateInToday(d) { return "\(Int(s / 3600)) h ago" }
    if Calendar.current.isDateInYesterday(d) { return "yesterday" }
    if s < 7 * 86400 { return "\(Int((s / 86400).rounded(.up))) days ago" }
    let f = DateFormatter()
    f.setLocalizedDateFormatFromTemplate(Calendar.current.isDate(d, equalTo: now, toGranularity: .year) ? "MMM d" : "MMM d yyyy")
    return f.string(from: d)
}
