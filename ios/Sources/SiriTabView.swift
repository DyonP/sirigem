import SwiftUI

struct SiriTabView: View {
    @ObservedObject var store: LocalStore

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(alignment: .top, spacing: 12) {
                        Image(systemName: "lock.shield.fill")
                            .font(.title2)
                            .foregroundStyle(.green)
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Zero API Keys in Shortcuts")
                                .font(.headline)
                            Text("Because SiriGem includes native Apple App Intents, Shortcuts calls the app directly and reads your key from the encrypted iOS Keychain.")
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .padding(.vertical, 4)
                }

                Section("1-Action Siri Shortcut (Fastest)") {
                    stepRow(1, "Open the Shortcuts app and tap +.")
                    stepRow(2, "Search for \"SiriGem\" and add the \"Ask SiriGem\" action.")
                    stepRow(3, "Rename the Shortcut to \"Ask Gemini\".")
                    stepRow(4, "Say \"Hey Siri, Ask Gemini\" — Siri asks for your question, runs \(store.settings.pipelineLabel), and speaks the reply back.")
                }

                Section("Multi-Turn Follow-Up Loop (3 Actions)") {
                    stepRow(1, "Add \"Repeat\" (set count to 10).")
                    stepRow(2, "Inside Repeat, add \"Ask SiriGem\" (leave Question blank so Siri prompts you).")
                    stepRow(3, "Add \"Ask for Input\" (Prompt: \"Anything else?\") and stop if empty or \"stop\". Your conversation history stays synced in the Chat tab!")
                }

                Section("One-Press Triggers") {
                    Label {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Action Button (iPhone 15 Pro+)")
                                .font(.subheadline.weight(.semibold))
                            Text("Settings → Action Button → Shortcut → Ask Gemini.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    } icon: {
                        Image(systemName: "button.vertical.right.press")
                            .foregroundStyle(.blue)
                    }

                    Label {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Back Tap (Any iPhone)")
                                .font(.subheadline.weight(.semibold))
                            Text("Settings → Accessibility → Touch → Back Tap → Double Tap → Ask Gemini.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    } icon: {
                        Image(systemName: "hand.tap")
                            .foregroundStyle(.blue)
                    }
                }

                Section("Tip for Free Apple ID Sideloading") {
                    Text("Because free Apple IDs cannot include Apple's paid SiriKit entitlement, launching via a Shortcut named \"Ask Gemini\" works reliably even on free sideloaded builds.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Siri Setup")
            .navigationBarTitleDisplayMode(.inline)
        }
    }

    private func stepRow(_ number: Int, _ text: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Text("\(number)")
                .font(.caption.weight(.bold))
                .foregroundStyle(.white)
                .frame(width: 22, height: 22)
                .background(Color.blue, in: Circle())
            Text(text)
                .font(.subheadline)
        }
        .padding(.vertical, 2)
    }
}
