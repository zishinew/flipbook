// heard <audio file>: what macOS's on-device dictation model hears in a voice line, word by word.
// Prints one JSON line: {"words": [{"w": "how", "s": 0.36, "e": 0.48}, ...]} (seconds into the file).
// Uses only the speech models already on the Mac; it never downloads one (exits 2 if none is installed).
// Built and cached on first use by fltut/audio.py (swiftc -O heard.swift).
import AVFoundation
import Foundation
import Speech

struct Word: Encodable { let w: String; let s: Double; let e: Double }
struct Out: Encodable { let words: [Word]; let model: String }

func fail(_ msg: String, _ code: Int32) -> Never {
    FileHandle.standardError.write((msg + "\n").data(using: .utf8)!)
    exit(code)
}

func words(_ text: AttributedString) -> [Word] {
    text.runs.compactMap { run in
        guard let r = run.audioTimeRange else { return nil }
        let w = String(text[run.range].characters).trimmingCharacters(in: .whitespacesAndNewlines)
        return w.isEmpty ? nil : Word(w: w, s: r.start.seconds, e: r.end.seconds)
    }
}

func transcribe(_ url: URL) async throws -> Out {
    let want = Locale(identifier: "en-US")
    // dictation's word times sit tighter on the sound than the long-form transcriber's
    let dictation = await DictationTranscriber.installedLocales
    if let loc = dictation.first(where: { $0.identifier(.bcp47) == "en-US" }) ?? dictation.first(where: { $0.language.languageCode == "en" }) {
        let t = DictationTranscriber(locale: loc, contentHints: [], transcriptionOptions: [], reportingOptions: [],
                                     attributeOptions: [.audioTimeRange])
        return Out(words: try await run(SpeechAnalyzer(modules: [t]), t.results.map { words($0.text) }, url), model: "dictation")
    }
    let speech = await SpeechTranscriber.installedLocales
    if let loc = await SpeechTranscriber.supportedLocale(equivalentTo: want),
       speech.contains(where: { $0.identifier(.bcp47) == loc.identifier(.bcp47) }) {
        let t = SpeechTranscriber(locale: loc, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
        return Out(words: try await run(SpeechAnalyzer(modules: [t]), t.results.map { words($0.text) }, url), model: "speech")
    }
    fail("no English speech model is installed", 2)
}

func run<S: AsyncSequence & Sendable>(_ analyzer: SpeechAnalyzer, _ results: S, _ url: URL) async throws -> [Word]
    where S.Element == [Word] {
    let file = try AVAudioFile(forReading: url)
    let reader = Task { () -> [Word] in
        var out: [Word] = []
        for try await ws in results { out += ws }
        return out
    }
    if let last = try await analyzer.analyzeSequence(from: file) {
        try await analyzer.finalizeAndFinish(through: last)
    } else {
        await analyzer.cancelAndFinishNow()
    }
    return try await reader.value
}

guard CommandLine.arguments.count > 1 else { fail("usage: heard <audio file>", 64) }
let url = URL(fileURLWithPath: CommandLine.arguments[1])
let done = DispatchSemaphore(value: 0)
Task {
    do {
        let out = try await transcribe(url)
        print(String(data: try JSONEncoder().encode(out), encoding: .utf8)!)
    } catch {
        fail("\(error)", 1)
    }
    done.signal()
}
done.wait()
