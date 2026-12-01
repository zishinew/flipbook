import Foundation

/// Runs the Python renderer (`python3 -m fltut ...`) that does the actual work.
enum Backend {
    /// the videoplugin folder (holds the fltut package): baked into the .app's Info.plist by
    /// make_mac_app.sh, else found from this source file's location (swift run)
    static let repo: URL = {
        if let s = Bundle.main.object(forInfoDictionaryKey: "FLTRepoRoot") as? String,
           FileManager.default.fileExists(atPath: s + "/fltut/__main__.py") {
            return URL(fileURLWithPath: s)
        }
        var u = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { u.deleteLastPathComponent() }      // mac/Sources/Flipbook/x.swift
        return u
    }()

    static let python: String = {
        var c: [String] = []
        if let s = Bundle.main.object(forInfoDictionaryKey: "FLTPython") as? String { c.append(s) }
        c += ["/Library/Frameworks/Python.framework/Versions/3.12/bin/python3",
              "/opt/homebrew/bin/python3", "/usr/local/bin/python3", "/usr/bin/python3"]
        return c.first { FileManager.default.isExecutableFile(atPath: $0) } ?? "/usr/bin/python3"
    }()

    static var voicesDir: URL { repo.appendingPathComponent("fltut/voices") }

    static func process(_ args: [String]) -> Process {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: python)
        p.arguments = ["-m", "fltut"] + args
        p.currentDirectoryURL = repo
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + (env["PATH"] ?? "/usr/bin:/bin")
        env["PYTHONUNBUFFERED"] = "1"
        p.environment = env
        return p
    }

    struct Failure: LocalizedError {
        let message: String
        var errorDescription: String? { message }
    }

    /// run to completion, returning stdout
    static func run(_ args: [String]) async throws -> String {
        let p = process(args)
        let out = Pipe(), err = Pipe()
        p.standardOutput = out
        p.standardError = err
        return try await withCheckedThrowingContinuation { cont in
            var o = Data(), e = Data()
            let q = DispatchQueue(label: "fltut.run")
            out.fileHandleForReading.readabilityHandler = { h in let d = h.availableData; q.sync { o.append(d) } }
            err.fileHandleForReading.readabilityHandler = { h in let d = h.availableData; q.sync { e.append(d) } }
            p.terminationHandler = { p in
                out.fileHandleForReading.readabilityHandler = nil
                err.fileHandleForReading.readabilityHandler = nil
                let restO = out.fileHandleForReading.readDataToEndOfFile()
                let restE = err.fileHandleForReading.readDataToEndOfFile()
                q.sync { o.append(restO); e.append(restE) }
                if p.terminationStatus == 0 {
                    cont.resume(returning: String(decoding: o, as: UTF8.self))
                } else {
                    cont.resume(throwing: Failure(message: lastLines(String(decoding: e, as: UTF8.self))))
                }
            }
            do { try p.run() } catch { cont.resume(throwing: error) }
        }
    }

    /// start a long job: every stdout line goes to `line` (on the main thread); `done` gets nil or
    /// the error text
    @discardableResult
    static func stream(_ args: [String], line: @escaping (String) -> Void,
                       done: @escaping (String?) -> Void) -> Process {
        let p = process(args)
        let out = Pipe(), err = Pipe()
        p.standardOutput = out
        p.standardError = err
        var buf = Data(), errBuf = Data()
        let q = DispatchQueue(label: "fltut.stream")
        func flush(_ d: Data) {
            q.sync {
                buf.append(d)
                while let nl = buf.firstIndex(of: 0x0A) {
                    let s = String(decoding: buf[buf.startIndex..<nl], as: UTF8.self)
                    buf.removeSubrange(buf.startIndex...nl)
                    DispatchQueue.main.async { line(s) }
                }
            }
        }
        out.fileHandleForReading.readabilityHandler = { h in flush(h.availableData) }
        err.fileHandleForReading.readabilityHandler = { h in let d = h.availableData; q.sync { errBuf.append(d) } }
        p.terminationHandler = { p in
            out.fileHandleForReading.readabilityHandler = nil
            err.fileHandleForReading.readabilityHandler = nil
            flush(out.fileHandleForReading.readDataToEndOfFile() + Data([0x0A]))
            let e = q.sync { String(decoding: errBuf, as: UTF8.self) }
            let ok = p.terminationStatus == 0
            let why: String? = ok ? nil : (p.terminationReason == .uncaughtSignal ? "Stopped." : lastLines(e))
            DispatchQueue.main.async { done(why) }
        }
        do { try p.run() } catch { DispatchQueue.main.async { done(error.localizedDescription) } }
        return p
    }

    static func lastLines(_ s: String, _ n: Int = 6) -> String {
        let ls = s.split(separator: "\n").map(String.init).filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
        return ls.suffix(n).joined(separator: "\n").isEmpty ? "Something went wrong." : ls.suffix(n).joined(separator: "\n")
    }
}
