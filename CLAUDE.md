# Spell Trail — working notes

Internal notes for anyone (human or agent) changing this codebase. The public-facing
description lives in [README.md](./README.md); this file is the "how it actually works and
what to be careful about" companion.

## Where things stand

| | |
| --- | --- |
| Live at | `spelltrail.app`, `www.spelltrail.app`, `spell-trail.wishfulcoders.workers.dev` |
| Landing site | `about.spelltrail.app` (GitHub Pages, from `site/`) |
| Cloudflare account | wishfulcoders@gmail.com — account ID lives in `wrangler.prod.jsonc`, which is gitignored |
| Zone | `spelltrail.app`, active, TLS auto-renewed by Cloudflare |
| Storage | `BACKUPS` KV — optional backups only; namespace ID also in `wrangler.prod.jsonc` |
| Repo | `github.com/wishfulcoders/spell-trail`, public, committed directly to `main` |

Shipped: six tiers of 64 words, five question modes, a five-rung per-word mastery
ladder with a pass-off trail and a written-test check-off, review camp, in-session
correction, an "I don't know" escape on every question, up to six player profiles,
parent-entered word lists, firefly-bought companions, backup codes, per-player
session length, voice selection, a levelling curve with a level-up celebration,
printable practice sheets, written tests, and word lists, and a privacy page.

Also shipped, and the larger half of the app now: **pattern teaching**. A curriculum of
21 families, 52 patterns and 520 hand-aligned words (`src/curriculum/`); six pattern
exercises; a tutor that keeps evidence per pattern and a spaced-review schedule per word
(`src/tutor.js`); a daily quest and an optional starting-point check; a pattern map;
rule-based error analysis that gives specific feedback (`src/analysis.js`); a grown-up
progress report at `#report`; and "words from reading" quick-add. Each has its own
section below. The idea came from `docs/spell-trail-pattern-mastery-handoff.md`, written
by another assistant without seeing the code. **The code, not that document, is the
truth**: it is kept as the origin of the ideas, not as a spec, and several things in it
(the AI phase, phoneme data) were deliberately not built (see **Deliberately not built**).

Known gaps, in the order worth fixing:

- **`Always Use HTTPS` is off** for the zone, so `http://spelltrail.app` serves over
  plaintext instead of redirecting. Fix in Cloudflare → SSL/TLS → Edge Certificates. It
  needs dashboard access; the wrangler token cannot change zone settings.
- **The backup API has no rate limiting.** Codes have roughly 10^11 combinations so
  brute force is impractical, but a Cloudflare rate-limiting rule on `/api/backup/*`
  would close it properly. It matters more now: a backup can be 16 times larger than it
  was (4 MiB, up from 256 KiB), so abuse costs more storage and bandwidth per request.
- **Only checked in headless Chromium.** The pattern exercises, quest, report and print
  views were driven in headless Chromium. Nobody has yet been through them with real speech
  voices, on a phone, or with a screen reader, and the sort and sound-box exercises (tap
  tiles, tap bins) are the likeliest to need work there.
- **The analyzer has known weak spots.** See **Error analysis**. It would rather say
  nothing than something wrong, but it still misreads some words, mostly ones with
  ambiguous graphemes or an unstressed vowel, and a real-word swap that is not in the
  curriculum is not caught by the decoy check.
- **Thresholds and intervals are untested heuristics.** `RETAINED_*`, `TRANSFER_*`,
  `REVIEW_INTERVALS`, `FAST_LANE_STEPS`, `DUE_BACKLOG`, `SPOT_CHECK_DAYS` and
  `MISSION_SIZE` were tuned by simulating a made-up child, not by watching real ones and not
  from research. Treat them as dials, and expect to move them once real attempt logs exist.
- **`missedModes` is recorded but unused.** `awardAnswer` counts which mode each word
  was missed in. Review camp does not read it yet; weighting a review question towards
  the mode a word keeps failing in is the obvious next use.

## Run it

```bash
npm install
npm run dev
```

Progress lives in the browser with `localStorage`. There are no accounts. The only thing that
leaves the device is an optional backup the grown-up asks for — see **Backup** below.

## How a trail is built

`src/game.js` owns the round. Three inputs are independent, so a new game mode only
has to supply one of them:

- **Words** — `buildRound({ words })` takes any list: a tier, a custom pack, or the
  review queue. For a tier, `orderByNeed` puts revision first — words met but not yet
  passed off, longest-unseen first, up to half the trail — then new words, and only
  reaches for already-passed words once nothing else is left. `buildRound({ passOff: true })`
  skips all of that and builds the pass-off trail instead: every word, typed from sound
  alone (see **Mastery**).
- **Length** — `length` clamps to the pool, so a five-word pack makes a five-word trail.
- **Modes** — `planModes(length)` anchors *recall checkpoints* at roughly evenly spaced
  slots ending on the last question; every checkpoint but the last drifts one slot either
  way so two trails don't feel identical, and the two recall modes are dealt in random
  order rather than always typing first. The three supporting modes rotate between
  checkpoints. `buildRound` then caps each word's assigned mode at its `modeCeiling`
  (see **Mastery**) and, before that, swaps recall checkpoints onto words that have
  already reached the ceiling to be typed — a checkpoint landing on a word met thirty
  seconds ago would just get capped back down anyway.

Each mode declares what a word must carry (`MODE_REQUIREMENTS`). A word with no
syllable chunks cannot be a build-the-word question, so `resolveMode` steps down
`MODE_DIFFICULTY` rather than rendering something unanswerable. The same guard covers
devices with no speech voices: typing questions become memory-trail questions, which
need no audio, and written clues are shown instead.

That is the ordinary trail: a tier, a list, review camp or a pass-off. The six pattern
exercises are in `PATTERN_MODES`, which is kept *out of* `MODES`, so none of these trails
plans one. The one way they reach an ordinary trail is a second look: review camp hands out
curriculum entries, which carry alignments, so the easier mode a missed word comes back in
can be a pattern exercise. Pattern exercises need hand-aligned graphemes that only curriculum words carry, and
`supportedModes` / `resolveMode` fall back down `PATTERN_MODE_DIFFICULTY` for a word that
cannot do the mode asked. The daily quest builds its own items (see **The tutor**), and
`Game` in `App.jsx` plays whatever items it is handed, whichever builder made them.

`src/modes.jsx` holds the per-mode React components and the registry that maps a mode
name to its component and copy. Memory trail shows the word for `peekMs(word)` — longer
words get longer, capped at five seconds — then hides it and asks for it typed.

## Mastery

Every word climbs the same ladder, `MASTERY = ['new', 'seen', 'practicing', 'spelled',
'passed']` (`masteryOf`). Getting a supporting question right — listen, fill-the-gap,
build-the-word — is not spelling, so it only carries a word to `practicing`; only typing
it from the spoken word alone, correctly, on a first attempt in an ordinary trail moves
it to `spelled` (`typedDays` records the distinct days this has happened; memory trail
and second looks don't count). `passed` is reached only in a pass-off trail
(`buildRound({ passOff: true })`, scored with `awardAnswer(..., { passOff: true })`) or
by a grown-up ticking a word off on a written test (`markWritten`). There is no
`PASS_THRESHOLD` shortcut any more — a word cannot be passed off by getting lucky once
in an ordinary trail.

Any first-attempt miss, in any mode, knocks a word straight back off `passed` (down to
`new` or wherever its stats land it) — "passed off" has to keep meaning "can spell it
today", not "could once." A track's progress bar can go backwards by design.

`passOffWords(progress, words)` is the list a pass-off trail actually asks: the words not
already `passed`. A word that has been spelled from sound alone has nothing to prove, and
retesting it could only knock it back down, so it is left out.
`canPassOff(progress, words)` unlocks a list's pass-off trail once every word still to pass
has been met in a trail (at least `seen`), so one practice session is enough to try it; a
list with nothing left to pass off offers no pass-off at all.

`markWritten(progress, word, passed)` records the grown-up's check-off (the UI calls
`recordWritten` in `tutor.js`, which wraps it with the tutor's scheduling rule so a word
whose pattern is retained stays off the schedule; use that wherever a profile has tutor
progress):
ticked stamps the word `passed` and clears it out of review camp; unticked counts as a
miss (`missedModes.written`) and sends it back into camp, same as any other wrong answer.

`modeCeiling(progress, word)` caps how hard a word may be asked, independent of the mode
plan above: never met → listen or fill-the-gap only; met but never right → up to
build-the-word; right once → up to memory trail; right twice → typing. This is why a
child's first meeting with a word is never a blank text box. A never-met word is also
flagged `meet` on its round entry, and `Game` shows a "meet a new word" card — the word,
its sentence with the word picked out, and the audio — before the question itself.

When a typed or built answer is wrong, the feedback shows what the child produced next
to the right spelling, so a puzzling miss is a visible slip rather than a mystery.

"I don't know" (`unknown: true`) earns no XP — a fair thing to ask for, but not an
attempt, so it can't be farmed for XP by tapping it repeatedly.

A tier or list trail never moves the review *schedule* on a recognition or cued answer,
and a day is the player's local one (`dayOf` in `game.js`, rolling over at local midnight
rather than UTC, so a word missed before dinner is not "due tomorrow" ten minutes later).
`typedDays` and the schedule both count in these days.

## Review camp

A word joins review camp the moment it is missed and leaves after `REVIEW_CLEAR` (2)
clean answers, tracked per word as `sinceWrong`. The total `right` count cannot do that
job: a word can be right ten times and still have been missed this morning. A correct
second look inside a trail counts towards leaving, which is the whole point of it.

`reviewWords(progress, pool)` returns the missed words neediest-first — fewest clean
answers since the miss, then the freshest mistake. `App.jsx` passes it every word the
player could have met (the six tiers plus their own lists) and shows the track on the
trail map only when it holds something. A review trail takes the words at the *front*
of that list rather than sampling it, so the neediest words come up first.

Unticking a word on a written test (`markWritten`) is a miss like any other: it sends
the word back into camp exactly as a wrong answer in a trail would.

Review camp is its own track and **no longer feeds the daily quest**. What a quest
reviews is decided by the spaced-review schedule alone (see **The tutor**). Counting camp
as "due" as well made one miss cost days of review slots: camp needs two clean recall
answers, a quest asks a review word once, and the miss had already put the word back at
the start of the schedule. Camp is still what the trail map and the review trail use.

## Correction

A missed word comes back before the trail ends, once, one step easier than the mode it
was missed in (`easierMode` walks `MODE_DIFFICULTY` down from typing toward
listen-and-choose). Second looks are scored as practice: they update that word's record
for later review, but they do not move the streak or the accuracy counters, which
describe first attempts only — and, unlike a first-attempt miss, a wrong practice
answer cannot knock a word off `passed` (see **Mastery**).

## Word data

`src/words.js` has six tiers of sixty-four words (384 in total). Every entry carries a sentence,
syllable chunks, two plausible misspellings, and an authored fill-the-gap blank. Decoys
are hand-written because generated ones tend to be non-words a player can eliminate
without knowing the spelling. `src/game.test.js` enforces the invariants — chunks must
rejoin into the word, the sentence must contain it, and every blank must offer three
distinct options including the answer.

Trails draw their words from a pool of sixty-four, so replaying a tier gives a mostly
different set each time. A test fails the build if any word appears in two tiers.

## The pattern curriculum

`src/curriculum/index.js` (the schema is its header comment, read it before editing
content), `vowels.js` and `conventions.js`. 21 **families** (spellings that compete for
one job, such as the long i sound) hold 52 **patterns** (one spelling, or one convention)
and 520 **words**. A family's `kind` is `grapheme` (each pattern is a spelling of the
sound), `suffix` (conventions for adding an ending) or `tricky` (words with an unexpected
part). A pattern may carry a `position` (`start` / `end`) where that is clearly true;
`detectPatterns` will not find a positioned pattern anywhere else, so do not set one that
is merely usual.

Words are aligned by hand to graphemes (`src/graphemes.js`): one entry per sound,
rejoining to the word, with a split digraph written `a_e` wrapping the next grapheme
(`cake` is `c`, `a_e`, `k`). `focus` is the index of the grapheme the pattern is about.
`PATTERN_WORDS` is the flat list, with `options` (the focus grapheme first, then
plausible alternatives) computed by `focusOptions`.

Rules that `src/curriculum.test.js` enforces and a content edit must not break:

- **Distractors must not be real words.** Each word has exactly two, and a child who
  picks a real word has not been wrong. The test checks them against the curriculum and the
  tiers only, which is not a dictionary: you have to check a new one yourself.
- **Any option swap that lands on a real word must be listed in `homophones`.** `focusOptions`
  drops an alternative that spells another curriculum word or a listed homophone, and
  `analyzeAttempt` treats a typed homophone as a different slip from a sound-alike one. A
  homophone you forget to list can be offered as the "wrong" choice and be correct.
- **A `transfer` word is never taught.** At least 2 per pattern are held back, 156 in all.
  They are only ever asked cold, to see whether a pattern carries over, and a word counts
  as transfer **once**: after it has been asked it is an ordinary exposed word
  (`recordAnswer` checks `tries`). Keep them out of intro cards, sorts, spot checks and the
  starting-point check; each of those already filters them.
- A word appears in one pattern only, and a word in a tier is a different entry from one in
  the curriculum; where both exist `dedupe` in `tutor.js` prefers the curriculum entry, which
  carries the pattern.
- Suffix and tricky patterns need a `phrase` (a lowercase phrase that reads inside a
  sentence, such as "dropping the e before an ending"); `patternTitle` in `quest.js` tells
  namesake patterns apart ("ow (as in snow)").
- A word's `note` is a clue about that word, and often spells it, so it is shown **only in
  that word's feedback after a miss or "I don't know"**: never before the answer and never
  on a sort. The discover card never shows a word the session is about to ask.
- Suffix and tricky words need `alts` (wrong joins, or other spellings of the odd part),
  because their focus slot is not a sound.

## The tutor

`src/tutor.js` is pure: every function takes the progress it reads and returns a new one,
with `now` and `random` injectable, and anything that reads the curriculum takes `families`
so it can be tested on a small fixture. It sits on `game.js`: `recordAnswer` wraps
`awardAnswer`, so XP, fireflies, streaks, the mastery ladder and review camp behave
exactly as in an ordinary trail.

**`recordAnswer` is the single entry point for every answer in every kind of trail, and is
called exactly once per answer.** It is not idempotent (it appends to the attempt log and
steps the schedule), so the UI guards against a double submit. Do not add a second code path
that updates `skills`, `attempts` or the schedule.

### Evidence

Each pattern has a record in `progress.skills[patternId]` (`DEFAULT_SKILL`). What an answer
proves depends on how much help the child had (`MODE_EVIDENCE`):

| Level | Modes | Means |
| --- | --- | --- |
| recognition | listen, spot, sort | the right spelling was there to be picked |
| cued | missing, chunks, gap, boxes, fix, build, memory | something on screen carried part of the answer |
| independent | type | heard, then typed with nothing to lean on |

**A correct recognition or cued answer never counts as independent**, however many there
are. Memory trail is cued on purpose (the word was on screen a moment ago), and a *second
look* (`retry`) is capped at cued, because the right spelling was just shown in the
feedback. Only independent success moves the review schedule, the `words` / `days` lists
and the retained check.

`skillState` is one of `new`, `learning` (seen, never typed right), `practicing`,
`retained` or `transfer`. **Retained** needs `RETAINED_INDEPENDENT` independent successes in
`RETAINED_WORDS` different words on `RETAINED_DAYS` different days, with at least
`RETAINED_DELAYED` of them after a gap of a calendar day or more (so it is not one word
learned this afternoon). **Transfer** is retained plus `TRANSFER_WORDS` never-taught words
spelled right. They are separate on purpose: a pattern can be solid in the taught words and
still not carry over, and the report shows which. A starting-point miss, a transfer miss and
a diagnostic miss cost nothing (`free` in `recordAnswer`): a word never taught or never
shown, spelled another plausible way, proves nothing.

`confusions` records which grapheme the child wrote where the pattern's spelling belonged,
from the analyzer's verdict or, for the gap exercise, read off the option picked. A slip
elsewhere in the word is not a confusion about this pattern.

### The review schedule

Per word, on its `mastered` stat (`reviewStep`, `reviewDue`, `reviewRetired`; deliberately
not in `DEFAULT_WORD_STAT`, so an older save loads as it always did). `scheduleReview` in
`game.js`:

- An independent first-attempt success steps a word through `REVIEW_INTERVALS` (1, 3, 7, 14,
  30 days). A word that has never been missed skips steps (`FAST_LANE_STEPS`, the fast
  lane); a word with any miss on record takes every step. The first success always
  schedules the one-day check.
- After the last interval a word **retires** (`reviewRetired` is stamped, so retired can be
  told from never scheduled). A first-attempt miss sends any word, retired or not, back to
  the start, due the next day. Due times land on local midnight.
- Typing a word again before it is due neither advances the step nor pulls the date in.
- Recognition and cued answers leave the schedule alone, as do second looks. One exception
  is a device with no speech: `buildMission` asks review words in memory trail and flags
  them `noSpeech`, and a correct first-attempt answer there moves the schedule (the evidence
  stays cued), or a word missed on a quiet device could never leave the due list.
- **Anything that puts a spelling on screen counts as seeing the word.** `markShown` stamps
  `lastSeen` for sort cards and a discover card's example words, without changing tries,
  mastery or schedule. It is what stops a word shown in a sort earning "delayed" credit
  minutes later. Any new surface that shows words unasked must call it.
- The starting-point check's answers give pattern evidence but **never put a word on the
  review schedule** (a word never taught has nothing to review).
- The schedule alone decides what a quest reviews (`dueWords`). Review camp is separate.
- **Once a pattern is retained, its curriculum words leave the schedule**
  (`retirePattern`, run by the answer that makes it retained). Reviewing every learned word
  monthly forever would outgrow a quest's few review slots. Each retained pattern gets a
  **spot check** instead: one taught, already-met word (never a transfer word), typed cold.
  The first check comes `FIRST_SPOT_CHECK_DAYS` after retention, because a pattern can be
  retained after a single overnight gap and a month is too long to wait for the next look;
  later checks recur every `SPOT_CHECK_DAYS`. Any miss on a curriculum word whose pattern is
  already retained, a spot check included, puts that word on a short ladder
  (`RETURN_INTERVALS` in `game.js`, run by `scheduleReturn`) rather than the full one, and a
  missed spot check lets `chooseFocus` pull the pattern back into focus (`checkMissed`).
- Parent-typed and tier words outside the curriculum keep their own word-level schedule,
  whatever pattern they are tagged with.
- **The backlog gate:** while more than `DUE_BACKLOG` words are due, no new pattern is
  introduced, not even one a miss flags as struggling, and `reviewSlots` grows the review
  block (up to `MISSION_REVIEW_MAX`) at the focus block's expense. A pattern the child picks
  on the pattern map overrides the gate, and skips the review block.

### Today's quest

`buildMission(progress, { pool, audio, patternId })` returns about `MISSION_SIZE` scored
items: review first (typed cold, due words most overdue first, then spot checks in whatever
slots are left), then one focus pattern, then at most one transfer probe once the pattern
has `TRANSFER_READY_AT` independent successes. `chooseFocus` picks the pattern, in order: a
pattern going badly (recent misses, a missed starting-point check); a new pattern in
curriculum order, but only while fewer than two introduced patterns sit in `learning`; a
pattern in progress; a retained pattern with transfer words not yet tried.

`buildMission` flags the focus items `taught: true`, and `recordAnswer` sets a pattern's
`introduced` from that flag **only**, never from the shape of the word: a curriculum word
met in a tier trail or a list is evidence, not an introduction. The transfer probe is
flagged `probe: true`; that flag, not `transfer`, means "a new word to try", because a
transfer word that comes back for review still carries `transfer` and is not new. With no
speech, `chooseFocus` has a rule (`quietStall`) so a pattern that has gone as far as a quiet
device can take it stops counting against the cap of two learning patterns; without it the
curriculum would deadlock.

Inside the focus block each teach word (up to `TEACH_WORDS` for a new pattern) gets a
scaffold, then a comparison, then a fix, then is typed. Rules that are easy to break:
a typing item sits at least `MIN_TYPE_GAP` places after the last item that put that word's
spelling on screen (typing straight after seeing it is copying, and `spaceOut` drops a
typing item it cannot space rather than break the rule); a never-met word is flagged `meet`
and never typed before it has been shown; the first item of a new pattern carries `intro`,
which `Game` renders as the pattern's discover card (`PatternIntro`, built from `introWords`,
which never shows a transfer word); a transfer probe or typing item needs speech, so
`audio: false` gives a quest with none.

### The starting-point check

`buildDiagnostic` is an optional, one-time check of `DIAGNOSTIC_SIZE` untaught words, one
per family at a time, all typed, so it needs speech (it returns nothing without it). It
exists so a child who already spells well is not walked through patterns they know:
patterns it passed are taught after the others, patterns it missed count as struggling.
Its answers are tagged `diagnostic`, cost nothing when wrong, and are reported separately.
`finishDiagnostic` stamps `diagnosticAt`; skipping it does the same, and `finishesDiagnostic`
marks it finished when its last answer is recorded, so closing the app on the last feedback
screen still counts. `needsDiagnostic` is also false once any pattern has been introduced
(a child already in the quest does not need it); a player with only tier history is still
offered it. It is offered, never forced.

### The attempt log and loading

`progress.attempts` keeps the last `MAX_ATTEMPTS` answers: word, mode, result, time,
evidence level, and for produced answers (`SPELLING_MODES` in `tutor.js`, the single list of modes whose answer is a spelling: type,
memory, fix, build, boxes, chunks and gap) the **raw answer typed**, plus the analyzer's tags and the confusion. A pick from
our own options is not stored: the mode and the result already say it. The log is the data
behind the report, so it is also personal data (see **Privacy**). `normalizeTutor` runs
after `normalizeProgress` on load and on restore: it fills defaults, clamps counts and drops
junk, because a restored backup is untrusted input.

## Pattern exercises

`src/exercises.jsx` (with `exercises.css`) holds the pattern exercises and
`EXERCISE_REGISTRY`, which has the same shape as the older `MODE_REGISTRY`: sound boxes
(`boxes`), the missing grapheme (`gap`), the pattern detective (`spot`), the word sort
(`sort`), the spelling detective (`fix`) and suffix words (`build`), plus the pattern
introduction card and `GraphemeWord`, which shows a word with the focus grapheme picked out
in bold and underline as well as tint, never colour alone.

Easy to get wrong: a split digraph is stored as `a_e` but shown as `a–e`, because an
underscore reads as a typo on a tile (`displayGrapheme`); sound-box tiles carry their own
ids so a repeated grapheme stays distinct, and a decoy tile equal to a grapheme already in
the word is dropped because it would be secretly correct; the sort is `quiet`, meaning the
app must not read the word aloud itself, since that gives the answer away; every exercise
has a text path, and ones that need speech (`sort`, `type`) are left out when there is no
voice.

## Error analysis

`src/analysis.js`: `analyzeAttempt(entry, attempt)` returns `{ tags, soundsRight, confusion,
message }`, where `message` is one or two sentences a child can read; `segmentWord` gives a
best-effort alignment for a word with no hand one; `detectPatterns` finds which curriculum
patterns a word contains. **Rule-based, on the device, with no AI and no network.**

It works on graphemes, not edit distance. From the word's graphemes it builds the spellings
that would still sound right (one or two graphemes swapped for another spelling of the
same sound); an attempt found among them is a choice between real spellings (*brite* for
*bright*), not a failure to hear the word. Anything else falls back to a letter alignment,
which can name only mechanical slips (omitted, added, reordered). Tags are `ERROR_TAGS`.
`homophone` is checked first and `suffix_convention` before the sound-alike route.

The design rule is **say less rather than something wrong**: "you got every sound" about a
word that was not is worse than "this one is spelled …". It never throws into a trail
(`analyzeAttempt` catches and falls back to pointing at the right spelling), and feedback
names the sound without quoting a family's "as in kite" example, which reads as a non
sequitur about another word.

Every claim in a slip message is checked against what was typed before it is shown (the
alignment can read a moved letter as one missing and one extra, as in *greatful* for
*grateful*, and "the e is missing" would then be false); if the claim does not hold the
wording falls back to `uncertain` and says only the spelling. A split digraph is never shown
raw: it reads `a–e` or in words.

`detectPatterns` results carry `confident`. A curriculum word's own pattern always is (its
graphemes were hand-aligned); for any other word a stoplist of common exception words
(`EXCEPTIONS`) returns nothing, and graphemes with more than one common reading
(`AMBIGUOUS`: `ea`, `ow`, `ou`, single vowels and so on, and a split digraph in a word with
more than one vowel) are not confident. **Only a confident match is stored as a `patternId`
(`wordgen.js`) or announced by the words-from-reading notice.** A guessed suffix base must
be a known word (tier words, curriculum words, curriculum `base` values) or come from the
entry.

Known weak spots, from the comments in the file: a grapheme that spells more than one sound
is read one way (its first-listed, usual reading in `SOUNDS`) and the rest is missed rather
than over-credited; whether a single vowel letter is long or short comes from a short list
of cases (`singleVowel`), so odd words read wrong; the "quiet syllable" rule (`unstressed`)
leaves the last vowel of a two-syllable word with a prefix (`PREFIXED`) alone, and misses
prefixes not on that list; `segmentWord` on a word with no hand alignment is a heuristic (a
split digraph is only recognised before a short list of tails, `SPLIT_TAILS`); the suffix
check ignores `er`, `y` and `s` because *water*, *very* and *bus* would be read as base plus
ending, and only knows bases from its word lists; and a real word that is not in the
curriculum is not known to be a real word. Add a test with the word before changing a rule.

## Quest, pattern map and end screens

`src/Quest.jsx` (components) and `src/quest.js` (pure copy, so it is tested without
rendering): today's quest card, with one line saying what it covers (it gives both numbers
when it reviews fewer words than are due, and mentions spot checks); the starting-point
offer; the pattern map, grouped by `group`, collapsible, where tapping a pattern starts a
session on just that pattern; the discover card inside a trail; and the end screens, which
say what moved up a step and when a word comes back (`comesBack` only speaks when the
answer actually moved the date). A pattern's state is always said in words, never colour
alone. Transfer is shown as a mark of its own rather than another rung, because it is a
different claim.

## The progress report

`src/Report.jsx` and `src/report.js`, at `#report`, reached from **Players & word lists**.
It reads this player's local progress and sends nothing anywhere.

It is **a record of practice, not an assessment**, and several rules follow:

- **No blended grade.** Typed accuracy (this week against last, from first-attempt typed
  answers on taught words), delayed recall, transfer and the starting-point result are
  four different questions and are shown separately (`reportSummary`). Untaught words (the
  check, transfer probes) are kept out of the typed number so they cannot drag it down.
- **No diagnostic claims.** No wording says what a child "struggles with" or has a
  condition. Slips are phrased as what happened (`SLIP_PHRASES`: "Missed or added a silent
  letter"), and `describeTally` says when there are too few answers (`MIN_ANSWERS`) to read
  anything into a count.
- Tallies count **answers** and say so, with how many different words they were (one word
  typed on three days is three answers, not three words). Remembered patterns are listed by
  name. "I don't know" answers are left out of recent misspellings.
- It lists mix-ups, recent misspellings (this is where the raw typed answers are shown),
  patterns by state, how many words are due, and up to `MAX_SUGGESTIONS` things to try next.
- It prints with the same print rules as the practice sheets (`report.css`).

## Words from reading

`src/bookwords.js`: a word noticed while reading is added in one step to a list named
**Book words** (`BOOK_LIST_NAME`). It is an ordinary list, with the same parser, builder and
cap (`MAX_PACK_WORDS`), so everything a list does (trail, edit, print, written test) works on
it. `noticeWord` tells the grown-up what the app saw in it, such as that *delight* has `igh`;
a curriculum word is shown with its hand alignment, any other with `segmentWord`'s guess.
`checkBookWord` refuses anything that is not one plausible word, with a reason (`many`,
`invalid`, `short`, `long`, `novowel`), and `noticeWord` announces only a confident pattern.
`addBookWord` returns a status (`added`, `duplicate`, `full`, `empty`, plus those reasons)
rather than throwing, and changes nothing unless it adds.

Focus moves to the page heading on every trail screen and view change (`App.jsx`), so a
keyboard or screen-reader user lands at the top of what is new. Keep that when adding a view.

## Deliberately not built

So nobody assumes otherwise: **no AI or LLM feature** (the handoff doc's phase 3), **no
phoneme-level data or pronunciation dictionary** (alignment is by hand for the curriculum
and a heuristic otherwise), **no handwriting input**, **no accounts or sync**. Adding any of
them changes what the privacy page must say.

## Players and custom word lists

Up to six players share a device, each with separate progress, badges, companions, and
word lists. A save from the earlier single-player version is migrated into the first
profile rather than discarded. Names and companions are editable under **Players & word
lists**.

Grown-ups can type in a weekly spelling list under **Players & word lists**. Entries are
one per line or comma-separated, and `word: sentence` supplies your own sentence.
A typed-in word that a tier already carries reuses the curated entry, its hand-written
decoys and sentence included (the parent's own sentence still wins), and since progress is
keyed by the word itself it is one word passed off in both places. Otherwise
`src/wordgen.js` syllabifies each word and generates misspellings so a bare list still
plays every game mode.

`wordgen.js` also tags each word with a pattern (`patternTag`): a curriculum word says so
itself, any other takes the first pattern `detectPatterns` finds. **Only the tag is kept**,
never graphemes, focus or options, because the automatic segmentation is best-effort and
must not drive the tile exercises. An answer to a tagged list word is credited to that
pattern (an independent one counts toward it) but does not count as the pattern being
taught, and list words keep their own word-level schedule.

Each profile remembers `lastSelection`. `defaultSelection` (`src/profiles.js`) opens the
app on whatever the player picked last, else their newest word list, else Base Camp —
so a player who's mid-way through a custom list lands back on it rather than the tiers.

## Printing

`src/print.js` is the paper half of the app: `printableLists(profile)` (this player's
packs first, then the six tiers), `sheetWords` and the three `SHEETS` — a look-say-cover-
write practice table, a written test whose answer key breaks onto its own page, and a plain
word list. `PrintSheets` in `App.jsx` is the `#print` view, reached from **Players & word
lists** (the card, or the Print button on a pack row, which opens on that pack). The
preview is the same markup the printer gets; `@media print` in `styles.css` only strips the
app chrome and the controls. A tier narrows to the words met but not yet passed
(`learningWords`) when the grown-up leaves the box ticked, since all 64 is four pages of
words the child has mostly passed or never met; a pack always prints whole. Printing
touches no progress — a marked test is ticked off under **Written test** (`markWritten`).

## Levelling

`xpForLevelUp(level)` grows geometrically from 350 XP, capped at 2500 so high levels stay
reachable. A default eight-word trail is worth roughly 105-155 XP, so level 2 arrives after two
to three trails and each level after that takes a little longer. Crossing a level pays a firefly
bonus (`levelUpBonus`) rather than XP, so the reward feeds the companion shop instead of
compounding back into the curve it came from. `settleLevelUps` awards every level crossed, so a
single answer that jumps two still pays both.

Players from the old flat 120-XP-per-level curve are converted once on load (`migrateXp`, guarded
by `xpCurve`), keeping both their level and their progress through it. Raw XP numbers change;
the level a child sees does not.

## Fireflies

Fireflies are the soft currency — one per correct answer, two on a streak of three or
more. They buy trail companions (`src/shop.js`), which set the player's icon and are
cosmetic only: nothing in the word list is ever gated behind them. Prices climb from 20
to 600 so the first companion lands in a couple of trails and the last is a long goal.
Three are free, so a new player always starts owning their own icon.

## Words per session

Each player has their own trail length (3, 5, 8, 12, or 16 words), set under **Players & word
lists**. `clampRoundLength` snaps any stored value to one of those, so the typing-checkpoint
plan stays predictable. Missed words still come back for a second look, so a trail can run
slightly longer than the number chosen.

## Voice

Speech uses the browser's built-in synthesis. Browsers pick a default voice that is usually the
oldest and most robotic one installed, so `src/speech.js` scores the available English voices —
rewarding Natural / Neural / Premium / Enhanced / Google voices, penalising Compact and the
macOS novelty voices — and uses the best one. Grown-ups can override the choice, and the
selection is per device rather than per player.

## Backup

There are no accounts. Backing up mints a random four-part code (`otter-sequoia-thicket-3341`)
and stores the profile blob in Cloudflare KV under that code. Entering the code on another
device pulls it down. No email, no password, and nothing identifying beyond the nicknames
already typed in.

The trade-off, stated in the UI: the code is the only key, so anyone holding it can read that
backup. Restoring replaces everything on the device.

The blob now includes each player's attempt log, **including what was typed**, so a backup
is larger than it was: `MAX_PAYLOAD_BYTES` in `worker/index.js` is 4 MiB, sized from the
largest store the app can realistically produce (six players, 400 attempts each, a stat for
every word, a year of lists), and is measured in bytes (`payloadBytes`), not string length.
The worker also turns away an upload whose `content-length` is far over the cap before parsing
it, and returns `storage` (507) when the KV write fails, which the client reports as the
service being unable to save rather than as a connection problem. `saveBackup` checks the
same limit client-side so an oversized backup fails with a clear
message rather than a slow upload. Keep the comment in step if the data grows.

A backup can be deleted from the same panel, which removes the only copy held online. Untouched
backups expire after two years.

`worker/index.js` serves `POST /api/backup`, `GET /api/backup/:code`, and
`DELETE /api/backup/:code`, falling through to static assets for everything else. The KV
namespace is bound as `BACKUPS` in `wrangler.jsonc`.

## Privacy

`src/App.jsx` has a `Privacy` view linked from the footer and from the backup panel. It is the
user-facing statement of everything above and **must be updated whenever data handling changes**.
Two things in it are easy to get wrong and worth preserving:

- The app keeps a record of each player's recent answers, **including what was typed**, on
  the device, and it is part of a backup. The page says so, and that the typed answers are
  what let the app tell *brite* from *bright* and fill the report. If the attempt log
  grows a field, or anything starts leaving the device, update the page in the same change.
  The error analysis stays on the device, with no network call; say so only while true.
- Some browsers, including Chrome's better voices, synthesise speech in the cloud, so the word
  and its sentence go to the browser maker. That is disclosed.
- Cloudflare Web Analytics is disclosed by name. If it is ever switched off, remove that section
  rather than leaving the page overstating what is collected.

## Fonts

DM Sans and Manrope are self-hosted from `public/fonts` as latin-subset variable fonts
(about 60 kB total, one file per family) and preloaded in `index.html`, so no font network
is involved. `site/fonts` holds the same two files for the landing page, for the same reason.

The one third-party request the site makes is the Cloudflare Web Analytics beacon, which
Cloudflare injects at the edge on the `spelltrail.app` zone (it does not appear on
`workers.dev`). It is cookieless and does not identify visitors, and the privacy page says
so explicitly. Turning off Web Analytics auto-install for the zone would remove it — if
that ever happens, update the privacy page to match.

## Checks

```bash
npm test
```

```bash
npm run build
```

## Supporting the project

The heart in the footer and the card in the grown-ups area both point at `SUPPORT_URL`, a single
exported constant at the top of `src/App.jsx`. Change it there and both follow.

## The studio line

The footer carries **A Wishful Coders app**, linking to `STUDIO_URL`
(`https://wishfulcoders.com`) — the same wording and link every Wishful Coders app should
use, so the studio reads the same wherever someone meets it. Markup is
`<a class="studio-line">A <b>Wishful Coders</b> app</a>`.

## Configuration and deploys

Since the repo went public there are **two** Worker configs, and the split is the only
thing stopping a contributor from deploying over production:

| File | Tracked? | Holds |
| --- | --- | --- |
| `wrangler.jsonc` | committed | No account ID, a `REPLACE_WITH_YOUR_OWN_KV_NAMESPACE_ID` placeholder, no custom domains |
| `wrangler.prod.jsonc` | **gitignored** | The real account ID, the real `BACKUPS` namespace ID, and the `spelltrail.app` / `www` custom domains |

`npm run deploy` passes `-c wrangler.prod.jsonc`, so it only works on a machine that has
that file. A fresh clone that runs `wrangler deploy` hits its own account and fails on the
placeholder namespace — which is the intended, loud failure.

Wrangler has no environment-variable substitution for binding IDs (only `account_id` has
a `CLOUDFLARE_ACCOUNT_ID` equivalent), so a second config file is the mechanism rather
than `.env`. **Don't reintroduce the IDs into `wrangler.jsonc`.** If `wrangler.prod.jsonc`
is ever lost, both IDs are readable from the Cloudflare dashboard.

```bash
npm run deploy
```

To run the API locally (the plain `npm run dev` Vite server has no Worker, so backup calls
404). This uses the committed config, so it needs your own KV namespace id pasted in:

```bash
npx wrangler kv namespace create BACKUPS   # once
npx wrangler dev
```

## The landing site

`site/` is a single hand-written `index.html` with no build step, served by GitHub Pages at
`about.spelltrail.app` via `.github/workflows/pages.yml` and `site/CNAME`. It is the public
front for the project — what Spell Trail is, and where the code lives — and deliberately
does not duplicate the app's own privacy page, which stays canonical inside the app.

Anything that changes the pitch (new modes, new tiers, a changed support address) should be
reflected there too. It has no dependencies and no analytics; keep it that way.

### Search and assistant metadata

The landing page is written to be found for "free spelling app for kids, no ads" and to be
quoted by assistants. The rules, in order of leverage:

- **One description.** The sentence in the landing page's `<meta name="description">` is
  the description of Spell Trail. It is repeated in `index.html`, `public/llms.txt`,
  `site/llms.txt`, both JSON-LD graphs, and the hub's `apps.ts`. Change it in all of them.
- **The lede under the H1 is a quick answer**: 40–60 words that say what it is, who it is
  for, and that it is free with no ads and no account. Assume it gets quoted verbatim.
- **The FAQ section and the `FAQPage` JSON-LD must match word for word.** Edit both. New
  capabilities (patterns, feedback, the report) go in the feature list, body copy and FAQ,
  never in the description sentence. Claims stay modest: it teaches spelling patterns and
  gives specific feedback; it does not diagnose or treat anything, and nothing says the
  approach is research-proven.
- **Entity ids are shared.** The Organization (`https://wishfulcoders.com/#organization`)
  and Person (`https://wishfulcoders.com/about/#person`) ids are the hub's. The app id
  (`https://spelltrail.app/#app`) is used by both the landing page and the app shell.

`scripts/landing-schema.test.js` enforces all of that under `npm test`. The wider plan
lives in `wishful_coders_planning/growth-plan.md`.

`public/robots.txt`, `public/sitemap.xml`, and `public/llms.txt` ship with the app;
`site/` carries its own copies for `about.spelltrail.app`. After a deploy, resubmit the
sitemap in Google Search Console and Bing Webmaster Tools if the page set changed.

## Email

`support@spelltrail.app` forwards to `wishfulcoders@gmail.com` through Cloudflare Email
Routing, so the address a family sees on the privacy page is the app's own rather than a
personal mailbox. It is exported as `SUPPORT_EMAIL` at the top of `src/App.jsx` — change
it there and add a matching routing rule. Nothing in the app sends or receives mail:
this is DNS and a routing rule, not code, and the Worker has no `email()` handler.

```bash
npx wrangler email routing settings spelltrail.app   # enabled / status
npx wrangler email routing rules list spelltrail.app # who forwards where
```

The zone previously used Namecheap's forwarders. Cloudflare refuses to enable while
foreign MX records are present, so those (`eforward1-5.registrar-servers.com`) and their
SPF TXT were deleted first; enabling then published Cloudflare's own MX, SPF, and DKIM
records. The catch-all is **disabled and set to drop**, so only `support@` is delivered
and mail to any other address at the domain bounces — turn the catch-all on if that is
ever not what you want.

Note the wrangler OAuth token can manage routing (`email_routing:write`) but holds no
DNS record scope, so DNS edits still need the dashboard or a `Zone → DNS → Edit` token.

## Licensing

Dual-licensed: AGPL-3.0 ([LICENSE](./LICENSE)) plus an optional commercial license
([COMMERCIAL-LICENSE.md](./COMMERCIAL-LICENSE.md)). Contributions are covered by
[CLA.md](./CLA.md). This is the studio-wide policy — keep it in step with the
`wishful_coders` repo rather than diverging here.
