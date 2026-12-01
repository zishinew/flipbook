import AppKit
import SwiftUI
import UniformTypeIdentifiers

let flpType = UTType(filenameExtension: "flp") ?? .data

struct SettingsEditor: View {
    @Environment(Studio.self) private var studio

    var body: some View {
        let t = studio.topBinding
        let s = t.wrappedValue
        VStack(alignment: .leading, spacing: 34) {
            VStack(alignment: .leading, spacing: 10) {
                Text("PROJECT").font(Theme.font(11, .semibold)).tracking(1.4).foregroundStyle(Theme.pink)
                Text(studio.info?.name ?? "Project settings").font(Theme.font(30, .medium))
                if let i = studio.info {
                    Text("\(Int(i.tempo)) BPM · \(Int(i.song_bars)) bars · \(i.channels.count) sounds · \(i.tracks.count) tracks")
                        .font(Theme.font(14)).foregroundStyle(Theme.muted)
                }
            }
            EditorSection(title: "Files") {
                Field(label: "FL project") {
                    PathRow(path: s.str("project"), empty: "None") { chooseProject(studio) }
                }
                Field(label: "Stems folder", help: "FL's File > Export > Wave, with \u{201C}Split mixer tracks\u{201D}. Left empty, it's found next to the project.") {
                    PathRow(path: s.str("stems"), empty: "Found automatically", clear: s.str("stems") == nil ? nil : {
                        t.wrappedValue.removeValue(forKey: "stems")
                        Task { await studio.inspect() }
                    }) { chooseStems(studio) }
                }
                Field(label: "Render to", help: "Where Render video saves the MP4. You choose it the first time you render; change it here, with Video \u{25B8} Render Video As\u{2026} (\u{21E7}\u{2318}R), or by right-clicking Render video.") {
                    PathRow(path: studio.chosenVideoURL?.path, empty: "Asked the first time you render") { chooseVideo(studio) }
                }
                if let m = studio.info?.missing_samples, !m.isEmpty {
                    Field(label: "Missing samples", note: "Their sounds are silent. Export stems or put the samples back.") {
                        Text(m.joined(separator: ", ")).font(Theme.font(13)).foregroundStyle(Theme.pinkDeep)
                    }
                }
                if let e = studio.infoError {
                    Field(label: "Problem") { Text(e).font(Theme.font(12)).foregroundStyle(Theme.pinkDeep) }
                }
            }
            EditorSection(title: "Video") {
                Field(label: "Frame rate") {
                    Segments(selection: t.number("fps", 60), options: [(30.0, "30 fps"), (60.0, "60 fps")])
                }
                Field(label: "Quality", help: "Draft encodes much faster, for checking.") {
                    Segments(selection: Binding(get: { s.str("x264_preset") == "veryfast" ? "draft" : "final" }, set: { v in
                        if v == "draft" {
                            t.wrappedValue["x264_preset"] = .string("veryfast")
                            t.wrappedValue["crf"] = .number(21)
                        } else {
                            t.wrappedValue.removeValue(forKey: "x264_preset")
                            t.wrappedValue.removeValue(forKey: "crf")
                        }
                    }), options: [("final", "Final"), ("draft", "Draft")])
                }
                Field(label: "Master chain", help: "Sections that play only some sounds (the drums, one synth) go through a copy of your master's clipping, fitted from the exported master. Full-mix sections are your master already.") {
                    Toggle("Run everything through my master chain", isOn: t.flag("master", true)).toggleStyle(.square).font(Theme.font(13))
                }
                Field(label: "Hand-drawn boil", help: "Every line wobbles a little, redrawn ten times a second.") {
                    Toggle("On", isOn: t.flag("boil", true)).toggleStyle(.square).font(Theme.font(13))
                }
                Field(label: "Peeking eye", help: "Your logo's eye peeks in from an edge every few seconds, blinks and looks around, only where nothing is drawn.") {
                    VStack(alignment: .leading, spacing: 8) {
                        Toggle("On", isOn: t.flag("peek_eye", true)).toggleStyle(.square).font(Theme.font(13))
                        if t.wrappedValue.flag("peek_eye") ?? true {
                            ValueSlider(value: t.number("peek_size", 300, dropDefault: true), range: 160...520, step: 10,
                                        defaultValue: 300, unit: "px")
                        }
                    }
                }
            }
            EditorSection(title: "Between scenes") {
                Field(label: "Silence") {
                    ValueSlider(value: t.number("gap", 0.4), range: 0...2, step: 0.05, defaultValue: 0.4, unit: "s")
                }
                Field(label: "Fade out") {
                    ValueSlider(value: t.number("fade", 0.3), range: 0...2, step: 0.05, defaultValue: 0.3, unit: "s")
                }
                Field(label: "Fade in") {
                    ValueSlider(value: t.number("fade_in", 0.05), range: 0...1, step: 0.01, defaultValue: 0.05, unit: "s")
                }
            }
        }
    }
}

struct PathRow: View {
    let path: String?
    let empty: String
    var clear: (() -> Void)? = nil
    let choose: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Text(path.map { ($0 as NSString).abbreviatingWithTildeInPath } ?? empty)
                .font(Theme.font(13)).foregroundStyle(path == nil ? Theme.faint : Theme.ink)
                .lineLimit(1).truncationMode(.middle)
                .frame(maxWidth: 380, alignment: .leading)
                .help(path ?? "")
            Button("Choose…", action: choose).buttonStyle(FlatButtonStyle())
            if let clear { Button("Clear", action: clear).buttonStyle(.quiet) }
        }
    }
}

// MARK: panels

func chooseProject(_ studio: Studio) {
    let p = NSOpenPanel()
    p.allowedContentTypes = [flpType]
    p.message = "Choose the FL Studio project this plan is for"
    if p.runModal() == .OK, let u = p.url {
        studio.top["project"] = .string(u.path)
        Task { await studio.inspect() }
    }
}

func chooseStems(_ studio: Studio) {
    let p = NSOpenPanel()
    p.canChooseDirectories = true
    p.canChooseFiles = false
    p.message = "Choose the folder with the FL stem exports"
    if p.runModal() == .OK, let u = p.url {
        studio.top["stems"] = .string(u.path)
        Task { await studio.inspect() }
    }
}

/// where the video goes: kept in the plan, so the next render (and the next time you open it) goes there too
@discardableResult
func chooseVideo(_ studio: Studio, rendering: Bool = false) -> Bool {
    let p = NSSavePanel()
    p.allowedContentTypes = [.mpeg4Movie]
    p.canCreateDirectories = true
    p.isExtensionHidden = false
    p.title = rendering ? "Render Video" : "Render To"
    p.message = "Choose where to save the video."
    p.prompt = rendering ? "Render" : "Choose"
    p.nameFieldStringValue = studio.defaultVideoURL.lastPathComponent
    p.directoryURL = studio.defaultVideoURL.deletingLastPathComponent()
    guard p.runModal() == .OK, let u = p.url else { return false }
    studio.top["video"] = .string(u.path)
    studio.videoURL = u
    return true
}

/// Render video: the first time (or when the folder it went to is gone, or `choosing`), ask where it goes
func renderVideo(_ studio: Studio, choosing: Bool = false) {
    guard !studio.busy, studio.hasPlan else { return }
    let folderGone = studio.chosenVideoURL.map {
        !FileManager.default.fileExists(atPath: $0.deletingLastPathComponent().path)
    } ?? true
    if choosing || folderGone {
        guard chooseVideo(studio, rendering: true) else { return }
    }
    studio.render()
}

func openPlanPanel(_ studio: Studio) {
    let p = NSOpenPanel()
    p.allowedContentTypes = [.json, flpType]
    p.message = "Open a tutorial plan (.json), or an FL project (.flp) to start a new one"
    if p.runModal() == .OK, let u = p.url { studio.open(u) }
}

func newFromProjectPanel(_ studio: Studio) {
    let p = NSOpenPanel()
    p.allowedContentTypes = [flpType]
    p.message = "Choose an FL Studio project: the app plans the scenes for you"
    if p.runModal() == .OK, let u = p.url { studio.open(u) }
}

@discardableResult
func savePlan(_ studio: Studio, as: Bool = false) -> Bool {
    if !`as`, let u = studio.planURL {
        do { try studio.save(to: u); return true } catch { studio.alert = error.localizedDescription; return false }
    }
    let p = NSSavePanel()
    p.allowedContentTypes = [.json]
    let flp = URL(fileURLWithPath: studio.projectPath ?? NSHomeDirectory())
    p.nameFieldStringValue = studio.planURL?.lastPathComponent ?? (flp.deletingPathExtension().lastPathComponent + " tutorial.json")
    p.directoryURL = studio.planURL?.deletingLastPathComponent() ?? flp.deletingLastPathComponent()
    guard p.runModal() == .OK, let u = p.url else { return false }
    do { try studio.save(to: u); return true } catch { studio.alert = error.localizedDescription; return false }
}
