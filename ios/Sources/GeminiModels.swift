import Foundation

enum ThinkingLevel: String, CaseIterable, Codable, Identifiable, Sendable {
    case low
    case medium
    case high
    case xhigh

    var id: String { rawValue }

    var label: String {
        switch self {
        case .low: return "Low"
        case .medium: return "Medium"
        case .high: return "High"
        case .xhigh: return "X-High"
        }
    }
}

enum GeminiModelId: String, CaseIterable, Codable, Identifiable, Sendable {
    case helium = "gemini-helium"
    case hydrogen = "gemini-4-hydrogen"
    case neon = "gemini-4-neon"
    case carbon = "gemini-4-carbon"
    case flash38 = "gemini-3.8-flash"
    case flashLite35 = "gemini-3.5-flash-lite"

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .helium: return "Gemini Helium"
        case .hydrogen: return "Gemini 4 Hydrogen"
        case .neon: return "Gemini 4 Neon"
        case .carbon: return "Gemini 4 Carbon"
        case .flash38: return "Gemini 3.8 Flash"
        case .flashLite35: return "Gemini 3.5 Flash-Lite"
        }
    }

    var shortName: String {
        switch self {
        case .helium: return "Helium"
        case .hydrogen: return "Hydrogen"
        case .neon: return "Neon"
        case .carbon: return "Carbon"
        case .flash38: return "3.8 Flash"
        case .flashLite35: return "Flash-Lite"
        }
    }

    var isFreeTier: Bool {
        switch self {
        case .helium, .hydrogen, .flash38, .flashLite35:
            return true
        case .neon, .carbon:
            return false
        }
    }

    var supportedThinkingLevels: [ThinkingLevel] {
        switch self {
        case .helium, .hydrogen, .neon:
            return [.low, .medium, .high, .xhigh]
        case .carbon, .flash38:
            return [.low, .medium, .high]
        case .flashLite35:
            return []
        }
    }

    var defaultThinkingLevel: ThinkingLevel? {
        switch self {
        case .helium, .neon, .carbon:
            return .high
        case .hydrogen, .flash38:
            return .low
        case .flashLite35:
            return nil
        }
    }

    func clampedThinkingLevel(_ requested: ThinkingLevel) -> ThinkingLevel? {
        let supported = supportedThinkingLevels
        guard !supported.isEmpty else { return nil }
        if supported.contains(requested) {
            return requested
        }
        return defaultThinkingLevel ?? supported[0]
    }
}

enum PipelineMode: String, CaseIterable, Codable, Identifiable, Sendable {
    case always
    case smart
    case executorOnly

    var id: String { rawValue }

    var label: String {
        switch self {
        case .always: return "Always Orchestrate"
        case .smart: return "Smart Auto"
        case .executorOnly: return "Executor Only"
        }
    }

    var detail: String {
        switch self {
        case .always: return "Stage 1 → Stage 2 on every query"
        case .smart: return "Skip planning for short everyday queries"
        case .executorOnly: return "Direct 1-hop speed"
        }
    }
}

enum PresetId: String, CaseIterable, Identifiable, Sendable {
    case freeOrchestrator
    case neonOrchestrator
    case instantVoice

    var id: String { rawValue }

    var name: String {
        switch self {
        case .freeOrchestrator: return "Free Orchestrator ($0)"
        case .neonOrchestrator: return "Pro Neon Orchestrator"
        case .instantVoice: return "Instant Voice ($0)"
        }
    }

    var badge: String {
        switch self {
        case .freeOrchestrator: return "Recommended"
        case .neonOrchestrator: return "Paid Key"
        case .instantVoice: return "Fastest"
        }
    }

    var description: String {
        switch self {
        case .freeOrchestrator:
            return "Helium plans at High thinking, then Hydrogen executes fast at Low thinking."
        case .neonOrchestrator:
            return "Neon orchestrates complex prompts, then Hydrogen executes. Auto-falls back to Helium on free keys."
        case .instantVoice:
            return "Helium plans at Medium thinking, then Flash-Lite delivers ultra-fast spoken replies."
        }
    }

    var isPaid: Bool {
        self == .neonOrchestrator
    }

    var orchestratorModel: GeminiModelId {
        switch self {
        case .freeOrchestrator: return .helium
        case .neonOrchestrator: return .neon
        case .instantVoice: return .helium
        }
    }

    var orchestratorThinking: ThinkingLevel {
        switch self {
        case .freeOrchestrator: return .high
        case .neonOrchestrator: return .high
        case .instantVoice: return .medium
        }
    }

    var executorModel: GeminiModelId {
        switch self {
        case .freeOrchestrator: return .hydrogen
        case .neonOrchestrator: return .hydrogen
        case .instantVoice: return .flashLite35
        }
    }

    var executorThinking: ThinkingLevel {
        .low
    }
}

struct SiriGemSettings: Codable, Equatable, Sendable {
    var orchestratorModel: GeminiModelId = .helium
    var orchestratorThinking: ThinkingLevel = .high
    var executorModel: GeminiModelId = .hydrogen
    var executorThinking: ThinkingLevel = .low
    var pipelineMode: PipelineMode = .always
    var autoFallbackToFree: Bool = true
    var voiceConciseMode: Bool = true
    var autoSpeakReplies: Bool = false
    var faceIDLockEnabled: Bool = false
    var customSystemPrompt: String = ""

    var pipelineLabel: String {
        let execTag: String
        if let lvl = executorModel.clampedThinkingLevel(executorThinking) {
            execTag = "\(executorModel.shortName) (\(lvl.label))"
        } else {
            execTag = executorModel.shortName
        }

        if pipelineMode == .executorOnly {
            return "\(execTag) Direct"
        }

        let orchTag: String
        if let lvl = orchestratorModel.clampedThinkingLevel(orchestratorThinking) {
            orchTag = "\(orchestratorModel.shortName) (\(lvl.label))"
        } else {
            orchTag = orchestratorModel.shortName
        }
        return "\(orchTag) → \(execTag)"
    }

    mutating func apply(_ preset: PresetId) {
        orchestratorModel = preset.orchestratorModel
        orchestratorThinking = preset.orchestratorThinking
        executorModel = preset.executorModel
        executorThinking = preset.executorThinking
    }

    func matches(_ preset: PresetId) -> Bool {
        orchestratorModel == preset.orchestratorModel &&
        orchestratorThinking == preset.orchestratorThinking &&
        executorModel == preset.executorModel &&
        executorThinking == preset.executorThinking
    }
}

struct OrchestratorPlan: Codable, Equatable, Sendable {
    var intent: String
    var complexity: String
    var voiceStyle: String
    var steps: [String]
    var keyConstraints: [String]
    var executorBrief: String
}

struct PipelineTrace: Codable, Equatable, Sendable {
    var modeUsed: String
    var orchestratorModelUsed: GeminiModelId?
    var orchestratorThinkingUsed: ThinkingLevel?
    var executorModelUsed: GeminiModelId
    var executorThinkingUsed: ThinkingLevel?
    var orchestratorMs: Int?
    var executorMs: Int
    var totalMs: Int
    var fallbackNotice: String?
}

struct ChatMessage: Codable, Identifiable, Equatable, Sendable {
    var id: UUID = UUID()
    var role: Role
    var text: String
    var createdAt: Date = Date()
    var plan: OrchestratorPlan?
    var trace: PipelineTrace?
    var isError: Bool = false

    enum Role: String, Codable, Sendable {
        case user
        case assistant
    }
}

struct ChatSession: Codable, Identifiable, Equatable, Sendable {
    var id: UUID = UUID()
    var title: String = "New Chat"
    var createdAt: Date = Date()
    var updatedAt: Date = Date()
    var messages: [ChatMessage] = []
}
