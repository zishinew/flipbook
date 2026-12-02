import Foundation

/// What `fltut inspect --json` reports about the FL project: the choices the editor offers.
struct ProjectInfo: Decodable {
    var path: String
    var name: String
    var tempo: Double
    var song_bars: Double
    var sec_per_bar: Double
    var channels: [ChannelInfo]
    var tracks: [TrackInfo]
    var patterns: [PatternInfo]
    var voices: [VoiceInfo]
    var reactions: [ReactionInfo]?
    var missing_samples: [String]
    /// where a new plan's instrument, loop and drum scenes are suggested from: [first bar, end bar)
    var suggested_section: [Double]?

    func channel(_ i: Int) -> ChannelInfo? { channels.first { $0.index == i } }
    func pattern(_ i: Int) -> PatternInfo? { patterns.first { $0.id == i } }
    func channelName(_ i: Int) -> String { channel(i)?.name ?? "Channel \(i + 1)" }

    /// a playlist track's name, or (FL's default "Track 7") what plays on it
    func trackLabel(_ t: TrackInfo) -> String {
        let generic = t.name.hasPrefix("Track ") && Int(t.name.dropFirst(6)) != nil
        if !generic { return t.name }
        let names = t.channels.map(channelName)
        return names.isEmpty ? t.name : names.joined(separator: " + ")
    }

    var beatSeconds: Double { 60 / max(tempo, 1) }

    /// how many bars of start..<start+bars the playlist plays pattern `id` in
    func playing(_ id: Int, from start: Double, bars: Double) -> Double {
        tracks.reduce(0) { sum, t in
            t.clips.filter { $0.pattern == id }
                .reduce(sum) { $0 + max(0, min($1.end, start + bars) - max($1.start, start)) }
        }
    }
}

struct ChannelInfo: Decodable, Identifiable, Hashable {
    var index: Int
    var name: String
    var kind: String
    var role: String
    var available: Bool
    var plays: [[Double]]?                       // where it plays: [start bar, end bar] stretches
    var id: Int { index }

    /// does it play anywhere in start..<start+bars
    func plays(from start: Double, bars: Double) -> Bool {
        (plays ?? []).contains { $0.count == 2 && $0[1] > start && $0[0] < start + bars }
    }
    /// the bar it first plays at
    var firstBar: Double? { plays?.first?.first }
}

struct ClipInfo: Decodable, Hashable {
    var start: Double, end: Double, name: String
    var pattern: Int                              // the pattern it plays, -1 for audio
    init(from decoder: Decoder) throws {
        var c = try decoder.unkeyedContainer()
        start = try c.decode(Double.self)
        end = try c.decode(Double.self)
        name = try c.decode(String.self)
        pattern = c.isAtEnd ? -1 : try c.decode(Int.self)
    }
}

struct TrackInfo: Decodable, Identifiable, Hashable {
    var index: Int
    var name: String
    var channels: [Int]
    var clips: [ClipInfo]
    var id: Int { index }
}

struct PatternInfo: Decodable, Identifiable, Hashable {
    var id: Int
    var name: String
    var channels: [Int]
    var notes: Int?
}

struct VoiceInfo: Decodable, Identifiable, Hashable {
    var text: String
    var path: String
    var id: String { path }
}

enum Role: String, CaseIterable {
    case drums, melodic, loop, fx, tag, other
    var title: String {
        switch self {
        case .drums: "Drums"
        case .melodic: "Melodies & synths"
        case .loop: "Loops & audio"
        case .fx: "FX & transitions"
        case .tag: "Tags"
        case .other: "Other"
        }
    }
}
