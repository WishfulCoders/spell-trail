# Spell Trail — Spelling Pattern Mastery

## Coding session handoff

### Vision

Evolve Spell Trail from a word-list spelling practice app into an adaptive spelling tutor that teaches the relationships between sounds, written patterns, and meaningful word parts. The goal is durable spelling ability and transfer to unfamiliar words, not merely memorizing a weekly list.

The initial use case is a fifth-grade learner who reads frequently, often spells words phonetically, and finds handwriting effortful. Keep practice short (around five minutes), age-respectful, low-friction, and encouraging. Do not assume a diagnosis or treat app scores as clinical assessments.

## 1. Learning model

Teach three complementary skills:

- **Phoneme–grapheme mapping:** identify sounds and connect them to letters or letter groups.
- **Orthographic patterns:** learn common spelling conventions, their positional constraints, alternatives, and exceptions.
- **Morphology:** use bases, prefixes, suffixes, and related words to explain spellings that pronunciation alone cannot resolve.

Orthographic mapping is a memory-forming process, not simply visual memorization or a game mechanic. Support it by connecting pronunciation, spelling, and meaning, followed by retrieval and feedback.

A learner who writes `brite` for `bright` has represented the sounds plausibly but has not retrieved the conventional spelling. A learner who writes `bigt` may have omitted a sound or confused the written pattern; confirm rather than assume the cause.

### Important design principle

Teach patterns as useful tendencies rather than universal rules. Hearing a long I sound cannot uniquely determine whether it is written `igh`, `i_e`, `ie`, or another spelling. Provide word meaning, context, and repeated retrieval. Do not treat a phonologically plausible nonword as a failure of phonemic awareness.

## 2. Core gameplay loop

1. **Review:** retrieve two or three due words without seeing their spelling.
2. **Discover:** introduce one sound, spelling pattern, or word family.
3. **Map:** say the word, segment sounds, and connect them to grapheme tiles.
4. **Compare:** sort words or contrast plausible spelling alternatives.
5. **Retrieve:** remove visual hints and spell a spoken word in context.
6. **Transfer:** try an unpracticed word or meaningful related form, with appropriate scaffolding.
7. **Celebrate:** show a specific skill gained and schedule the next review.

Sessions should end naturally after about five minutes, with an optional continuation. Avoid timers that penalize slow responses, lost streak penalties, or excessive copying. Keep rewards secondary to learning.

### Example: long I and `igh`

- Hear “bright” in “The bright sun lit the room.”
- Map four sounds: `b | r | igh | t`.
- Highlight `igh` as one grapheme representing long I.
- Compare `bright`, `night`, `light`, and `sight` with `kite` and `time`.
- Fill in the missing grapheme: `br___t`.
- Hide the word; play audio; ask for the entire spelling.
- Later, practice `flight` as a transfer item and revisit `bright` after a delay.

Do not count an unprompted alternative plausible spelling of an unfamiliar word as proof that a pattern was not learned. Use real-word exposure and context, then measure retention separately.

## 3. Exercise types

| Exercise | Interaction | Skill measured |
|---|---|---|
| Sound boxes | Move grapheme tiles into phoneme slots | Sound segmentation and mapping |
| Pattern detective | Highlight the letters representing a sound | Recognition |
| Word sort | Group words by `ai`, `ay`, `a_e`, etc. | Pattern discrimination |
| Missing grapheme | Fill in one target letter group | Cued retrieval |
| Hear and spell | Type a spoken word from a sentence | Independent encoding |
| Word family builder | Combine base and affixes | Morphological awareness |
| Spelling detective | Correct a plausible misspelling and explain why | Error awareness |
| Transfer challenge | Apply a convention to a new example | Generalization |
| Book word capture | Parent or learner adds a word encountered while reading | Reading-to-spelling connection |

Recognition and cued exercises are scaffolds, not substitutes for independent spelling. A multiple-choice success must not be counted as independent mastery. Use typing or tiles by default, optionally support handwriting separately. Disable autocorrect, suggestions, and spellcheck where technically possible during assessment.

## 4. Initial curriculum

Begin with a short diagnostic sampler rather than assigning kindergarten-level material to an older reader. Select instruction based on observed needs, not grade alone.

| Pattern family | Example patterns and words |
|---|---|
| Long vowels | `ai/ay/a_e`: rain, play, cake; `igh/i_e`: night, kite; `ee/ea`: green, team |
| Consonant conventions | `ck/k`, `tch/ch`, `dge/ge`: back, milk, match, much, bridge, age |
| R-controlled vowels | `ar`, `or`, `er/ir/ur`: cart, storm, her, bird, turn |
| Other vowel teams | `oi/oy`, `ou/ow`, `oo`: coin, boy, cloud, cow, moon, book |
| Syllables | Closed, open, vowel-consonant-e, vowel team, r-controlled, consonant-le |
| Suffix changes | hop → hopping; hope → hoping; happy → happiness |
| Meaningful word families | sign/signature, heal/health, act/action, magic/magician |
| Advanced endings | `-tion`, `-sion`, `-able`, `-ible`, `-ous` |
| Irregular/high-frequency words | said, does, enough, because; explicitly map predictable and unexpected parts |
| Unstressed vowels | Schwa and related forms: photograph/photography, define/definition |

MVP scope: 6–10 pattern families and roughly 60–100 curated words, with difficulty variation and reserved transfer examples. Expand after validating the exercise loop. Use American English initially as a proposed default; support dialect and regional spelling variations later.

## 5. Error analysis

Store the exact attempted spelling before normalization, the expected word, context, exercise type, hints used, and feedback. Normalize case and incidental whitespace for scoring. Handle accepted variants explicitly.

Suggested error tags (multiple labels allowed):

- Phoneme omitted, added, substituted, or reordered (only when reasonably supported).
- Plausible alternative grapheme (`nite` → `night`).
- Positional convention (`plai` → `play`).
- Silent letter or irregular correspondence (`sine` → `sign`, given the intended meaning).
- Suffix or base-word convention (`runing` → `running`).
- Unstressed vowel (`defanit` → `definite`).
- Homophone/context mismatch (`there` versus `their`).
- Possible typing slip or uncertain classification.

Use curated grapheme alignments and rule-based matching first. Raw Levenshtein distance is useful for locating edits but cannot establish the linguistic reason for an error. Avoid diagnosing dyslexia, ADHD, or processing deficits from attempts. Let the learner retry; retain the original attempt for analysis.

Feedback example: “You represented all the sounds in bright. This word uses igh for the long I sound. Try building b–r–igh–t.” Then remove the answer and allow retrieval again. For uncertain classifications, simply show the correct spelling and target pattern rather than inventing an explanation.

## 6. Adaptive mastery and review

Maintain separate evidence for each pattern and each word:

- Recognition, cued recall, independent recall, delayed retention, and transfer.
- Number of attempts, independent successes, hint usage, recent errors, and review due date.
- Pattern-specific confusions (e.g. `igh` repeatedly replaced by `i_e`).

Proposed MVP states: New → Learning → Practicing → Retained → Transfer demonstrated. These are product heuristics, not standardized reading levels.

A starting rule for pattern retention: at least five independent correct responses across three distinct words and two sessions, including a delayed review at least a day later. Transfer demonstrated requires successful, unhinted spelling of at least two reserved examples under fair conditions. Keep transfer separate from retention; unfamiliar words with ambiguous spellings may require prior exposure. Tune thresholds after observing real learners.

Initial spaced review intervals: next day, 3 days, 7 days, 14 days, 30 days after successful independent retrieval. On failure, offer corrective practice and bring review forward; do not erase all progress. Do not advance a word on recognition alone or count immediate copying as recall.

Session selection pseudocode:

```text
choose 2–3 due words, prioritizing recent confusions
choose one weak pattern (or new pattern if current workload is low)
select an example and a scaffold appropriate to prior performance
schedule independent recall after intervening items
occasionally select a reserved transfer item
stop at the time budget or learner request
```

## 7. AI integration: useful, but not required

### Recommended architecture

Keep the curriculum, answer keys, mastery updates, review scheduling, and core exercises deterministic. Use AI as an optional authoring and explanation assistant. The app must remain usable without an internet connection or AI response wherever practical.

High-value AI features:

- **Curriculum authoring:** propose additional examples, contrast sets, age-appropriate sentences, and word-family exercises for human review.
- **Misspelling analysis:** suggest likely error tags from a target word, its verified grapheme mapping, and the learner's attempted spelling; permit uncertainty.
- **Personalized coaching:** phrase verified explanations in short, encouraging, age-appropriate language.
- **Book word capture:** suggest candidate patterns for a word entered from a book and create practice using validated data.
- **Parent summaries:** explain recurring spelling confusions and suggest a few next activities based on actual recorded evidence.

Avoid using an LLM as the sole authority for phoneme segmentation, pronunciation, etymology, spelling rules, correctness, or educational diagnosis. Use a reviewed word bank and, where useful, a pronunciation dictionary such as CMUdict as an input, recognizing dialect differences and dictionary limitations. Grapheme alignment and morphology still need separate validation.

### Suggested structured AI request/response

```json
{
  "target": "bright",
  "attempt": "brite",
  "verifiedPattern": "long_i_igh",
  "verifiedGraphemes": ["b", "r", "igh", "t"],
  "allowedErrorTags": ["alternative_grapheme", "uncertain"],
  "requestedOutput": "short_feedback"
}
```

```json
{
  "errorTags": ["alternative_grapheme"],
  "confidence": "high",
  "feedback": "You got the sounds right. Bright uses igh for long I.",
  "suggestedExercise": "missing_grapheme"
}
```

Validate schema, allowed tags, word references, length, and consistency with verified facts. Treat confidence as a model estimate, not a calibrated probability. Fall back to curated templates on failure. Never let the model directly modify mastery scores or publish unreviewed curriculum.

Use server-side API calls with authentication, rate limits, caching, budget caps, and no client-side secrets. Prefer pre-generating reusable content over making an AI request for every answer. A parent-facing AI feature should be opt-in; avoid unrestricted child-facing chat. Minimize data sent to external providers: omit names, birth dates, diagnoses, school details, free-form personal text, and identifiers unless genuinely necessary and properly authorized. Review applicable children's privacy requirements (including COPPA where applicable), provider retention terms, parental controls, deletion, and consent before launch. Do not assume an API integration is automatically compliant.

## 8. Suggested data model (adapt to existing stack)

```ts
type ExerciseKind = 'sound_boxes' | 'recognition' | 'sort' |
  'missing_grapheme' | 'dictation' | 'word_family' | 'correction' | 'transfer';

interface SpellingPattern {
  id: string;
  name: string;
  category: 'phonics' | 'orthography' | 'morphology';
  explanation: string;
  prerequisites: string[];
  alternatives: string[];
  exceptions: string[];
}

interface WordEntry {
  id: string;
  spelling: string;
  acceptedVariants: string[];
  dialect: string;
  phonemes: string[];
  graphemeAlignment: { grapheme: string; phonemeIndices: number[] }[];
  patternIds: string[];
  morphemes?: string[];
  sentence: string;
  meaning?: string;
  audioRef?: string;
  split: 'instruction' | 'transfer';
  reviewStatus: 'draft' | 'verified';
  contentVersion: number;
}

interface Attempt {
  id: string;
  learnerId: string;
  wordId: string;
  targetPatternId: string;
  exercise: ExerciseKind;
  rawAnswer: string;
  correct: boolean;
  hintsUsed: number;
  answerPreviouslyShown: boolean;
  independent: boolean;
  errorTags: string[];
  timestamp: string;
  sessionId: string;
  contentVersion: number;
}

interface SkillProgress {
  learnerId: string;
  patternId: string;
  recognitionSuccesses: number;
  cuedSuccesses: number;
  independentSuccesses: number;
  delayedSuccesses: number;
  transferSuccesses: number;
  state: 'new' | 'learning' | 'practicing' | 'retained' | 'transfer';
}

interface WordReview {
  learnerId: string;
  wordId: string;
  dueAt: string;
  intervalDays: number;
  independentSuccesses: number;
  lastReviewedAt?: string;
}
```

These interfaces are illustrative, not a required implementation. Grapheme alignment needs to accommodate silent letters and discontinuous graphemes (e.g. `a_e`); extend the representation with character spans before supporting these cases. Derive progress reproducibly from attempts or maintain transactionally updated aggregates. Record exposure history to prevent rehearsed examples from being mislabeled as transfer.

## 9. UI ideas

- **Today:** one five-minute mission with a clear start button; resume if interrupted.
- **Pattern map:** grouped skill tree, showing learning versus retained versus transfer evidence.
- **Word lab:** sound boxes, audio replay, letter tiles, word comparisons, and concise explanations.
- **My tricky words:** practice recurring confusions without shame-based labels.
- **Parent dashboard:** independent spelling accuracy, delayed retention, recurring pattern confusions, and suggested practice. Avoid a single opaque mastery percentage.
- **Book detective:** notice a word while reading, identify its unusual spelling, and revisit it later.

Use large touch targets, optional narration, keyboard accessibility, and minimal animations. Avoid relying on color alone. Integrate existing Spell Trail rewards if present, but reward effort, retrieval, and progress rather than speed.

## 10. Implementation sequence

### Phase 0 — inspect the existing app

Identify framework, storage, current word lists, exercise engine, audio support, learner profiles, reward system, and data migrations. Reuse components where possible. Do not rewrite the application solely to introduce pattern mastery.

### Phase 1 — deterministic vertical slice

- Add pattern and verified word definitions.
- Seed `igh`, `i_e`, `ai`, `ay`, and `a_e` examples.
- Implement audio/context presentation, sound mapping, missing-grapheme practice, and independent dictation.
- Record attempts and schedule delayed reviews.
- Show pattern-level progress and a five-minute session.

### Phase 2 — adaptive practice

- Add diagnostic sampler, rule-based error tagging, confusion-driven selection, and reserved transfer items.
- Add word families and suffix conventions.
- Build a simple parent dashboard and book-word intake.

### Phase 3 — optional AI

- Start with developer/parent-facing curriculum generation and review.
- Introduce constrained error feedback and summaries only after validation.
- Evaluate AI against curated explanations for correctness, usefulness, privacy, latency, and cost.

## 11. Acceptance tests and success metrics

- `brite` for `bright` gets alternative-grapheme feedback, not a generic sound failure.
- `night` and `knight` are distinguished by sentence meaning; accepted regional variants are handled explicitly.
- A correct multiple-choice answer never increments independent recall.
- An answer shown immediately before copying does not count as delayed retention.
- Previously taught words are not silently counted as unseen transfer items.
- Review scheduling survives app restart; duplicated submissions do not inflate mastery.
- AI timeout, malformed response, or unsupported explanation triggers a safe deterministic fallback.
- Audio, typing, and tile interactions remain usable without handwriting.
- Parent-facing metrics show change over time without diagnostic claims.

Evaluate with independent dictation before and after several weeks, delayed retention on practiced words, and performance on comparable unpracticed examples. Also track session completion, hints, and learner frustration. A small family pilot is useful for usability but cannot establish clinical efficacy.

## 12. Questions for the coding session

- Which existing Spell Trail exercise components can be reused?
- Is the initial experience local-only or synced across devices?
- How are word audio and pronunciation currently handled?
- Can the existing rewards system recognize pattern progress without rewarding guessing?
- Should the curriculum be a bundled JSON dataset, a database, or a versioned content repository?
- How will content reviewers approve AI-generated word mappings and explanations?
- What is the simplest useful diagnostic sampler for the first prototype?

## Suggested first-session prompt

> Inspect the existing Spell Trail codebase and propose a minimal implementation of pattern-based spelling instruction. Preserve existing practice and reward functionality. Build a vertical slice for long-I (`igh` versus `i_e`) and long-A (`ai`, `ay`, `a_e`) patterns using reviewed content, sound-to-grapheme mapping, missing-pattern recall, and independent audio dictation. Store attempts, distinguish recognition from independent retrieval, and implement simple spaced reviews. Provide an age-respectful five-minute practice flow. Keep AI optional and behind a structured service interface; do not require it for the MVP. Add tests for plausible spelling errors, hints, review scheduling, and transfer tracking. Explain any migration or architectural choices before expanding the scope.

## Further reading for curriculum development

- International Dyslexia Association — structured literacy: https://dyslexiaida.org/
- Reading Rockets — spelling and literacy instruction: https://www.readingrockets.org/
- CMU Pronouncing Dictionary: https://github.com/cmusphinx/cmudict

These are starting resources, not a claim that the proposed app or mastery thresholds are research-validated. This handoff was prepared without inspecting the current repository; implementation decisions and thresholds are proposals to validate in the coding session.
