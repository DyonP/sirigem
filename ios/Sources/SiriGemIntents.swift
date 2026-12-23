import AppIntents
import Foundation

struct AskSiriGemIntent: AppIntent {
    static var title: LocalizedStringResource = "Ask SiriGem"
    static var description = IntentDescription("Send a question through SiriGem's Two-Stage Gemini Orchestrator using your encrypted iOS Keychain API key.")
    static var openAppWhenRun: Bool = false

    @Parameter(
        title: "Question",
        requestValueDialog: IntentDialog("What would you like to ask Gemini?")
    )
    var question: String

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let trimmed = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            let promptMsg = "Please say or type a question for Gemini."
            return .result(value: promptMsg, dialog: IntentDialog(stringLiteral: promptMsg))
        }

        guard let apiKey = KeychainStore.shared.loadApiKey() else {
            let msg = "Open SiriGem, go to Settings, and save your free Gemini API key to the encrypted iOS Keychain first."
            return .result(value: msg, dialog: IntentDialog(stringLiteral: msg))
        }

        let settings = LocalPersistence.loadSettings()
        var sessions = LocalPersistence.loadSessions()
        if sessions.isEmpty {
            sessions = [ChatSession()]
        }
        let history = sessions[0].messages

        do {
            let output = try await GeminiOrchestrator.shared.run(
                prompt: trimmed,
                history: history,
                settings: settings,
                apiKey: apiKey
            )

            let userMsg = ChatMessage(role: .user, text: trimmed)
            let assistantMsg = ChatMessage(
                role: .assistant,
                text: output.answer,
                plan: output.plan,
                trace: output.trace
            )

            if sessions[0].messages.isEmpty {
                sessions[0].title = trimmed.count > 40 ? String(trimmed.prefix(40)) + "…" : trimmed
            }
            sessions[0].messages.append(userMsg)
            sessions[0].messages.append(assistantMsg)
            sessions[0].updatedAt = Date()
            LocalPersistence.saveSessions(sessions)

            return .result(value: output.answer, dialog: IntentDialog(stringLiteral: output.answer))
        } catch {
            let errText = "SiriGem error: \(error.localizedDescription)"
            return .result(value: errText, dialog: IntentDialog(stringLiteral: errText))
        }
    }
}

struct ClearSiriGemChatIntent: AppIntent {
    static var title: LocalizedStringResource = "Reset SiriGem Chat"
    static var description = IntentDescription("Start a fresh conversation in SiriGem.")
    static var openAppWhenRun: Bool = false

    func perform() async throws -> some IntentResult & ProvidesDialog {
        var sessions = LocalPersistence.loadSessions()
        sessions.insert(ChatSession(), at: 0)
        LocalPersistence.saveSessions(sessions)
        return .result(dialog: IntentDialog("Started a fresh SiriGem conversation."))
    }
}

struct SiriGemShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AskSiriGemIntent(),
            phrases: [
                "Ask \(.applicationName)",
                "Talk to \(.applicationName)"
            ],
            shortTitle: "Ask SiriGem",
            systemImageName: "sparkles"
        )
        AppShortcut(
            intent: ClearSiriGemChatIntent(),
            phrases: [
                "Reset \(.applicationName) chat"
            ],
            shortTitle: "Reset Chat",
            systemImageName: "arrow.counterclockwise"
        )
    }
}
