import AppIntents
import LocalAuthentication
import SwiftUI

@main
struct SiriGemApp: App {
    @StateObject private var store = LocalStore()
    @StateObject private var speech = SpeechManager()
    @Environment(\.scenePhase) private var scenePhase

    @State private var selectedTab: Int = 0
    @State private var isUnlocked: Bool = false
    @State private var authMessage: String?

    init() {
        SiriGemShortcuts.updateAppShortcutParameters()
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if store.settings.faceIDLockEnabled && !isUnlocked {
                    lockScreen
                } else {
                    TabView(selection: $selectedTab) {
                        ChatTabView(
                            store: store,
                            speech: speech,
                            onOpenSettings: { selectedTab = 2 },
                            onOpenSiri: { selectedTab = 1 }
                        )
                        .tabItem {
                            Label("Chat", systemImage: "bubble.left.and.bubble.right.fill")
                        }
                        .tag(0)

                        SiriTabView(store: store)
                            .tabItem {
                                Label("Siri Setup", systemImage: "mic.fill")
                            }
                            .tag(1)

                        SettingsTabView(store: store)
                            .tabItem {
                                Label("Settings", systemImage: "gearshape.fill")
                            }
                            .tag(2)
                    }
                    .tint(.blue)
                }
            }
            .preferredColorScheme(.dark)
            .onAppear {
                if !store.settings.faceIDLockEnabled {
                    isUnlocked = true
                } else {
                    authenticate()
                }
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active {
                    store.reloadFromDisk()
                    if !store.settings.faceIDLockEnabled {
                        isUnlocked = true
                    }
                } else if phase == .background && store.settings.faceIDLockEnabled {
                    isUnlocked = false
                }
            }
        }
    }

    private var lockScreen: some View {
        VStack(spacing: 18) {
            ZStack {
                RoundedRectangle(cornerRadius: 22, style: .continuous)
                    .fill(Color.blue.opacity(0.18))
                    .frame(width: 72, height: 72)
                Image(systemName: "faceid")
                    .font(.system(size: 32, weight: .medium))
                    .foregroundStyle(.blue)
            }
            Text("SiriGem Locked")
                .font(.title2.weight(.bold))
            if let authMessage = authMessage {
                Text(authMessage)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 32)
            }
            Button("Unlock with Face ID / Passcode") {
                authenticate()
            }
            .buttonStyle(.borderedProminent)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemBackground))
    }

    private func authenticate() {
        let context = LAContext()
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else {
            isUnlocked = true
            return
        }
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "Unlock SiriGem to access your chats and API settings.") { success, evalError in
            Task { @MainActor in
                if success {
                    isUnlocked = true
                    authMessage = nil
                } else {
                    authMessage = evalError?.localizedDescription ?? "Authentication canceled."
                }
            }
        }
    }
}
