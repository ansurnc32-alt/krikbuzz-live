# AI usage

## Development assistance

OpenAI Codex was used as a coding assistant during this repository work: it inspected the existing files, proposed and edited JavaScript implementation and documentation, and ran local build/test commands. Generated changes were reviewed and tested where the local environment allowed. This statement does not imply that every integration path was tested.

## AI features in the application

- **Fan chat moderation:** the server sends the submitted message to Google Gemini for an allow/block classification. The text is treated as untrusted data. The server persists and broadcasts only an allowed message. Provider failure fails closed; it does not bypass moderation.
- **Ball commentary:** after a delivery is saved and broadcast, the server asynchronously asks Gemini for a short line using only fields from that delivery. Provider failure does not affect the score feed.
- **Ask the Match:** supported answers are computed from MongoDB Match and Ball records. The current implementation does not send questions to Gemini, so answers cannot be invented by a generative model. Unsupported questions receive an explicit unavailable response.

The Gemini API key is read only by the backend from `GEMINI_API_KEY`; it must not be placed in frontend code or committed. No live Gemini call or API key was available during local verification. Moderation and generated commentary behavior against Google’s real provider therefore remain unverified.
