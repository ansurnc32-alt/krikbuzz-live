# AI usage log

## Development assistance

OpenAI Codex was used to inspect, edit, and document the JavaScript application and to run local test/build commands. Image-generation tooling was used to create original fictional cricket character, stadium, and crest assets used in the frontend. These tools did not provide live sports data. Code and assets were reviewed in the workspace; a successful production build does not establish live backend integration.

## Application AI features

- **Gemini chat moderation**: the server sends submitted message text as untrusted input for an allow/block classification. A blocked message is rejected; provider failure fails closed and is not silently accepted.
- **Gemini ball commentary**: after a delivery is persisted and broadcast, the server asynchronously requests one concise line using that delivery's fields. Failure is isolated from live scoring.
- **Ask the Match**: answers are computed from MongoDB match and ball data. Questions are not currently sent to Gemini; unsupported facts are reported unavailable.

`GEMINI_API_KEY` is server-only. `GEMINI_MODEL` is configurable and currently documented as `gemini-3.5-flash-lite`. No successful real Gemini moderation/commentary request is verified in the latest environment. Automated provider behavior tests use doubles and are not live-provider tests.
