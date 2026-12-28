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
at all, telemetry and the HUD keep working and only the AI endpoint returns 503.

## Session types & AI triggers

The backend translates the game's session type into a session profile
(practice / qualifying / race / time-trial / unknown) and the dash renders
only what that session can answer: race blocks (relative, fuel, BOX?) only
in races, qualifying gets a session clock, the elimination cut and a run
plan, time trial shows sector deltas, practice stays calm. AI advice exists
for race (pit plan) and qualifying (run plan) only. One-shot qualifying and
one-shot sprint shootout are the exception inside qualifying: a single
flying lap has no strategy, so they get no AI, no triggers, no RUN?
calculator and a calm dash (position, best lap, tyres) only.

PitAI also advises on its own at deterministic trigger moments (session
start, safety car, pit window opens, tyre cliff, undercut gap, penalty,
damage, final 5 laps, rain forecast flip, qualifying clock 5/3/1 min, cut
moves past your time). Triggers are edge-detected in the backend with
per-trigger cooldowns, a 45s global minimum interval and a budget of max 10
AI calls per session; manual GENERATE always wins. Every trigger can be
switched off in the app settings (AI TRIGGERS).

## AI guardrails

The model advises, deterministic code decides what is plausible. Every AI
plan is validated in `backend/strategyGuardrails.js` before it is shown: no
stop in a sprint/short race without damage or a real rain crossover, no
slick as a rain answer, no wet tyre for rain that arrives after the
estimated finish or below the crossover probability threshold, no immediate
stop on fresh tyres without another reason, and the compound must be in the
available sets. Qualifying advice must also fit where the driver is:
garage actions (OUT_NOW/WAIT/FINAL_RUN/STAY_IN) only in the garage, track
actions (PUSH/PREP/COOL_TYRES/ABORT_RUN/BOX_THIS_LAP) on track, and never
PUSH on an invalidated lap. A rejected plan is replaced by a deterministic
fallback that fits the situation and never shown. The prompt context carries
the same facts (sprint heuristic, laps and
estimated minutes remaining, forecast aligned to the finish, assumed pit
loss labelled as an assumption). All thresholds live in
`STRATEGY_GUARDRAIL_CONFIG` in that file.

## Rejoin traffic

"Box in lap 18" is only half a call; where you come back out matters.
`backend/rejoinTraffic.js` projects the rejoin slot deterministically
from the whole field (position, gap to leader, compound, tyre age, stops
taken): your gap to the leader plus the assumed pit loss (~22s, the same
labelled assumption as the guardrails, not measured) is the slot, and
the cars around it decide whether that is clean air, ordinary traffic or
a train. The same projection runs for boxing in 1, 2 and 3 laps, with
gaps projected at current pace (labelled when pace data is missing) and
nobody else projected to stop — cars ahead of the slot that still owe a
stop are flagged instead. An undercut window (close behind a car that
has not stopped) and the game's own `m_pitStopRejoinPosition` prediction
are included as context. The AI prompt, the REJOIN? and CROSSOVER? radio
answers all read this projection; the guardrails still decide whether a
stop is allowed at all, so rejoin traffic can make a legal stop smarter
but never make an illegal stop legal.

## Pre-start phases (grid / formation / lights)

Before lights out the dash used to look empty or stale. The game does
send explicit pre-start signals, they just were not read:
`m_safetyCarStatus` 3 means formation lap, the STLG event carries the
number of red lights, LGOT is lights out, and LapData carries
`m_gridPosition` plus `m_resultStatus` (1 = inactive, still on the
grid). `backend/racePhase.js` derives an explicit phase
(waiting/grid/formation/lights/racing) from those signals only. On the
grid the dash shows your slot, tyre-temperature window and track
temperature, and GENERATE PLAN already works so the opening plan is
ready at the start; the session-start trigger deliberately waits for
lights out. Freshness no longer relies on the session clock alone
(it can sit frozen at 0 before the start): the backend counts handled
packets, so "packets flowing, clock frozen" reads as live, while real
silence from the game still reads as waiting/stale — that part is a
game limitation PitAI cannot invent data for.

### Grid/menu diagnosis

In the strategy menu the game may send little or nothing: per the spec
(`other/Data Output from F1 25 v3.pdf`) Motion is only sent while the
player is in control (p.2-3), Session runs at 2/s and LapData at the
menu send rate (p.3-5) once transmitting, and a pause press can show
up as a lone BUTN button event (p.7) — which no longer flashes the
dash LIVE on an empty session. To see what actually arrives, open
`GET /health` while sitting on the grid: `telemetry.packetsById`,
`eventCodes`, `lastSessionPacketAt` and `lastLapDataAt` show whether
the game is sending session data at all. If only BUTN/EVENT counts
move, the game is quiet in that menu and data starts with the
formation lap; check the in-game UDP settings (enabled, broadcast or
correct IP, port 20777, send rate, format 2025 — spec p.18) if even
the formation lap stays silent.

## Advice logging & feedback (local only)

Every AI call — manual GENERATE and deterministic triggers — is
appended as one JSON line to `backend/logs/advice-log.jsonl` on the
driver's PC (override the folder with `PITAI_LOG_DIR`). Entries carry
a context summary (session, lap, position, compound/wear, fuel,
damage, penalty, weather) and the advice itself; never prompts or API
keys, and nothing leaves the machine. When the driver ignores a
"box on lap N" call and is still out two laps later, an `outcome:
"overridden"` entry is logged; stopping inside the window logs
`"followed"`. After the race, the post-race summary asks one tap —
GOOD or BAD calls — stored as a `feedback` entry. This log is the
basis for later evals and per-driver records (wear per circuit and
compound, typical pace); `GET /health` shows the log path and how
many entries this backend run wrote.

## Damage & penalty maths

Damage and penalties are quantified deterministically in
`backend/damagePenalty.js` instead of shown as bare signals. Damage
loss per lap comes from the measured pace drop when real laps exist,
otherwise from a labelled assumption table per component; the prompt
carries the cost to the finish versus the assumed pit loss and a
deterministic call (box now / stay out until the window / stay out).
If carrying the damage to the flag clearly costs more than stopping,
a "no stop" AI plan is overridden with the number in the explanation.
Irreparable faults never justify a stop on their own. Time penalties
get a plan too: serve at a coming stop when one is still owed,
otherwise the gap behind at the flag must cover the seconds, with
the shortfall named.

## Telemetry completeness (voice-engineer phase A)

The backend now parses the fields the game already sent but PitAI
ignored: track position (`lapDistance`/`trackLength`, sector starts),
pit-lane timers (measured pit-lane/stop time instead of only the 22s
assumption), penalty types and warnings, safety-car delta, fuel in
kg + mix, DRS status, FIA/marshal flags, ERS harvest/deploy, the
game's own `lapDeltaTime` estimate per tyre set, participant names,
weekend structure and the lobby settings of the current session
(parc fermé, safety-car/red-flag frequency, damage, assists).
Event codes RDFL/SCAR/DRSE/DRSD/CHQF/FTLP/COLL are tracked, and
FLBK (flashback) voids open advice in the log (`void-flashback`) and
clears actionable penalties until the next LapData packet re-syncs
them from the unserved counts — the engineer never talks about a
penalty from a rewound timeline. Unknown values stay `null`, never a
fake zero. `GET /health` shows whether the new fields are moving
(track length, lap distance, participants, lobby settings, flashback
count). This is the fundament for the quali run-timing calculator
and, later, voice conversation.

## Quali run timing (voice-engineer phase B)

"Do I still have time to pit for tyres/fuel and start another flying
lap?" is answered deterministically by `backend/qualiRunCalculator.js`,
counting backwards from the flag: rest of the in-lap (from track
position to pit entry) + pit lane in + garage/menu + pit lane out +
out-lap + an explicit 10s margin, versus `sessionTimeLeft`. The result
is a zone, not a binary: green (box now, slack named), amber (only if
you box this lap), red (window missed — with the cool-lap + push
alternative on the current set computed alongside, plus cut context
and fresh sets left). In the garage it answers with the latest
departure time instead. The dash shows it as the **RUN?** prompt in
qualifying; the banner is radio-short (max ~12 words) so a future
voice intent can speak it verbatim.

Circuit constants (pit entry/exit positions, pit-lane time, garage
overhead, fuel burn) are learned from the driver's own stops by
`backend/circuitConstants.js` and persisted next to the advice log
(`backend/logs/circuit-constants.json`). Every constant carries
provenance — `measured` with a sample count, or the labelled global
assumption — and the result reports its weakest term, so an answer
based on assumed pit-lane time never sounds measured. A stop that
gets flashback-rewound teaches nothing.

## Session analysis (analyse-engine v1)

`backend/sessionAnalysis.js` samples every completed lap (tyre wear
and surface temps per corner, lap/sector times, fuel, ERS, compound),
groups samples into stints (pit/garage visit, compound change or tyre
age reset starts a new one; flashback-rewound laps are dropped), and
reduces them to deterministic facts: wear rate per corner with
deviation from the four-corner mean, wear projection (horizon labelled
when assumed in practice), temp-window share, pace degradation and
consistency, sector loss vs own best, fuel kg/lap with range
projection, and ERS deployment. No AI in the calculation; conclusions
are facts with numbers, ready for the future voice engineer to speak.

On the dash, an **ANALYSE** button (practice, in the garage, or after
the session — never mid-race) opens a near-full-screen sheet with
swipeable pages: overview/conclusions, tyre wear chart, pace/sectors,
fuel/ERS, grid comparison (only when field data exists) and setup.
The full setup packet is not parsed yet, so the setup page shows only
known values (brake bias/TC/ABS) and explains the planned A/B stint
comparison instead of inventing advice.
