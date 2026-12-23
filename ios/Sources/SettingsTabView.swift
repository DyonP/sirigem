import LocalAuthentication
import SwiftUI

struct SettingsTabView: View {
    @ObservedObject var store: LocalStore

    @State private var apiKeyDraft: String = ""
    @State private var keychainStatus: String?
    @State private var keychainIsError: Bool = false
    @State private var testingModel: GeminiModelId?
    @State private var testStatus: (ok: Bool, message: String)?
    @State private var faceIDError: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    if store.hasKeychainKey {
                        Label("Stored in Encrypted iOS Keychain", systemImage: "checkmark.shield.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.green)
                    } else {
                        Label("No API Key Stored Yet", systemImage: "lock.open.fill")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.orange)
                    }

                    SecureField("Paste free Google AI Studio key (AIza…)", text: $apiKeyDraft)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()

                    HStack {
                        Button("Save to Keychain") {
                            saveKey()
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(apiKeyDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)

                        if store.hasKeychainKey {
                            Button("Remove", role: .destructive) {
                                KeychainStore.shared.deleteApiKey()
                                store.refreshKeychainStatus()
                                keychainStatus = "API key deleted from iOS Keychain."
                                keychainIsError = false
                            }
                            .buttonStyle(.bordered)
                        }
                    }

                    if let keychainStatus = keychainStatus {
                        Text(keychainStatus)
                            .font(.caption)
                            .foregroundStyle(keychainIsError ? .red : .green)
                    }

                    Link("Get a free key (no card) at aistudio.google.com/apikey", destination: URL(string: "https://aistudio.google.com/apikey")!)
                        .font(.footnote)

                    Button {
                        runTest(.hydrogen)
                    } label: {
                        HStack {
                            Text(testingModel == .hydrogen ? "Testing Hydrogen…" : "Test Free Key (Hydrogen)")
                            Spacer()
                            if testingModel == .hydrogen { ProgressView() }
                        }
                    }
                    .disabled(testingModel != nil || !store.hasKeychainKey)

                    Button {
                        runTest(.neon)
                    } label: {
                        HStack {
                            Text(testingModel == .neon ? "Checking Neon…" : "Check Neon Paid Access")
                            Spacer()
                            if testingModel == .neon { ProgressView() }
                        }
                    }
                    .disabled(testingModel != nil || !store.hasKeychainKey)

                    if let testStatus = testStatus {
                        HStack(alignment: .top, spacing: 6) {
                            Image(systemName: testStatus.ok ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                            Text(testStatus.message)
                        }
                        .font(.caption)
                        .foregroundStyle(testStatus.ok ? .green : .orange)
                    }
                } header: {
                    Text("Encrypted iOS Keychain")
                } footer: {
                    Text("Saved with kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly — encrypted on-device, never uploaded to iCloud or GitHub, and accessible only to SiriGem and its Siri App Intent.")
                }

                Section("Orchestrator Presets") {
                    ForEach(PresetId.allCases) { preset in
                        Button {
                            store.settings.apply(preset)
                        } label: {
                            HStack(alignment: .top, spacing: 10) {
                                VStack(alignment: .leading, spacing: 3) {
                                    HStack(spacing: 6) {
                                        Text(preset.name)
                                            .font(.subheadline.weight(.semibold))
                                            .foregroundStyle(.primary)
                                        Text(preset.badge)
                                            .font(.caption2.weight(.bold))
                                            .padding(.horizontal, 6)
                                            .padding(.vertical, 2)
                                            .background(preset.isPaid ? Color.orange.opacity(0.18) : Color.green.opacity(0.18), in: Capsule())
                                            .foregroundStyle(preset.isPaid ? .orange : .green)
                                    }
                                    Text(preset.description)
                                        .font(.caption)
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                if store.settings.matches(preset) {
                                    Image(systemName: "checkmark.circle.fill")
                                        .foregroundStyle(.blue)
                                }
                            }
                            .padding(.vertical, 2)
                        }
                    }
                }

                Section("Pipeline Configuration") {
                    Picker("Mode", selection: $store.settings.pipelineMode) {
                        ForEach(PipelineMode.allCases) { mode in
                            Text(mode.label).tag(mode)
                        }
                    }

                    Picker("Orchestrator", selection: $store.settings.orchestratorModel) {
                        ForEach(GeminiModelId.allCases) { model in
                            Text("\(model.shortName) (\(model.isFreeTier ? "$0" : "Paid"))").tag(model)
                        }
                    }
                    .onChange(of: store.settings.orchestratorModel) { _, newModel in
                        if let safe = newModel.clampedThinkingLevel(store.settings.orchestratorThinking) {
                            store.settings.orchestratorThinking = safe
                        }
                    }

                    if !store.settings.orchestratorModel.supportedThinkingLevels.isEmpty {
                        Picker("Orchestrator Thinking", selection: $store.settings.orchestratorThinking) {
                            ForEach(store.settings.orchestratorModel.supportedThinkingLevels) { level in
                                Text(level.label).tag(level)
                            }
                        }
                    }

                    Picker("Executor", selection: $store.settings.executorModel) {
                        ForEach(GeminiModelId.allCases) { model in
                            Text("\(model.shortName) (\(model.isFreeTier ? "$0" : "Paid"))").tag(model)
                        }
                    }
                    .onChange(of: store.settings.executorModel) { _, newModel in
                        if let safe = newModel.clampedThinkingLevel(store.settings.executorThinking) {
                            store.settings.executorThinking = safe
                        }
                    }

                    if !store.settings.executorModel.supportedThinkingLevels.isEmpty {
                        Picker("Executor Thinking", selection: $store.settings.executorThinking) {
                            ForEach(store.settings.executorModel.supportedThinkingLevels) { level in
                                Text(level.label).tag(level)
                            }
                        }
                    }

                    Toggle("Auto-fallback to Free Helium", isOn: $store.settings.autoFallbackToFree)
                    Toggle("Spoken-style Siri responses", isOn: $store.settings.voiceConciseMode)
                    Toggle("Auto-speak replies", isOn: $store.settings.autoSpeakReplies)

                    VStack(alignment: .leading, spacing: 6) {
                        Text("Personal Instructions (Optional)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(.secondary)
                        TextField("Prefer metric units, concise coaching…", text: $store.settings.customSystemPrompt, axis: .vertical)
                            .lineLimit(2...5)
                    }
                }

                Section("Security & Privacy") {
                    Toggle("Require Face ID / Passcode", isOn: Binding(
                        get: { store.settings.faceIDLockEnabled },
                        set: { enable in
                            if enable {
                                verifyBiometricAvailability()
                            } else {
                                store.settings.faceIDLockEnabled = false
                                faceIDError = nil
                            }
                        }
                    ))

                    if let faceIDError = faceIDError {
                        Text(faceIDError)
                            .font(.caption)
                            .foregroundStyle(.orange)
                    }

                    Button("Clear All Chat History", role: .destructive) {
                        store.clearAllSessions()
                    }
                }
            }
            .navigationTitle("Settings")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func saveKey() {
        do {
            try KeychainStore.shared.saveApiKey(apiKeyDraft)
            apiKeyDraft = ""
            store.refreshKeychainStatus()
            keychainStatus = "Saved securely inside Apple's iOS Keychain."
            keychainIsError = false
        } catch {
            keychainStatus = error.localizedDescription
            keychainIsError = true
        }
    }

    private func runTest(_ model: GeminiModelId) {
        guard let key = KeychainStore.shared.loadApiKey() else {
            testStatus = (false, "Save an API key to Keychain first.")
            return
        }
        testingModel = model
        testStatus = nil
        Task {
            let result = await GeminiOrchestrator.shared.testApiKey(apiKey: key, model: model)
            testingModel = nil
            testStatus = result
        }
    }

    private func verifyBiometricAvailability() {
        let context = LAContext()
        var err: NSError?
        if context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &err) {
            store.settings.faceIDLockEnabled = true
            faceIDError = nil
        } else {
            store.settings.faceIDLockEnabled = false
            faceIDError = err?.localizedDescription ?? "Set an iPhone passcode or Face ID first."
        }
    }
}
