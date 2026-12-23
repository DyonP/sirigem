import Foundation

enum LocalPersistence {
    private static let folderName = "SiriGem"
    private static let settingsFile = "settings.json"
    private static let sessionsFile = "sessions.json"

    private static func directoryURL() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let dir = base.appendingPathComponent(folderName, isDirectory: true)
        if !FileManager.default.fileExists(atPath: dir.path) {
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        }
        return dir
    }

    static func loadSettings() -> SiriGemSettings {
        let url = directoryURL().appendingPathComponent(settingsFile)
        guard let data = try? Data(contentsOf: url),
              let decoded = try? JSONDecoder().decode(SiriGemSettings.self, from: data) else {
            return SiriGemSettings()
        }
        return decoded
    }

    static func saveSettings(_ settings: SiriGemSettings) {
        let url = directoryURL().appendingPathComponent(settingsFile)
        guard let data = try? JSONEncoder().encode(settings) else { return }
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    static func loadSessions() -> [ChatSession] {
        let url = directoryURL().appendingPathComponent(sessionsFile)
        guard let data = try? Data(contentsOf: url),
              let decoded = try? JSONDecoder().decode([ChatSession].self, from: data) else {
            return []
        }
        return decoded
    }

    static func saveSessions(_ sessions: [ChatSession]) {
        let url = directoryURL().appendingPathComponent(sessionsFile)
        guard let data = try? JSONEncoder().encode(sessions) else { return }
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
}

@MainActor
final class LocalStore: ObservableObject {
    @Published var settings: SiriGemSettings {
        didSet { LocalPersistence.saveSettings(settings) }
    }
    @Published var sessions: [ChatSession] {
        didSet { LocalPersistence.saveSessions(sessions) }
    }
    @Published var activeSessionId: UUID
    @Published var hasKeychainKey: Bool

    init() {
        let loadedSettings = LocalPersistence.loadSettings()
        var loadedSessions = LocalPersistence.loadSessions()
        if loadedSessions.isEmpty {
            loadedSessions = [ChatSession()]
        }
        self.settings = loadedSettings
        self.sessions = loadedSessions
        self.activeSessionId = loadedSessions[0].id
        self.hasKeychainKey = KeychainStore.shared.hasApiKey()
    }

    var activeSession: ChatSession {
        sessions.first(where: { $0.id == activeSessionId }) ?? sessions[0]
    }

    func reloadFromDisk() {
        let loadedSettings = LocalPersistence.loadSettings()
        var loadedSessions = LocalPersistence.loadSessions()
        if loadedSessions.isEmpty {
            loadedSessions = [ChatSession()]
        }
        if loadedSettings != settings {
            settings = loadedSettings
        }
        sessions = loadedSessions
        if !sessions.contains(where: { $0.id == activeSessionId }) {
            activeSessionId = sessions[0].id
        }
        hasKeychainKey = KeychainStore.shared.hasApiKey()
    }

    func refreshKeychainStatus() {
        hasKeychainKey = KeychainStore.shared.hasApiKey()
    }

    func createNewSession() {
        let fresh = ChatSession()
        sessions.insert(fresh, at: 0)
        activeSessionId = fresh.id
    }

    func deleteSession(id: UUID) {
        sessions.removeAll { $0.id == id }
        if sessions.isEmpty {
            let fresh = ChatSession()
            sessions = [fresh]
            activeSessionId = fresh.id
        } else if activeSessionId == id {
            activeSessionId = sessions[0].id
        }
    }

    func clearAllSessions() {
        let fresh = ChatSession()
        sessions = [fresh]
        activeSessionId = fresh.id
    }

    func appendMessage(_ message: ChatMessage, to sessionId: UUID, titleIfEmpty: String? = nil) {
        guard let idx = sessions.firstIndex(where: { $0.id == sessionId }) else { return }
        let isFirstUser = sessions[idx].messages.isEmpty && message.role == .user
        sessions[idx].messages.append(message)
        sessions[idx].updatedAt = Date()
        if isFirstUser, let title = titleIfEmpty {
            let cleaned = title.trimmingCharacters(in: .whitespacesAndNewlines)
            sessions[idx].title = cleaned.count > 40 ? String(cleaned.prefix(40)) + "…" : cleaned
        }
    }
}
