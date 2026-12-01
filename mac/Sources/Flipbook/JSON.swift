import Foundation

/// A plan is plain JSON. Scenes stay dictionaries so any key the app doesn't know about survives
/// a round trip untouched.
enum JSON: Codable, Equatable, Hashable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([JSON])
    case object([String: JSON])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let b = try? c.decode(Bool.self) { self = .bool(b) }
        else if let d = try? c.decode(Double.self) { self = .number(d) }
        else if let s = try? c.decode(String.self) { self = .string(s) }
        else if let a = try? c.decode([JSON].self) { self = .array(a) }
        else { self = .object(try c.decode([String: JSON].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let b): try c.encode(b)
        case .number(let d):
            // whole numbers go out as ints, so Python reads bar 8 as 8, not 8.0
            if d.rounded() == d, abs(d) < 1e15 { try c.encode(Int(d)) } else { try c.encode(d) }
        case .string(let s): try c.encode(s)
        case .array(let a): try c.encode(a)
        case .object(let o): try c.encode(o)
        }
    }

    var string: String? { if case .string(let s) = self { return s }; return nil }
    var double: Double? { if case .number(let d) = self { return d }; return nil }
    var int: Int? { double.map { Int($0) } }
    var bool: Bool? { if case .bool(let b) = self { return b }; return nil }
    var array: [JSON]? { if case .array(let a) = self { return a }; return nil }
    var object: [String: JSON]? { if case .object(let o) = self { return o }; return nil }
    var ints: [Int]? { array?.compactMap(\.int) }
    var doubles: [Double]? { array?.compactMap(\.double) }

    static func ints(_ xs: [Int]) -> JSON { .array(xs.map { .number(Double($0)) }) }
    static func doubles(_ xs: [Double]) -> JSON { .array(xs.map { .number($0) }) }

    static func encodePretty(_ v: some Encodable) throws -> Data {
        let e = JSONEncoder()
        e.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        return try e.encode(v)
    }
}

typealias Dict = [String: JSON]

extension Dictionary where Key == String, Value == JSON {
    func str(_ k: String) -> String? { self[k]?.string }
    func num(_ k: String) -> Double? { self[k]?.double }
    func flag(_ k: String) -> Bool? { self[k]?.bool }
}
