import SwiftUI

/// Each bar follows the live microphone level with its own gain and response time.
/// Nothing moves sideways, and the slower release smooths pauses between syllables.
struct VoiceMeter {
    private(set) var bars = Array(repeating: 0.0, count: Waveform.peaks.count)
    var heights: [Double] {
        zip(bars, Waveform.peaks).map { Waveform.minimum + $0 * ($1 - Waveform.minimum) }
    }

    mutating func sample(_ level: Double) {
        for i in bars.indices {
            let target = min(1, max(0, level * 1.35))
            let response = (target > bars[i] ? 0.32 : 0.15) * (i.isMultiple(of: 2) ? 1 : 0.65)
            bars[i] += (target - bars[i]) * response
        }
    }
}

@MainActor @Observable
final class Bubble {
    enum Phase: Equatable {
        case idle, recording, transcribing, transcribingAndSubmitting, notice(String)
    }

    private(set) var phase: Phase = .idle
    var meter = VoiceMeter()
    var seconds = 0
    static func timeLabel(_ seconds: Int) -> String {
        String(format: "%d:%02d", seconds / 60, seconds % 60)
    }
    private var dismissal: Task<Void, Never>?
    private let panel: NSPanel = {
        let window = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel],
                             backing: .buffered, defer: false)
        window.level = .statusBar
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.hidesOnDeactivate = false
        window.ignoresMouseEvents = true
        window.isReleasedWhenClosed = false
        return window
    }()

    func show(_ newPhase: Phase) {
        dismissal?.cancel()
        phase = newPhase
        if phase == .idle {
            panel.orderOut(nil)
            panel.contentView = nil
            return
        }
        if phase == .recording {
            meter = VoiceMeter()
            seconds = 0
        }
        let view = NSHostingView(rootView: BubbleView(bubble: self))
        panel.contentView = view
        panel.setContentSize(view.fittingSize)
        if let frame = NSScreen.main?.visibleFrame {
            panel.setFrameOrigin(NSPoint(x: (frame.midX - panel.frame.width / 2).rounded(), y: frame.minY + 16))
        }
        panel.orderFrontRegardless()
        if case .notice = phase {
            dismissal = Task {
                try? await Task.sleep(for: .seconds(4))
                if !Task.isCancelled { show(.idle) }
            }
        }
    }
}

struct BubbleView: View {
    let bubble: Bubble

    private var isNotice: Bool {
        if case .notice = bubble.phase { return true }
        return false
    }

    var body: some View {
        HStack(spacing: 8) {
            switch bubble.phase {
            case .recording:
                let heights = bubble.meter.heights
                HStack(spacing: Waveform.gap) {
                    ForEach(heights.indices, id: \.self) { i in
                        Capsule()
                            .fill(Color.white)
                            .frame(width: Waveform.barWidth, height: heights[i])
                    }
                }
                .frame(height: Waveform.height)
                .animation(.linear(duration: 0.034), value: bubble.meter.bars)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Recording")
                Text(Bubble.timeLabel(bubble.seconds))
                    .font(.system(size: 12, weight: .medium).monospacedDigit())
                    .foregroundStyle(.white.opacity(0.88))
                    .frame(width: 34, alignment: .trailing)
            case .transcribing, .transcribingAndSubmitting:
                ProgressView().controlSize(.small).accessibilityHidden(true)
                Text(bubble.phase == .transcribingAndSubmitting ? "Transcribing & Submitting…" : "Transcribing…")
                    .fixedSize()
            case .notice(let message):
                Text(message)
            case .idle:
                EmptyView()
            }
        }
        .font(.system(size: 13, weight: .medium))
        .foregroundStyle(.white)
        .padding(.horizontal, bubble.phase == .recording ? 12 : 18)
        .frame(minWidth: isNotice ? nil : (bubble.phase == .recording ? 94 : 150))
        .frame(height: bubble.phase == .recording ? 36 : 40)
        .background(Color(white: 0.07).opacity(0.97), in: Capsule())
        .overlay(Capsule().strokeBorder(.white.opacity(0.16)))
        .shadow(color: .black.opacity(0.24), radius: 8, y: 3)
        .environment(\.colorScheme, .dark)
        .padding(16)
        .fixedSize()
    }
}
