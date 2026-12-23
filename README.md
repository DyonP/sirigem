# SiriGem

A **\$0** personal iPhone Progressive Web App (PWA) and Apple Shortcuts companion that puts a **Two-Stage Gemini Orchestrator → Executor** pipeline right inside Siri.

## Features

- **Two-Stage Orchestrator Pipeline:**
  - **Free Orchestrator (\$0 default):** `gemini-helium` (`high`) plans a structured execution brief → `gemini-4-hydrogen` (`low`) executes the spoken-friendly reply.
  - **Pro Neon Orchestrator (Paid Key):** `gemini-4-neon` (`high`) → `gemini-4-hydrogen` (`low`), with automatic fallback to free `gemini-helium` if a free-tier key hits a billing/quota/access error.
  - **Instant Voice (\$0):** `gemini-helium` (`medium`) → `gemini-3.5-flash-lite` for lowest latency.
- **Built-in Siri Setup Wizard:** Checkable step-by-step blueprints (**2-Stage Orchestrator Loop** & **Fast 1-Hop**) with 1-tap copy buttons for `"Hey Siri, Ask Gemini"`, Action Button, and Back Tap.
- **100% Local-First Privacy:** Your Gemini API key and conversation history live strictly on your iPhone (`localStorage`), with JSON backup/restore and an optional 4-digit PIN lock.
- **Offline-Ready iOS PWA:** Safe-area/notch insets, translucent bottom tab bar, dark/light system theme, voice dictation, speech synthesis read-aloud, and opaque iOS icons.

## Install on iPhone (\$0)

1. Open your deployed HTTPS URL in **Safari** on your iPhone.
2. Tap **Share → Add to Home Screen** (keep **Open as Web App** enabled).
3. Grab a free API key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey), paste it in **Settings**, and tap **Test Free Key (Hydrogen)**.
4. Follow the **Siri Setup** tab to wire **“Hey Siri, Ask Gemini”** in about 3 minutes.

## Local Development

```bash
npm install
npm test
npm run build
```

Deployed automatically to GitHub Pages via [.github/workflows/deploy-pages.yml](.github/workflows/deploy-pages.yml).
