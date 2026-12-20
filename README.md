# f1-strategy-app

PitAI: F1 game telemetry companion (mobile HUD + backend) with AI race strategy.

## AI strategy setup (free, no credit card)

The strategy AI runs on [Groq](https://console.groq.com) by default: the free
plan needs no credit card and is fast enough for a mid-race call.

1. Create a free account at https://console.groq.com
2. Create an API key at https://console.groq.com/keys
3. Copy `backend/.env.example` to `backend/.env` and set `GROQ_API_KEY=...`
4. Start the backend; `GET /health` shows `"aiProvider": "groq"` when set up.

Default model is `openai/gpt-oss-120b` (override with `GROQ_MODEL`). Free-plan
limits for that model are roughly 10 requests/min, 100 requests/day, 8K
tokens/min and 200K tokens/day — check your exact limits at
https://console.groq.com/settings/limits. A few strategy calls per race stay
well within that.

OpenAI still works as a fallback: set `OPENAI_API_KEY` instead (paid). If both
keys are set, Groq wins unless `AI_PROVIDER=openai` forces OpenAI. With no key
at all, telemetry and the HUD keep working and only the AI endpoint returns
503.
