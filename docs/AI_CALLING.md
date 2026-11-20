# AI Call Assistants

Business Admins open **Account → AI Call Assistants** to configure an assistant and test its saved instructions in the browser. The preview uses your microphone for a short turn, then shows the transcript, the assistant’s reply and audio you can play. The selected text model generates the reply and Sarvam Shubh speaks it. The saved greeting, model, voice, tools, call routing and recording belong to the live calling configuration.

## Configure a preview workspace

1. Open **Integrations → AI providers** and choose OpenAI, Claude or Google Gemini. Save a workspace API key and select a chat model. In **Modules**, select **Voice Preview** for that connection. Select **AI Agents** if the same connection should also serve AI bots and AI Agent chatbot steps. Existing connections use their compatible modules until you customize the selection.
2. Set the server-side `SARVAM_API_KEY` for speech transcription and synthesis. Use only the private API environment on the deployment host. The browser receives provider labels and model names.
3. Add the test workspace ID to `AI_CALL_VOICE_PREVIEW_TENANT_IDS` and set `AI_CALL_VOICE_PREVIEW_ENABLED=true` when the approved test workspace can use the provider budget. An empty list keeps preview unavailable. No settings are needed on the worker.
4. In **New assistant**, choose a role or enter a custom role. The AI model list shows each eligible Voice Preview connection’s configured chat model. Leave the model at **Choose later** to save a draft. In **Test voice**, the saved model is selected when it is available. You can change the model and language for that test. Preview turns support Hindi and English. Use sample speech without customer information for testing.

Readiness checks use local configuration. The preview shows a readiness message if the workspace or providers are unconfigured. Each workspace can run one preview at a time, start up to six per minute and start up to 30 in each 24-hour window. The service keeps the preview turn out of call history, media storage and telemetry. Processing by the configured vendors remains subject to their settings and terms.

## Live calling

The production preview flag defaults off. Browser preview is a test of speech recognition, reasoning and synthesis in Nexa Flow. To handle real calls, Nexa Flow needs its own media transport connected to the corresponding call session. Its existing WhatsApp Calling controls handle human agent signalling. A server audio peer is required to exchange audio with the assistant. Ordinary carrier phone calls would use a separate media-stream adapter.

Use a provider-authorized test number to verify two-way audio, interruption, hang-up, human handoff and provider failure before enabling AI to answer calls. Call permissions, workspace boundaries and the existing Meta onboarding hold apply to those tests.

- [Sarvam speech recognition](https://docs.sarvam.ai/api-reference/speech-to-text/transcribe) and [speech synthesis](https://docs.sarvam.ai/api-reference/text-to-speech/convert)
- [WhatsApp Business Calling platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview)
