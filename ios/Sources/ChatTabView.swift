import SwiftUI
import UIKit

struct ChatTabView: View {
    @ObservedObject var store: LocalStore
    @ObservedObject var speech: SpeechManager
    var onOpenSettings: () -> Void
    var onOpenSiri: () -> Void

    @State private var draft: String = ""
    @State private var isSending: Bool = false
    @State private var stageStatus: String?
    @State private var showHistory: Bool = false
    @State private var copiedId: UUID?

    private let starters = [
        "Plan my 30-min evening workout with no equipment",
        "Explain quantum tunneling in simple spoken terms",
        "Draft a polite text to reschedule coffee to Friday",
        "Compare cooking salmon in an air fryer vs oven",
    ]

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(spacing: 12) {
                            if !store.hasKeychainKey {
                                KeychainBannerCard(onTap: onOpenSettings)
                            }

                            if store.activeSession.messages.isEmpty {
                                emptyState
                            } else {
                                ForEach(store.activeSession.messages) { msg in
                                    MessageBubbleView(
                                        message: msg,
                                        isSpeaking: speech.speakingMessageId == msg.id,
                                        isCopied: copiedId == msg.id,
                                        onSpeak: {
                                            speech.toggleSpeak(messageId: msg.id, text: msg.text)
                                        },
                                        onCopy: {
                                            UIPasteboard.general.string = msg.text
                                            copiedId = msg.id
                                            Task { @MainActor in
                                                try? await Task.sleep(nanoseconds: 1_400_000_000)
                                                if copiedId == msg.id { copiedId = nil }
                                            }
                                        }
                                    )
                                    .id(msg.id)
                                }
                            }

                            if isSending, let stageStatus = stageStatus {
                                HStack(spacing: 10) {
                                    ProgressView()
                                        .tint(.blue)
                                    Text(stageStatus)
                                        .font(.footnote.weight(.medium))
                                        .foregroundStyle(.secondary)
                                    Spacer()
                                }
                                .padding(12)
                                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                                .overlay(
                                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                                        .stroke(Color.blue.opacity(0.35), lineWidth: 1)
                                )
                                .id("progress-card")
                            }

                            Color.clear.frame(height: 6).id("bottom-anchor")
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 12)
                    }
                    .onChange(of: store.activeSession.messages.count) { _, newCount in
                        guard newCount > 0 else { return }
                        withAnimation(.easeOut(duration: 0.25)) {
                            proxy.scrollTo("bottom-anchor", anchor: .bottom)
                        }
                    }
                    .onChange(of: isSending) { _, sending in
                        guard sending else { return }
                        withAnimation(.easeOut(duration: 0.25)) {
                            proxy.scrollTo("bottom-anchor", anchor: .bottom)
                        }
                    }
                }

                composerBar
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("SiriGem")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        showHistory = true
                    } label: {
                        Image(systemName: "clock.arrow.circlepath")
                    }
                    .accessibilityLabel("Conversations")
                }

                ToolbarItem(placement: .principal) {
                    VStack(spacing: 2) {
                        HStack(spacing: 5) {
                            Image(systemName: "sparkles")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(.blue)
                            Text("SiriGem")
                                .font(.headline)
                        }
                        Button(action: onOpenSettings) {
                            Text(store.settings.pipelineLabel)
                                .font(.caption2.weight(.semibold))
                                .foregroundStyle(.secondary)
                                .lineLimit(1)
                        }
                    }
                }

                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        store.createNewSession()
                    } label: {
                        Image(systemName: "square.and.pencil")
                    }
                    .accessibilityLabel("New chat")
                }
            }
            .sheet(isPresented: $showHistory) {
                historySheet
            }
        }
    }

    private var emptyState: some View {
        VStack(spacing: 14) {
            ZStack {
                RoundedRectangle(cornerRadius: 20, style: .continuous)
                    .fill(
                        LinearGradient(
                            colors: [Color.blue, Color.purple],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                    )
                    .frame(width: 64, height: 64)
                Image(systemName: "sparkles")
                    .font(.system(size: 28, weight: .semibold))
                    .foregroundStyle(.white)
            }
            .padding(.top, 20)

            Text("Two-Stage Gemini for Siri")
                .font(.title2.weight(.bold))
                .multilineTextAlignment(.center)

            Text("Your Orchestrator plans the brief, then \(store.settings.executorModel.shortName) executes your reply. API key stays encrypted in your iOS Keychain.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 8)

            VStack(spacing: 8) {
                ForEach(starters, id: \.self) { prompt in
                    Button {
                        send(prompt)
                    } label: {
                        HStack {
                            Text(prompt)
                                .font(.subheadline)
                                .foregroundStyle(.primary)
                                .multilineTextAlignment(.leading)
                            Spacer()
                            Image(systemName: "arrow.up.right")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.secondary)
                        }
                        .padding(13)
                        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .disabled(isSending)
                }
            }
            .padding(.top, 6)

            Button("Wire 1-Action Siri Shortcut →", action: onOpenSiri)
                .font(.footnote.weight(.semibold))
                .padding(.top, 4)
        }
    }

    private var composerBar: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField("Ask SiriGem anything…", text: $draft, axis: .vertical)
                .lineLimit(1...5)
                .padding(.horizontal, 14)
                .padding(.vertical, 10)
                .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 20, style: .continuous))

            Button {
                let text = draft
                draft = ""
                send(text)
            } label: {
                Image(systemName: "arrow.up")
                    .font(.headline.weight(.bold))
                    .foregroundStyle(.white)
                    .frame(width: 40, height: 40)
                    .background(
                        draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isSending
                            ? Color.blue.opacity(0.4)
                            : Color.blue,
                        in: Circle()
                    )
            }
            .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || isSending)
            .accessibilityLabel("Send message")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(.bar)
    }

    private var historySheet: some View {
        NavigationStack {
            List {
                ForEach(store.sessions) { session in
                    Button {
                        store.activeSessionId = session.id
                        showHistory = false
                    } label: {
                        HStack {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(session.title)
                                    .font(.body.weight(session.id == store.activeSessionId ? .semibold : .regular))
                                    .foregroundStyle(.primary)
                                Text("\(session.messages.count) messages · \(session.updatedAt.formatted(date: .abbreviated, time: .shortened))")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                            if session.id == store.activeSessionId {
                                Image(systemName: "checkmark.circle.fill")
                                    .foregroundStyle(.blue)
                            }
                        }
                    }
                }
                .onDelete { indexSet in
                    let ids = indexSet.map { store.sessions[$0].id }
                    for id in ids {
                        store.deleteSession(id: id)
                    }
                }
            }
            .navigationTitle("Conversations")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { showHistory = false }
                }
            }
        }
    }

    private func send(_ rawPrompt: String) {
        let prompt = rawPrompt.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty, !isSending else { return }

        let targetSessionId = store.activeSessionId
        let historySnapshot = store.activeSession.messages
        let settingsSnapshot = store.settings

        store.appendMessage(ChatMessage(role: .user, text: prompt), to: targetSessionId, titleIfEmpty: prompt)

        guard let apiKey = KeychainStore.shared.loadApiKey() else {
            store.appendMessage(
                ChatMessage(
                    role: .assistant,
                    text: "Save your free Google AI Studio API key to the encrypted iOS Keychain in **Settings** first.",
                    isError: true
                ),
                to: targetSessionId
            )
            return
        }

        isSending = true
        stageStatus = "1. Planning with \(settingsSnapshot.orchestratorModel.shortName)…"

        Task {
            do {
                let output = try await GeminiOrchestrator.shared.run(
                    prompt: prompt,
                    history: historySnapshot,
                    settings: settingsSnapshot,
                    apiKey: apiKey,
                    onStage: { update in
                        Task { @MainActor in
                            switch update {
                            case .planning(let model, let thinking, let isFallback):
                                let tag = thinking.map { " (\($0.label))" } ?? ""
                                let fb = isFallback ? " · Free fallback" : ""
                                stageStatus = "1. Planning with \(model.shortName)\(tag)\(fb)…"
                            case .executing(let model, let thinking):
                                let tag = thinking.map { " (\($0.label))" } ?? ""
                                stageStatus = "2. Executing with \(model.shortName)\(tag)…"
                            case .done:
                                stageStatus = nil
                            }
                        }
                    }
                )

                let assistantMsg = ChatMessage(
                    role: .assistant,
                    text: output.answer,
                    plan: output.plan,
                    trace: output.trace
                )
                store.appendMessage(assistantMsg, to: targetSessionId)

                if settingsSnapshot.autoSpeakReplies {
                    speech.toggleSpeak(messageId: assistantMsg.id, text: assistantMsg.text)
                }
            } catch {
                store.appendMessage(
                    ChatMessage(
                        role: .assistant,
                        text: "Request failed: \(error.localizedDescription)",
                        isError: true
                    ),
                    to: targetSessionId
                )
            }
            isSending = false
            stageStatus = nil
        }
    }
}

private struct KeychainBannerCard: View {
    var onTap: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "lock.shield.fill")
                .font(.title3)
                .foregroundStyle(.blue)
            VStack(alignment: .leading, spacing: 2) {
                Text("Save your free Gemini key")
                    .font(.subheadline.weight(.semibold))
                Text("Stored strictly inside Apple's encrypted iOS Keychain on this iPhone.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            Button("Setup", action: onTap)
                .buttonStyle(.borderedProminent)
                .controlSize(.small)
        }
        .padding(12)
        .background(Color.blue.opacity(0.14), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(Color.blue.opacity(0.35), lineWidth: 1)
        )
    }
}

private struct MessageBubbleView: View {
    let message: ChatMessage
    let isSpeaking: Bool
    let isCopied: Bool
    var onSpeak: () -> Void
    var onCopy: () -> Void

    @State private var planExpanded = false

    var body: some View {
        HStack {
            if message.role == .user {
                Spacer(minLength: 42)
                Text(message.text)
                    .font(.body)
                    .foregroundStyle(.white)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(
                        LinearGradient(
                            colors: [Color.blue, Color.indigo],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        ),
                        in: RoundedRectangle(cornerRadius: 18, style: .continuous)
                    )
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    if let notice = message.trace?.fallbackNotice {
                        HStack(alignment: .top, spacing: 6) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .font(.caption)
                            Text(notice)
                                .font(.caption)
                        }
                        .foregroundStyle(.orange)
                        .padding(8)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.orange.opacity(0.14), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }

                    Text(message.text)
                        .font(.body)
                        .foregroundStyle(.primary)
                        .textSelection(.enabled)

                    if let trace = message.trace, !message.isError {
                        HStack {
                            Text(traceBadge(trace))
                                .font(.caption2.weight(.semibold))
                                .padding(.horizontal, 8)
                                .padding(.vertical, 3)
                                .background(Color(.tertiarySystemGroupedBackground), in: Capsule())
                            Spacer()
                            Label(String(format: "%.1fs", Double(trace.totalMs) / 1000.0), systemImage: "clock")
                                .font(.caption2)
                                .foregroundStyle(.secondary)
                        }
                    }

                    if let plan = message.plan {
                        DisclosureGroup(isExpanded: $planExpanded) {
                            VStack(alignment: .leading, spacing: 8) {
                                planField("INTENT", plan.intent)
                                VStack(alignment: .leading, spacing: 3) {
                                    Text("STEPS")
                                        .font(.caption2.weight(.bold))
                                        .foregroundStyle(.blue)
                                    ForEach(Array(plan.steps.enumerated()), id: \.offset) { idx, step in
                                        Text("\(idx + 1). \(step)")
                                            .font(.caption)
                                            .foregroundStyle(.secondary)
                                    }
                                }
                                if !plan.keyConstraints.isEmpty {
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text("CONSTRAINTS")
                                            .font(.caption2.weight(.bold))
                                            .foregroundStyle(.blue)
                                        ForEach(plan.keyConstraints, id: \.self) { item in
                                            Text("• \(item)")
                                                .font(.caption)
                                                .foregroundStyle(.secondary)
                                        }
                                    }
                                }
                                planField("EXECUTOR BRIEF", plan.executorBrief)
                                if let trace = message.trace {
                                    HStack(spacing: 12) {
                                        if let oms = trace.orchestratorMs {
                                            Text("Plan: \(oms)ms")
                                        }
                                        Text("Execute: \(trace.executorMs)ms")
                                        Text("Total: \(trace.totalMs)ms")
                                    }
                                    .font(.caption2)
                                    .foregroundStyle(.secondary)
                                }
                            }
                            .padding(.top, 6)
                        } label: {
                            Text("Orchestrator Plan · \(plan.complexity.capitalized)")
                                .font(.caption.weight(.semibold))
                        }
                        .padding(10)
                        .background(Color(.tertiarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }

                    if !message.isError {
                        HStack(spacing: 10) {
                            Button(action: onSpeak) {
                                Label(isSpeaking ? "Stop" : "Speak", systemImage: isSpeaking ? "speaker.slash.fill" : "speaker.wave.2.fill")
                                    .font(.caption.weight(.semibold))
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)

                            Button(action: onCopy) {
                                Label(isCopied ? "Copied" : "Copy", systemImage: isCopied ? "checkmark" : "doc.on.doc")
                                    .font(.caption.weight(.semibold))
                            }
                            .buttonStyle(.bordered)
                            .controlSize(.small)
                        }
                    }
                }
                .padding(14)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(
                    message.isError ? Color.red.opacity(0.14) : Color(.secondarySystemGroupedBackground),
                    in: RoundedRectangle(cornerRadius: 18, style: .continuous)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .stroke(message.isError ? Color.red.opacity(0.45) : Color.primary.opacity(0.06), lineWidth: 1)
                )
            }
        }
    }

    private func planField(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(.caption2.weight(.bold))
                .foregroundStyle(.blue)
            Text(value)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    private func traceBadge(_ trace: PipelineTrace) -> String {
        if trace.modeUsed == "orchestrated", let orch = trace.orchestratorModelUsed {
            return "\(orch.shortName) → \(trace.executorModelUsed.shortName)"
        }
        return "\(trace.executorModelUsed.shortName) direct"
    }
}
