import AppKit
import CoreText
import SwiftUI

/// #ff2d6f on white, Geist: the same identity as the videos.
enum Theme {
    static let pink = Color(red: 1, green: 45 / 255, blue: 111 / 255)
    static let pinkDeep = Color(red: 212 / 255, green: 19 / 255, blue: 76 / 255)
    static let pinkWash = Color(red: 1, green: 45 / 255, blue: 111 / 255).opacity(0.08)
    static let ink = Color(white: 0.09)
    static let muted = Color(white: 0.46)
    static let faint = Color(white: 0.58)
    static let hair = Color(white: 0.9)
    static let rail = Color(white: 0.972)
    static let clip = Color(white: 0.8)
    static let field = Color(white: 0.955)          // the ground of fields and unselected segments

    private static var geist = false

    static func registerFonts() {
        let candidates = [Bundle.main.url(forResource: "Geist-wght", withExtension: "woff2"),
                          Backend.repo.appendingPathComponent("fltut/assets/fonts/Geist-wght.woff2")]
        for case let u? in candidates where FileManager.default.fileExists(atPath: u.path) {
            var err: Unmanaged<CFError>?
            if CTFontManagerRegisterFontsForURL(u as CFURL, .process, &err) || NSFont(name: "Geist-Regular", size: 12) != nil {
                geist = true
                return
            }
        }
    }

    static func font(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        geist ? .custom("Geist", size: size).weight(weight) : .system(size: size, weight: weight)
    }

    static let mono = Font.system(size: 12, design: .monospaced)
    static let hover = Color(white: 0.925)          // a field or segment under the pointer
    static let labelWidth: CGFloat = 128
    static let sliderWidth: CGFloat = 220
}

/// the app's few movements: quick, settling, never bouncy
enum Motion {
    static let snappy = Animation.spring(response: 0.3, dampingFraction: 0.88)
    static let quick = Animation.easeOut(duration: 0.12)
    static let fade = Animation.easeOut(duration: 0.18)
}

extension AnyTransition {
    /// something that opens up under a control: fades in from a few points above
    static var reveal: AnyTransition { .opacity.combined(with: .offset(y: -6)) }
}

// MARK: layout pieces (flat: type and whitespace, no boxes; one accent; help lives in tooltips)

struct EditorSection<Content: View>: View {
    let title: String
    var trailing: AnyView? = nil
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if !title.isEmpty || trailing != nil {
                HStack(alignment: .firstTextBaseline) {
                    Text(title.uppercased())
                        .font(Theme.font(11, .semibold)).tracking(1.2)
                        .foregroundStyle(Theme.muted)
                    Spacer()
                    trailing
                }
            }
            content
        }
    }
}

/// a labelled row. `help` says what it does, quietly under the control (as the web app has it);
/// `note` is for things you need to see now (a warning, what was found), in pink
struct Field<Content: View>: View {
    let label: String
    var help: String? = nil
    var note: String? = nil
    @ViewBuilder var content: Content

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 16) {
            Text(label)
                .font(Theme.font(13))
                .foregroundStyle(Theme.muted)
                .frame(width: Theme.labelWidth, alignment: .leading)
            VStack(alignment: .leading, spacing: 6) {
                content
                if let note {
                    Text(note).font(Theme.font(11.5)).foregroundStyle(Theme.pinkDeep)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let help, !help.isEmpty {
                    Text(help).font(Theme.font(11.5)).foregroundStyle(Theme.muted)
                        .lineSpacing(1.5)
                        .frame(maxWidth: 440, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .transition(.opacity)
                }
            }
            Spacer(minLength: 0)
        }
    }
}

/// settings most people leave alone, folded under a quiet line ("Fine-tune ›"). A pink dot on the
/// line when one of them is off its default, so a change never hides
struct Folded<Content: View>: View {
    let title: String
    @Binding var open: Bool
    var changed = false
    @ViewBuilder var content: Content
    @State private var hover = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Button { withAnimation(Motion.snappy) { open.toggle() } } label: {
                HStack(spacing: 7) {
                    Image(systemName: "chevron.right").font(.system(size: 9, weight: .bold))
                        .rotationEffect(.degrees(open ? 90 : 0))
                    Text(title).font(Theme.font(12.5, .medium))
                    if changed && !open { Circle().fill(Theme.pink).frame(width: 5, height: 5) }
                }
                .foregroundStyle(hover ? Theme.ink : Theme.muted)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .onHover { h in withAnimation(Motion.quick) { hover = h } }
            .accessibilityValue(open ? "open" : "closed")
            if open {
                VStack(alignment: .leading, spacing: 14) { content }
                    .transition(.reveal)
            }
        }
    }
}

/// flat text tabs: the selected one in ink over a pink rule, on one hairline
struct TabStrip<T: Hashable>: View {
    @Binding var selection: T
    let tabs: [(T, String)]
    @Namespace private var ns
    @State private var hovered: T?

    var body: some View {
        HStack(spacing: 26) {
            ForEach(tabs, id: \.0) { tab, name in
                let on = selection == tab
                Button { withAnimation(Motion.snappy) { selection = tab } } label: {
                    VStack(spacing: 8) {
                        Text(name).font(Theme.font(13, .medium))
                            .foregroundStyle(on ? Theme.ink : hovered == tab ? Theme.ink.opacity(0.75) : Theme.muted)
                        ZStack {
                            if on { Rectangle().fill(Theme.pink).matchedGeometryEffect(id: "rule", in: ns) }
                        }
                        .frame(height: 2)
                    }
                    .fixedSize()
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .onHover { h in withAnimation(Motion.quick) { hovered = h ? tab : (hovered == tab ? nil : hovered) } }
                .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
            }
            Spacer(minLength: 0)
        }
        .background(alignment: .bottom) { Rectangle().fill(Theme.hair).frame(height: 1) }
    }
}

/// the app's one link look: accent text, no system blue (`quiet`: grey, for secondary actions)
struct TextButtonStyle: ButtonStyle {
    var quiet = false
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Theme.font(12, .medium))
            .foregroundStyle(!enabled ? Theme.faint
                             : quiet ? (configuration.isPressed ? Theme.ink : Theme.muted)
                             : (configuration.isPressed ? Theme.pinkDeep : Theme.pink))
            .opacity(configuration.isPressed ? 0.75 : 1)
            .contentShape(Rectangle())
            .animation(Motion.quick, value: configuration.isPressed)
    }
}

extension ButtonStyle where Self == TextButtonStyle {
    static var text: TextButtonStyle { TextButtonStyle() }
    static var quiet: TextButtonStyle { TextButtonStyle(quiet: true) }
}

// MARK: the control set: square, flat, ink for what's chosen and pink for what's on

/// a flat segmented choice: the chosen one in ink
struct Segments<T: Hashable>: View {
    @Binding var selection: T
    let options: [(T, String)]
    @Environment(\.isEnabled) private var enabled
    @Namespace private var ns
    @State private var hovered: Int?

    var body: some View {
        HStack(spacing: 2) {
            ForEach(Array(options.enumerated()), id: \.offset) { i, o in
                let on = o.0 == selection
                Button { withAnimation(Motion.snappy) { selection = o.0 } } label: {
                    Text(o.1).font(Theme.font(12, .medium))
                        .foregroundStyle(on ? Color.white : Theme.ink.opacity(0.72))
                        .padding(.horizontal, 11).frame(height: 24)
                        .background {
                            ZStack {
                                Rectangle().fill(hovered == i ? Theme.hover : Theme.field)
                                if on { Rectangle().fill(Theme.ink).matchedGeometryEffect(id: "on", in: ns) }
                            }
                        }
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .onHover { h in withAnimation(Motion.quick) { hovered = h ? i : (hovered == i ? nil : hovered) } }
                .accessibilityLabel(o.1)
                .accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
            }
        }
        .fixedSize()
        .opacity(enabled ? 1 : 0.45)
    }
}

/// a flat pop-up choice: the value on a light grey ground, its menu ticks the current one
struct FlatPicker<T: Hashable>: View {
    @Binding var selection: T
    let options: [(T, String)]
    var width: CGFloat? = nil
    @State private var hover = false

    var body: some View {
        let current = options.first { $0.0 == selection }?.1 ?? ""
        Menu {
            ForEach(Array(options.enumerated()), id: \.offset) { _, o in
                Toggle(o.1, isOn: Binding(get: { o.0 == selection }, set: { if $0 { selection = o.0 } }))
            }
        } label: {
            HStack(spacing: 8) {
                Text(current).font(Theme.font(13)).foregroundStyle(Theme.ink).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: 6)
                Image(systemName: "chevron.up.chevron.down").font(.system(size: 8.5, weight: .bold)).foregroundStyle(Theme.muted)
            }
            .padding(.horizontal, 8).frame(height: 24)
            .frame(width: width)
            .background(hover ? Theme.hover : Theme.field)
            .contentShape(Rectangle())
        }
        .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden)
        .fixedSize()
        .onHover { h in withAnimation(Motion.quick) { hover = h } }
    }
}

/// a square checkbox, pink when ticked
struct SquareCheckboxStyle: ToggleStyle {
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        Button { configuration.isOn.toggle() } label: {
            HStack(spacing: 8) {
                ZStack {
                    Rectangle().fill(configuration.isOn ? Theme.pink : Color.white)
                    Rectangle().strokeBorder(configuration.isOn ? Theme.pink : Color(white: 0.74), lineWidth: 1.2)
                    if configuration.isOn {
                        Image(systemName: "checkmark").font(.system(size: 8.5, weight: .heavy)).foregroundStyle(.white)
                            .transition(.scale(scale: 0.4).combined(with: .opacity))
                    }
                }
                .frame(width: 14, height: 14)
                .animation(Motion.snappy, value: configuration.isOn)
                configuration.label
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .opacity(enabled ? 1 : 0.4)
        .accessibilityRepresentation { Toggle(isOn: configuration.$isOn) { configuration.label } }
    }
}

extension ToggleStyle where Self == SquareCheckboxStyle {
    static var square: SquareCheckboxStyle { SquareCheckboxStyle() }
}

/// a flat text field on a light grey ground
struct BoxFieldStyle: TextFieldStyle {
    func _body(configuration: TextField<Self._Label>) -> some View {
        BoxField { configuration.textFieldStyle(.plain) }
    }
}

/// the box's ground, with a pink rule under it while you type in it
private struct BoxField<Content: View>: View {
    @ViewBuilder var content: Content
    @FocusState private var focused: Bool

    var body: some View {
        content
            .focused($focused)
            .padding(.horizontal, 7).frame(height: 24)
            .background(Theme.field)
            .overlay(alignment: .bottom) {
                Rectangle().fill(Theme.pink).frame(height: 1.5)
                    .scaleEffect(x: focused ? 1 : 0, anchor: .center)
                    .opacity(focused ? 1 : 0)
            }
            .animation(Motion.snappy, value: focused)
    }
}

extension TextFieldStyle where Self == BoxFieldStyle {
    static var box: BoxFieldStyle { BoxFieldStyle() }
}

/// a hairline track, pink up to the value, an ink bar for the thumb
struct FlatSlider: View {
    @Binding var value: Double
    var range: ClosedRange<Double>
    var step: Double? = nil
    /// a drag starts (true) and ends (false)
    var onDrag: ((Bool) -> Void)? = nil
    @State private var hover = false
    @State private var dragging = false

    var body: some View {
        GeometryReader { g in
            let w = max(1, g.size.width)
            let f = CGFloat((min(range.upperBound, max(range.lowerBound, value)) - range.lowerBound)
                            / max(1e-9, range.upperBound - range.lowerBound))
            ZStack(alignment: .leading) {
                Rectangle().fill(Color(white: 0.86)).frame(height: 2)
                Rectangle().fill(Theme.pink).frame(width: w * f, height: 2)
                let big = hover || dragging
                Rectangle().fill(dragging ? Theme.pinkDeep : Theme.ink)
                    .frame(width: big ? 4 : 3, height: big ? 18 : 14)
                    .offset(x: min(w - (big ? 4 : 3), max(0, w * f - (big ? 2 : 1.5))))
                    .animation(Motion.quick, value: big)
            }
            .frame(width: w, height: 20)
            .contentShape(Rectangle())
            .gesture(DragGesture(minimumDistance: 0)
                .onChanged { v in
                    if !dragging { dragging = true; onDrag?(true) }
                    set(Double(v.location.x / w))
                }
                .onEnded { _ in dragging = false; onDrag?(false) })
            .onContinuousHover {
                if case .active = $0 { hover = true; NSCursor.pointingHand.set() } else { hover = false; NSCursor.arrow.set() }
            }
        }
        .frame(height: 20)
        .accessibilityElement()
        .accessibilityValue(String(format: "%g", value))
        .accessibilityAdjustableAction { dir in
            let st = step ?? (range.upperBound - range.lowerBound) / 20
            value = min(range.upperBound, max(range.lowerBound, value + (dir == .increment ? st : -st)))
        }
    }

    private func set(_ frac: Double) {
        var v = range.lowerBound + (range.upperBound - range.lowerBound) * min(1, max(0, frac))
        if let step { v = (v / step).rounded() * step }
        value = min(range.upperBound, max(range.lowerBound, v))
    }
}

/// back to the default: a small grey arrow that only shows while the value is off it
struct ResetButton: View {
    var help = "Reset to the default"
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(systemName: "arrow.counterclockwise").font(.system(size: 11, weight: .semibold))
        }
        .buttonStyle(.quiet)
        .help(help)
    }
}

extension View {
    /// Return starts a new line in a multi-line TextField (what Option-Return does) instead of ending the edit
    func returnStartsNewLine() -> some View { modifier(ReturnStartsNewLine()) }
}

/// (SwiftUI's TextField takes Return before .onKeyPress sees it, so this watches the keys while it's edited)
private struct ReturnStartsNewLine: ViewModifier {
    @FocusState private var editing: Bool
    @State private var monitor: Any?

    func body(content: Content) -> some View {
        content
            .focused($editing)
            .onChange(of: editing) { _, on in on ? watch() : stop() }
            .onDisappear { stop() }
    }

    private func watch() {
        guard monitor == nil else { return }
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { e in
            guard e.keyCode == 36 || e.keyCode == 76,          // Return, Enter
                  e.modifierFlags.intersection([.shift, .command, .option, .control]).isEmpty,
                  let editor = e.window?.firstResponder as? NSTextView, editor.isFieldEditor else { return e }
            editor.insertNewlineIgnoringFieldEditor(nil)
            return nil
        }
    }

    private func stop() {
        if let m = monitor { NSEvent.removeMonitor(m) }
        monitor = nil
    }
}

/// a number with stepper arrows and a unit
struct NumberField: View {
    @Binding var value: Double
    var range: ClosedRange<Double>
    var step: Double = 1
    var unit: String = ""
    var width: CGFloat = 54

    var body: some View {
        HStack(spacing: 6) {
            TextField("", value: Binding(get: { value }, set: { value = min(range.upperBound, max(range.lowerBound, $0)) }),
                      format: .number.precision(.fractionLength(0...3)))
                .textFieldStyle(.box)
                .multilineTextAlignment(.trailing)
                .frame(width: width)
            FlatStepper(value: $value, range: range, step: step)
            if !unit.isEmpty { Text(unit).font(Theme.font(13)).foregroundStyle(Theme.muted) }
        }
    }
}

/// − and + as two flat squares, in place of the system's rounded stepper
struct FlatStepper: View {
    @Binding var value: Double
    var range: ClosedRange<Double>
    var step: Double = 1

    var body: some View {
        HStack(spacing: 2) {
            button("minus", value - step, value > range.lowerBound)
            button("plus", value + step, value < range.upperBound)
        }
        .accessibilityElement()
        .accessibilityValue(String(format: "%g", value))
        .accessibilityAdjustableAction { d in
            value = min(range.upperBound, max(range.lowerBound, d == .increment ? value + step : value - step))
        }
    }

    private func button(_ icon: String, _ to: Double, _ on: Bool) -> some View {
        Button { value = min(range.upperBound, max(range.lowerBound, to)) } label: {
            Image(systemName: icon).font(.system(size: 9, weight: .bold))
                .frame(width: 22, height: 24)
        }
        .buttonStyle(FieldButtonStyle()).foregroundStyle(on ? Theme.ink : Theme.faint).disabled(!on)
        .buttonRepeatBehavior(.enabled)
    }
}

/// a square on the field ground that darkens under the pointer and when pressed
struct FieldButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        FieldButton(configuration: configuration)
    }

    private struct FieldButton: View {
        let configuration: ButtonStyleConfiguration
        @State private var hover = false
        @Environment(\.isEnabled) private var enabled

        var body: some View {
            configuration.label
                .background(configuration.isPressed ? Color(white: 0.88) : hover && enabled ? Theme.hover : Theme.field)
                .contentShape(Rectangle())
                .onHover { h in withAnimation(Motion.quick) { hover = h } }
                .animation(Motion.quick, value: configuration.isPressed)
        }
    }
}

/// slider with its value written next to it and a reset when it's off its default
struct ValueSlider: View {
    @Binding var value: Double
    var range: ClosedRange<Double>
    var step: Double? = nil
    var defaultValue: Double? = nil
    /// set: the value is typed into a field with this unit instead of written out by `format`
    var unit: String? = nil
    var format: (Double) -> String = { String(format: "%g", $0) }

    var body: some View {
        HStack(spacing: 12) {
            Group {
                FlatSlider(value: $value, range: range, step: step)
            }
            .frame(width: Theme.sliderWidth)
            if let unit {
                HStack(spacing: 4) {
                    TextField("", value: Binding(get: { value }, set: { value = min(range.upperBound, max(range.lowerBound, $0)) }),
                              format: .number.precision(.fractionLength(0...2)))
                        .textFieldStyle(.box)
                        .multilineTextAlignment(.trailing)
                        .font(Theme.font(13, .medium)).monospacedDigit()
                        .frame(width: 52)
                    Text(unit).font(Theme.font(13)).foregroundStyle(Theme.muted)
                }
                .frame(width: 80, alignment: .leading)
            } else {
                Text(format(value))
                    .font(Theme.font(13, .medium)).monospacedDigit()
                    .frame(width: 80, alignment: .leading)
            }
            if let d = defaultValue, abs(value - d) > 1e-6 {
                ResetButton { withAnimation(Motion.snappy) { value = d } }
                    .transition(.scale(scale: 0.6).combined(with: .opacity))
            }
        }
        .animation(Motion.quick, value: defaultValue.map { abs(value - $0) > 1e-6 } ?? false)
    }
}

/// a frequency on a log slider with the Hz typed beside it; at `offAt` (an end of the range) it reads Off
struct FreqSlider: View {
    @Binding var value: Double
    var range: ClosedRange<Double>
    var offAt: Double? = nil
    var defaultValue: Double? = nil

    private var off: Bool { offAt.map { abs(value - $0) < 0.5 } ?? false }

    var body: some View {
        HStack(spacing: 12) {
            FlatSlider(value: Binding(get: { log10(min(range.upperBound, max(range.lowerBound, value))) },
                                      set: { value = Self.snap(pow(10, $0), range) }),
                       range: log10(range.lowerBound)...log10(range.upperBound))
                .frame(width: Theme.sliderWidth)
            HStack(spacing: 4) {
                if off {
                    Text("Off").font(Theme.font(13, .medium)).foregroundStyle(Theme.faint)
                        .frame(width: 52, alignment: .trailing)
                } else {
                    TextField("", value: Binding(get: { value }, set: { value = min(range.upperBound, max(range.lowerBound, $0)) }),
                              format: .number.precision(.fractionLength(0)))
                        .textFieldStyle(.box)
                        .multilineTextAlignment(.trailing)
                        .font(Theme.font(13, .medium)).monospacedDigit()
                        .frame(width: 52)
                }
                Text("Hz").font(Theme.font(13)).foregroundStyle(off ? Theme.faint : Theme.muted)
            }
            .frame(width: 80, alignment: .leading)
            if let d = defaultValue, abs(value - d) > 0.5 {
                ResetButton(help: offAt == d ? "Turn off" : "Reset to the default") { withAnimation(Motion.snappy) { value = d } }
                    .transition(.scale(scale: 0.6).combined(with: .opacity))
            }
        }
        .animation(Motion.quick, value: defaultValue.map { abs(value - $0) > 0.5 } ?? false)
    }

    /// round to what a person would type: 87, 240, 1450, 12500
    static func snap(_ f: Double, _ r: ClosedRange<Double>) -> Double {
        let s: Double = f < 100 ? 1 : f < 1000 ? 5 : f < 10000 ? 50 : 500
        return min(r.upperBound, max(r.lowerBound, (f / s).rounded() * s))
    }
}

struct PinkButtonStyle: ButtonStyle {
    /// the top bar's: a little shorter
    var compact = false

    func makeBody(configuration: Configuration) -> some View { Look(configuration: configuration, compact: compact) }

    private struct Look: View {
        let configuration: ButtonStyleConfiguration
        let compact: Bool
        @Environment(\.isEnabled) private var enabled
        @State private var hover = false

        var body: some View {
            configuration.label
                .font(Theme.font(compact ? 12.5 : 13, .semibold))
                .foregroundStyle(.white)
                .padding(.horizontal, 14).frame(height: compact ? 26 : 30)
                .background {
                    Rectangle().fill(!enabled ? Theme.faint : configuration.isPressed ? Theme.pinkDeep
                                     : hover ? Color(red: 1, green: 0.27, blue: 0.5) : Theme.pink)
                }
                .scaleEffect(configuration.isPressed ? 0.97 : 1)
                .contentShape(Rectangle())
                .onHover { h in withAnimation(Motion.quick) { hover = h } }
                .animation(Motion.quick, value: configuration.isPressed)
        }
    }
}

struct FlatButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View { Look(configuration: configuration) }

    private struct Look: View {
        let configuration: ButtonStyleConfiguration
        @State private var hover = false

        var body: some View {
            configuration.label
                .font(Theme.font(13, .medium))
                .foregroundStyle(Theme.ink)
                .padding(.horizontal, 12).frame(height: 28)
                .background { Rectangle().fill(configuration.isPressed ? Color(white: 0.86) : hover ? Color(white: 0.915) : Color(white: 0.94)) }
                .scaleEffect(configuration.isPressed ? 0.98 : 1)
                .contentShape(Rectangle())
                .onHover { h in withAnimation(Motion.quick) { hover = h } }
                .animation(Motion.quick, value: configuration.isPressed)
        }
    }
}

func dB(_ v: Double) -> String { v == 0 ? "0 dB" : String(format: "%+.1f dB", v) }
func secs(_ v: Double) -> String { String(format: "%.2g s", v) }
func clock(_ t: Double) -> String { String(format: "%d:%02d", Int(t) / 60, Int(t) % 60) }

// MARK: bindings into a plan dictionary

extension Binding where Value == Dict {
    func text(_ k: String, _ def: String = "") -> Binding<String> {
        Binding<String>(get: { wrappedValue[k]?.string ?? def }, set: { wrappedValue[k] = .string($0) })
    }

    /// a number; set back to `def` drops the key when `dropDefault` (keeps plans tidy)
    func number(_ k: String, _ def: Double, dropDefault: Bool = false) -> Binding<Double> {
        Binding<Double>(get: { wrappedValue[k]?.double ?? def }, set: { v in
            if dropDefault && abs(v - def) < 1e-9 { wrappedValue.removeValue(forKey: k) } else { wrappedValue[k] = .number(v) }
        })
    }

    func flag(_ k: String, _ def: Bool = false, dropFalse: Bool = false) -> Binding<Bool> {
        Binding<Bool>(get: { wrappedValue[k]?.bool ?? def }, set: { v in
            if dropFalse && !v { wrappedValue.removeValue(forKey: k) } else { wrappedValue[k] = .bool(v) }
        })
    }

    func ints(_ k: String) -> Binding<[Int]> {
        Binding<[Int]>(get: { wrappedValue[k]?.ints ?? [] }, set: { wrappedValue[k] = .ints($0.sorted()) })
    }
}
