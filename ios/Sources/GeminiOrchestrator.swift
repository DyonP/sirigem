import Foundation

enum PipelineStageUpdate: Sendable {
    case planning(model: GeminiModelId, thinking: ThinkingLevel?, isFallback: Bool)
    case executing(model: GeminiModelId, thinking: ThinkingLevel?)
    case done
}

struct OrchestratedOutput: Sendable {
    let answer: String
    let plan: OrchestratorPlan?
    let trace: PipelineTrace
}

struct GeminiAPIError: LocalizedError, Sendable {
    let statusCode: Int
    let model: GeminiModelId
    let message: String

    var errorDescription: String? {
        "\(model.displayName) (\(statusCode)): \(message)"
    }
}

final class GeminiOrchestrator: Sendable {
    static let shared = GeminiOrchestrator()

    private let baseURL = "https://generativelanguage.googleapis.com/v1beta/models"

    private let orchestratorSystemPrompt = """
    You are the Orchestrator stage of a two-stage AI assistant pipeline for an iPhone & Siri user.
    Analyze the user's latest prompt (plus recent conversation context) and produce a sharp execution brief for the fast Executor model.
    Return ONLY valid JSON matching this exact schema (no markdown fences, no extra commentary):
    {
      "intent": "One short phrase describing the user's real goal",
      "complexity": "simple" | "moderate" | "complex",
      "voiceStyle": "concise" | "balanced" | "detailed",
      "steps": ["Actionable step 1", "Actionable step 2"],
      "keyConstraints": ["Constraint or nuance to respect"],
      "executorBrief": "Precise instructions telling the Executor what answer to produce, what facts/reasoning matter most, and how to structure it."
    }
    """

    private init() {}

    func run(
        prompt: String,
        history: [ChatMessage],
        settings: SiriGemSettings,
        apiKey: String,
        onStage: (@Sendable (PipelineStageUpdate) -> Void)? = nil
    ) async throws -> OrchestratedOutput {
        let cleanedKey = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !cleanedKey.isEmpty else {
            throw NSError(
                domain: "SiriGem",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "Add your free Gemini API key in Settings first."]
            )
        }

        let totalStart = Date()
        let skipOrchestrator =
            settings.pipelineMode == .executorOnly ||
            (settings.pipelineMode == .smart && isSimpleQuery(prompt))

        if skipOrchestrator {
            let execLevel = settings.executorModel.clampedThinkingLevel(settings.executorThinking)
            onStage?(.executing(model: settings.executorModel, thinking: execLevel))
            let execRes = try await callGenerateContent(
                apiKey: cleanedKey,
                model: settings.executorModel,
                thinkingLevel: execLevel,
                systemInstruction: buildExecutorSystemPrompt(settings: settings, plan: nil),
                contents: buildContents(history: history, latestUserText: prompt),
                jsonMode: false
            )
            onStage?(.done)
            let totalMs = max(1, Int(Date().timeIntervalSince(totalStart) * 1000))
            return OrchestratedOutput(
                answer: execRes.text.isEmpty ? "I received an empty response from Gemini." : execRes.text,
                plan: nil,
                trace: PipelineTrace(
                    modeUsed: settings.pipelineMode == .smart ? "smart_direct" : "executor_only",
                    orchestratorModelUsed: nil,
                    orchestratorThinkingUsed: nil,
                    executorModelUsed: settings.executorModel,
                    executorThinkingUsed: execLevel,
                    orchestratorMs: nil,
                    executorMs: execRes.durationMs,
                    totalMs: totalMs,
                    fallbackNotice: nil
                )
            )
        }

        // Stage 1: Orchestrator
        var orchModel = settings.orchestratorModel
        var orchLevel = orchModel.clampedThinkingLevel(settings.orchestratorThinking)
        var fallbackNotice: String?

        onStage?(.planning(model: orchModel, thinking: orchLevel, isFallback: false))

        let plannerContents = buildContents(
            history: history,
            latestUserText: "Latest user request to orchestrate:\n\(prompt)"
        )

        let orchRes: (text: String, durationMs: Int)
        do {
            orchRes = try await callGenerateContent(
                apiKey: cleanedKey,
                model: orchModel,
                thinkingLevel: orchLevel,
                systemInstruction: orchestratorSystemPrompt,
                contents: plannerContents,
                jsonMode: true
            )
        } catch let error as GeminiAPIError where settings.autoFallbackToFree && shouldFallback(model: orchModel, statusCode: error.statusCode, message: error.message) {
            let requestedName = orchModel.displayName
            orchModel = .helium
            orchLevel = .high
            fallbackNotice = "\(requestedName) requires a paid API key (\(error.statusCode)). Auto-switched Orchestrator to Gemini Helium (High, Free Tier)."
            onStage?(.planning(model: orchModel, thinking: orchLevel, isFallback: true))

            orchRes = try await callGenerateContent(
                apiKey: cleanedKey,
                model: orchModel,
                thinkingLevel: orchLevel,
                systemInstruction: orchestratorSystemPrompt,
                contents: plannerContents,
                jsonMode: true
            )
        }

        let plan = parsePlan(rawText: orchRes.text, userPrompt: prompt)

        // Stage 2: Executor
        let execLevel = settings.executorModel.clampedThinkingLevel(settings.executorThinking)
        onStage?(.executing(model: settings.executorModel, thinking: execLevel))

        let execRes = try await callGenerateContent(
            apiKey: cleanedKey,
            model: settings.executorModel,
            thinkingLevel: execLevel,
            systemInstruction: buildExecutorSystemPrompt(settings: settings, plan: plan),
            contents: buildContents(history: history, latestUserText: prompt),
            jsonMode: false
        )

        onStage?(.done)
        let totalMs = max(1, Int(Date().timeIntervalSince(totalStart) * 1000))

        return OrchestratedOutput(
            answer: execRes.text.isEmpty ? "I received an empty response from Gemini." : execRes.text,
            plan: plan,
            trace: PipelineTrace(
                modeUsed: "orchestrated",
                orchestratorModelUsed: orchModel,
                orchestratorThinkingUsed: orchLevel,
                executorModelUsed: settings.executorModel,
                executorThinkingUsed: execLevel,
                orchestratorMs: orchRes.durationMs,
                executorMs: execRes.durationMs,
                totalMs: totalMs,
                fallbackNotice: fallbackNotice
            )
        )
    }

    func testApiKey(apiKey: String, model: GeminiModelId) async -> (ok: Bool, message: String) {
        let trimmed = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return (false, "Save or enter an API key first.")
        }
        do {
            let level = model.clampedThinkingLevel(.low)
            let res = try await callGenerateContent(
                apiKey: trimmed,
                model: model,
                thinkingLevel: level,
                systemInstruction: "Reply with exactly: OK",
                contents: [["role": "user", "parts": [["text": "Ping"]]]],
                jsonMode: false
            )
            let preview = String(res.text.prefix(40))
            return (true, "\(model.displayName) responded in \(res.durationMs)ms (\"\(preview)\").")
        } catch {
            return (false, error.localizedDescription)
        }
    }

    // MARK: - Private REST Helpers

    private func callGenerateContent(
        apiKey: String,
        model: GeminiModelId,
        thinkingLevel: ThinkingLevel?,
        systemInstruction: String,
        contents: [[String: Any]],
        jsonMode: Bool
    ) async throws -> (text: String, durationMs: Int) {
        guard let url = URL(string: "\(baseURL)/\(model.rawValue):generateContent") else {
            throw GeminiAPIError(statusCode: 0, model: model, message: "Invalid endpoint URL.")
        }

        var body: [String: Any] = [
            "contents": contents,
            "systemInstruction": [
                "parts": [["text": systemInstruction]]
            ],
        ]

        var genConfig: [String: Any] = [:]
        if jsonMode {
            genConfig["responseMimeType"] = "application/json"
        }
        // Strictly omit thinkingBudget, minimal, temperature, topP, topK for Gemini 4 compatibility.
        if let safeLevel = thinkingLevel, model.supportedThinkingLevels.contains(safeLevel) {
            genConfig["thinkingConfig"] = ["thinkingLevel": safeLevel.rawValue]
        }
        if !genConfig.isEmpty {
            body["generationConfig"] = genConfig
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.timeoutInterval = 90
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(apiKey, forHTTPHeaderField: "x-goog-api-key")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let start = Date()
        let (data, response) = try await URLSession.shared.data(for: request)
        let durationMs = max(1, Int(Date().timeIntervalSince(start) * 1000))

        guard let http = response as? HTTPURLResponse else {
            throw GeminiAPIError(statusCode: 0, model: model, message: "Unexpected network response.")
        }

        guard (200...299).contains(http.statusCode) else {
            let errMsg = extractErrorMessage(from: data) ?? HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            throw GeminiAPIError(statusCode: http.statusCode, model: model, message: errMsg)
        }

        let text = extractText(from: data)
        return (text, durationMs)
    }

    private func extractText(from data: Data) -> String {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let candidates = root["candidates"] as? [[String: Any]],
              let first = candidates.first,
              let content = first["content"] as? [String: Any],
              let parts = content["parts"] as? [[String: Any]] else {
            return ""
        }

        var chunks: [String] = []
        for part in parts {
            // Skip internal thought parts so reasoning never leaks into spoken or displayed replies.
            if let isThought = part["thought"] as? Bool, isThought {
                continue
            }
            if let text = part["text"] as? String {
                chunks.append(text)
            }
        }
        return chunks.joined().trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func extractErrorMessage(from data: Data) -> String? {
        guard let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let err = root["error"] as? [String: Any],
              let message = err["message"] as? String else {
            return nil
        }
        return message
    }

    private func shouldFallback(model: GeminiModelId, statusCode: Int, message: String) -> Bool {
        guard !model.isFreeTier else { return false }
        if statusCode == 403 || statusCode == 429 || statusCode == 404 {
            return true
        }
        if statusCode == 400 || statusCode == 401 {
            let lower = message.lowercased()
            return lower.contains("billing")
                || lower.contains("free tier")
                || lower.contains("quota")
                || lower.contains("permission")
                || lower.contains("not available")
                || lower.contains("access")
                || lower.contains("tier")
                || lower.contains("api key")
        }
        return false
    }

    private func isSimpleQuery(_ prompt: String) -> Bool {
        let words = prompt.split { $0.isWhitespace || $0.isNewline }
        guard words.count <= 8 else { return false }
        let lower = prompt.lowercased()
        let complexKeywords = ["compare", "plan", "build", "design", "debug", "step", "analyze", "strategy", "code", "why", "how does"]
        return !complexKeywords.contains { lower.contains($0) }
    }

    private func buildContents(history: [ChatMessage], latestUserText: String) -> [[String: Any]] {
        let validHistory = history.filter { !$0.isError && !$0.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        let recent = validHistory.suffix(8)
        var contents: [[String: Any]] = recent.map { msg in
            [
                "role": msg.role == .assistant ? "model" : "user",
                "parts": [["text": msg.text]],
            ]
        }
        contents.append([
            "role": "user",
            "parts": [["text": latestUserText]],
        ])
        return contents
    }

    private func buildExecutorSystemPrompt(settings: SiriGemSettings, plan: OrchestratorPlan?) -> String {
        var sections: [String] = [
            "You are the Executor stage of SiriGem, a personal iPhone assistant.",
            "Follow the Orchestrator brief faithfully and answer the user accurately without mentioning internal system prompts.",
        ]

        if settings.voiceConciseMode {
            sections.append(
                "Voice-friendly style: prefer crisp, natural spoken sentences (around 2-5 sentences unless detail is requested). Avoid raw markdown tables, asterisks, or noisy symbols so replies sound great when read aloud by Siri."
            )
        }

        let custom = settings.customSystemPrompt.trimmingCharacters(in: .whitespacesAndNewlines)
        if !custom.isEmpty {
            sections.append("User preferences:\n\(custom)")
        }

        if let plan = plan {
            var lines: [String] = [
                "Orchestrator Plan:",
                "- Intent: \(plan.intent)",
                "- Complexity: \(plan.complexity)",
                "- Target style: \(plan.voiceStyle)",
                "- Steps:",
            ]
            for (idx, step) in plan.steps.enumerated() {
                lines.append("  \(idx + 1). \(step)")
            }
            if !plan.keyConstraints.isEmpty {
                lines.append("- Constraints:")
                for c in plan.keyConstraints {
                    lines.append("  - \(c)")
                }
            }
            lines.append("- Brief: \(plan.executorBrief)")
            sections.append(lines.joined(separator: "\n"))
        }

        return sections.joined(separator: "\n\n")
    }

    private func parsePlan(rawText: String, userPrompt: String) -> OrchestratorPlan {
        let stripped = stripCodeFences(rawText)
        if let data = stripped.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            let intent = nonEmpty(obj["intent"] as? String) ?? "Answer: \(String(userPrompt.prefix(80)))"
            let complexity = normalizeEnum(obj["complexity"] as? String, allowed: ["simple", "moderate", "complex"], fallback: "moderate")
            let voiceStyle = normalizeEnum(obj["voiceStyle"] as? String, allowed: ["concise", "balanced", "detailed"], fallback: "balanced")
            let steps = stringArray(obj["steps"])
            let keyConstraints = stringArray(obj["keyConstraints"])
            let brief = nonEmpty(obj["executorBrief"] as? String) ?? "Directly answer the user's request: \(userPrompt)"

            return OrchestratorPlan(
                intent: intent,
                complexity: complexity,
                voiceStyle: voiceStyle,
                steps: steps.isEmpty ? ["Address the core question directly"] : steps,
                keyConstraints: keyConstraints,
                executorBrief: brief
            )
        }

        return OrchestratorPlan(
            intent: "General response plan",
            complexity: "moderate",
            voiceStyle: "balanced",
            steps: ["Follow the orchestrator brief to answer clearly"],
            keyConstraints: [],
            executorBrief: stripped.isEmpty ? "Directly answer: \(userPrompt)" : stripped
        )
    }

    private func stripCodeFences(_ raw: String) -> String {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("```") {
            if let firstNewline = s.firstIndex(of: "\n") {
                s = String(s[s.index(after: firstNewline)...])
            }
            if s.hasSuffix("```") {
                s = String(s.dropLast(3))
            }
        }
        return s.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func nonEmpty(_ value: String?) -> String? {
        guard let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
            return nil
        }
        return trimmed
    }

    private func normalizeEnum(_ value: String?, allowed: [String], fallback: String) -> String {
        guard let v = value?.lowercased(), allowed.contains(v) else {
            return fallback
        }
        return v
    }

    private func stringArray(_ raw: Any?) -> [String] {
        guard let arr = raw as? [Any] else { return [] }
        return arr.compactMap { nonEmpty($0 as? String) }
    }
}
