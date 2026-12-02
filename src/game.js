export const STORAGE_KEY = 'spell-trail-progress-v1'

// Levelling curve. A default eight-word trail is worth roughly 105-155 XP, so
// the first level-up lands after two to three trails and each one after that
// takes a little longer. The growth is capped so high levels stay reachable
// rather than becoming a wall.
export const LEVEL_BASE_XP = 350
export const LEVEL_GROWTH = 1.15
export const LEVEL_REQUIREMENT_CAP = 2500
export const MAX_LEVEL = 50
export const XP_CURVE_VERSION = 2
const LEGACY_XP_PER_LEVEL = 120

export const SESSION_BONUS = 30
export const CORRECT_XP = 12
export const PARTICIPATION_XP = 4
export const PRACTICE_XP = 6
export const STREAK_BONUS_CAP = 5
export const STREAK_FIREFLY_BONUS_AT = 3
export const ROUND_LENGTH = 8
export const ROUND_LENGTH_OPTIONS = [3, 5, 8, 12, 16]
export const RECALL_SHARE = 0.25

export function clampRoundLength(value) {
  const wanted = Number(value)
  // Number(null) is 0, so a missing value must be rejected explicitly or an
  // older saved profile would silently drop to the shortest trail.
  if (!Number.isFinite(wanted) || wanted <= 0) return ROUND_LENGTH
  // Snap to the nearest offered size rather than allowing arbitrary lengths,
  // so the mode plan stays predictable.
  return ROUND_LENGTH_OPTIONS.reduce(
    (best, option) => (Math.abs(option - wanted) < Math.abs(best - wanted) ? option : best),
    ROUND_LENGTH,
  )
}

export const DEFAULT_WORD_STAT = Object.freeze({
  right: 0,
  tries: 0,
  // Whole-word recall answers since the last miss. This is what retires a word from review
  // camp, and it is why the total `right` count cannot do that job: a word can
  // be right ten times and still have been missed this morning.
  sinceWrong: 0,
  lastSeen: 0,
  lastWrong: 0,
  missedModes: {},
  // Distinct days on which the word was typed correctly from hearing alone,
  // on a first attempt. Memory trail does not count: the word was on screen a
  // moment earlier, so it proves holding, not spelling.
  typedDays: [],
  // When the word was last typed right in a pass-off trail, or ticked by a
  // grown-up on a written test. Zero until then, and cleared by any later miss.
  passedOff: 0,
  // When a grown-up last ticked it on a written test. Informational.
  written: 0,
})

export const DEFAULT_PROGRESS = Object.freeze({
  xp: 0,
  xpCurve: XP_CURVE_VERSION,
  fireflies: 0,
  streak: 0,
  bestStreak: 0,
  wordsPracticed: 0,
  correctAnswers: 0,
  sessionsCompleted: 0,
  badges: [],
  mastered: {},
})

export const BADGES = [
  { id: 'first-step', icon: '🥾', label: 'First Step', detail: 'Finish your first trail', test: (p) => p.sessionsCompleted >= 1 },
  { id: 'bright-spark', icon: '✨', label: 'Bright Spark', detail: 'Reach a 5-answer streak', test: (p) => p.bestStreak >= 5 },
  { id: 'word-scout', icon: '🧭', label: 'Word Scout', detail: 'Practice 20 words', test: (p) => p.wordsPracticed >= 20 },
  { id: 'summit-star', icon: '🏔️', label: 'Summit Star', detail: 'Earn 500 XP', test: (p) => p.xp >= 500 },
]

// XP needed to go from `level` to the next one.
export function xpForLevelUp(level) {
  if (level >= MAX_LEVEL) return Infinity
  return Math.min(Math.round(LEVEL_BASE_XP * LEVEL_GROWTH ** (level - 1)), LEVEL_REQUIREMENT_CAP)
}

// Cumulative XP at which each level begins. Index 0 is unused so that
// THRESHOLDS[n] is the total XP required to be level n.
const THRESHOLDS = (() => {
  const totals = [0, 0]
  let running = 0
  for (let level = 1; level < MAX_LEVEL; level += 1) {
    running += xpForLevelUp(level)
    totals.push(running)
  }
  return totals
})()

// Total XP required to reach the start of `level`.
export function totalXpForLevel(level) {
  if (level <= 1) return 0
  return THRESHOLDS[Math.min(level, MAX_LEVEL)]
}

export function levelFromXp(xp) {
  const total = Math.max(0, Number(xp) || 0)
  for (let level = MAX_LEVEL; level >= 1; level -= 1) {
    if (total >= totalXpForLevel(level)) return level
  }
  return 1
}

export function xpIntoLevel(xp) {
  return Math.max(0, (Number(xp) || 0) - totalXpForLevel(levelFromXp(xp)))
}

export function xpToNextLevel(xp) {
  const level = levelFromXp(xp)
  if (level >= MAX_LEVEL) return 0
  return xpForLevelUp(level) - xpIntoLevel(xp)
}

export function levelProgress(xp) {
  const level = levelFromXp(xp)
  if (level >= MAX_LEVEL) return 1
  return Math.min(1, xpIntoLevel(xp) / xpForLevelUp(level))
}

// Levelling up pays out in fireflies rather than XP, so the reward feeds the
// companion shop instead of compounding back into the curve it came from.
export function levelUpBonus(level) {
  return Math.min(10 * level, 80)
}

// Awards every level crossed between two XP totals, so a single generous
// answer that jumps two levels still pays both bonuses.
export function settleLevelUps(previousXp, progress) {
  const from = levelFromXp(previousXp)
  const to = levelFromXp(progress.xp)
  if (to <= from) return { progress, levelUps: [] }
  const levelUps = []
  let fireflies = progress.fireflies
  for (let level = from + 1; level <= to; level += 1) {
    const bonus = levelUpBonus(level)
    levelUps.push({ level, fireflies: bonus })
    fireflies += bonus
  }
  return { progress: { ...progress, fireflies }, levelUps }
}

// Players who earned XP under the old flat 120-per-level curve keep the level
// they had, and their progress through it, instead of appearing to be demoted.
export function migrateXp(oldXp) {
  const xp = Math.max(0, Number(oldXp) || 0)
  const oldLevel = Math.min(Math.floor(xp / LEGACY_XP_PER_LEVEL) + 1, MAX_LEVEL)
  const into = xp % LEGACY_XP_PER_LEVEL
  const requirement = xpForLevelUp(oldLevel)
  const carried = Number.isFinite(requirement) ? Math.round((into / LEGACY_XP_PER_LEVEL) * requirement) : 0
  return totalXpForLevel(oldLevel) + carried
}

/* -------------------------------------------------------------- mastery -- */

// Every word climbs the same ladder. Getting a supporting question right is
// not spelling, so it cannot pass a word off; only typing it from the spoken
// word alone moves the top rungs, and only a pass-off trail (or a grown-up
// ticking a written test) reaches the last one. A later first-attempt miss
// knocks the word straight off the top rung again, because "passed off" has
// to keep meaning "can spell it today".
export const MASTERY = ['new', 'seen', 'practicing', 'spelled', 'passed']

export function masteryOf(progress, word) {
  const stat = progress?.mastered?.[word]
  if (!stat || !(stat.tries > 0)) return 'new'
  if (stat.passedOff) return 'passed'
  if ((stat.typedDays || []).length >= 1) return 'spelled'
  if ((stat.right || 0) > 0) return 'practicing'
  return 'seen'
}

export function masteryAtLeast(progress, word, level) {
  return MASTERY.indexOf(masteryOf(progress, word)) >= MASTERY.indexOf(level)
}

export function isPassed(progress, word) {
  return masteryOf(progress, word) === 'passed'
}

// `words` is a tier or pack word list — [{ word, ... }].
export function passedCount(progress, words) {
  return words.reduce((total, entry) => total + (isPassed(progress, entry.word) ? 1 : 0), 0)
}

export function masteryCounts(progress, words) {
  const counts = Object.fromEntries(MASTERY.map((level) => [level, 0]))
  for (const entry of words) counts[masteryOf(progress, entry.word)] += 1
  return counts
}

// The words a pass-off trail actually asks: the ones on the list that are not
// passed off yet. A word already passed off has been spelled from sound alone,
// so retyping it to retest the rest of the list is busy work — and a miss on it
// would knock it back down for nothing.
export function passOffWords(progress, words) {
  return words.filter((entry) => !isPassed(progress, entry.word))
}

// A list can be passed off once every word still to pass has been met in a
// trail. One practice session is enough: the pass-off is the test, and a child
// who wants to try it after a single run through should be allowed to find out.
// A list with nothing left to pass off has no pass-off to offer.
export function canPassOff(progress, words) {
  const left = passOffWords(progress, words)
  return left.length > 0 && left.every((entry) => masteryAtLeast(progress, entry.word, 'seen'))
}

// The hardest question a word should be asked, given how well the player
// knows it. A word never met before is only ever recognised or completed; the
// second meeting can be built from pieces; a word answered right before can be
// shown then hidden; and only a word answered right twice is typed from sound
// alone. This is what stops a child's first encounter with a word being a
// blank text box.
export function modeCeiling(progress, word) {
  const stat = progress?.mastered?.[word]
  const right = stat?.right || 0
  if (!stat || !(stat.tries > 0)) return 'missing'
  if (right === 0) return 'chunks'
  if (right === 1) return 'memory'
  return 'type'
}

export function capMode(wanted, ceiling) {
  return MODE_DIFFICULTY.indexOf(wanted) > MODE_DIFFICULTY.indexOf(ceiling) ? ceiling : wanted
}

const DAY_MS = 86_400_000

// The player's calendar day, rolling over at their local midnight. A UTC day
// would end at 5pm for a family in Denver, so a word missed before dinner would
// be "due tomorrow" ten minutes later, and an after-school trail and an
// after-dinner one would count as two days of practice.
//
// The number is the local date counted the way a UTC day number counts it
// (days since 1 Jan 1970), so day numbers stored before this changed still
// mean the same date, give or take the evening hours, rather than a different
// era. DST does not matter: the date is read, not the elapsed time.
export function dayOf(now) {
  const date = new Date(now)
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS)
}

// The timestamp of local midnight at the start of `day` (a `dayOf` number).
// Built from the date rather than day × 24h, so a day that is 23 or 25 hours
// long across a clock change still starts at midnight.
export function startOfDay(day) {
  const date = new Date(day * DAY_MS)
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()).getTime()
}

/* -------------------------------------------------------- spaced review -- */

// Days until a word comes back, one step per independent success: typed from
// sound alone, first attempt. A word's step and due time live on its stat as
// `reviewStep` and `reviewDue`; they are deliberately not in DEFAULT_WORD_STAT,
// so an older save that never had a schedule loads exactly as it always did.
// `awardAnswer` carries them through untouched — only `recordAnswer` in
// tutor.js knows whether an answer was independent.
//
// Spelled right when the last interval comes round, a word retires: it has
// held for a month after four earlier checks, and reviewing every learned
// word once a month forever would outgrow the few review slots a daily quest
// has. `reviewRetired` records when, so a retired word (no due time, retired
// stamp) can be told from one never scheduled (no due time, no stamp). Any
// later first-attempt miss puts it back at the start like any other word.
export const REVIEW_INTERVALS = [1, 3, 7, 14, 30]
export const SCHEDULE_FIELDS = ['reviewStep', 'reviewDue', 'reviewRetired']

// Tuning knob: how many steps a success moves a word that has never been
// missed. Two skips every other interval (1 day, then 7, then 30, then
// retired), which is where most of the review load comes from; a word with
// any miss on record takes every step. The first success always schedules the
// one-day check, because it is the first time the word was typed, not a review.
export const FAST_LANE_STEPS = 2

function scheduleOf(stat) {
  const out = {}
  for (const key of SCHEDULE_FIELDS) if (stat && stat[key] !== undefined) out[key] = stat[key]
  return out
}

export function isRetired(stat) {
  return Number(stat?.reviewRetired) > 0
}

// Due times land on the player's local midnight rather than exactly N×24h
// later, so a word typed at 7pm is due at breakfast the next day, not at 7pm.
// A due time saved before days were local sits at a UTC midnight instead; it
// is left alone, and only brings that one review a few hours forward or back.
export function scheduleReview(stat, success, now) {
  const step = Math.min(Math.max(0, Math.floor(Number(stat?.reviewStep) || 0)), REVIEW_INTERVALS.length)
  const due = Number(stat?.reviewDue) || 0
  if (!success) return { reviewStep: 0, reviewDue: startOfDay(dayOf(now) + 1), reviewRetired: 0 }
  // Retired stays retired: spelling it again only confirms it.
  if (isRetired(stat)) return { reviewStep: step, reviewDue: 0, reviewRetired: Number(stat.reviewRetired) }
  // Typing a word again before it is due proves nothing about spacing, so it
  // neither advances the step nor pulls the next review closer.
  if (step > 0 && due > now) return { reviewStep: step, reviewDue: due, reviewRetired: 0 }
  if (step >= REVIEW_INTERVALS.length) return { reviewStep: step, reviewDue: 0, reviewRetired: now }
  const clean = !(Number(stat?.lastWrong) > 0)
  const next = Math.min(step + (clean && step > 0 ? FAST_LANE_STEPS : 1), REVIEW_INTERVALS.length)
  return { reviewStep: next, reviewDue: startOfDay(dayOf(now) + REVIEW_INTERVALS[next - 1]), reviewRetired: 0 }
}

// The short way back for a word whose pattern is already retained (see
// recordAnswer in tutor.js). The pattern has proved itself, so one missed word
// is a slip to recheck, not a word to relearn over two months: the miss brings
// it back the next day, a success then brings it back once more about a week
// later, and a success then retires it again. A miss anywhere on the way
// restarts it. Tuning knob, like FAST_LANE_STEPS.
export const RETURN_INTERVALS = [1, 7]

export function scheduleReturn(stat, success, now) {
  const step = Math.min(Math.max(0, Math.floor(Number(stat?.reviewStep) || 0)), RETURN_INTERVALS.length - 1)
  const due = Number(stat?.reviewDue) || 0
  if (!success) return { reviewStep: 0, reviewDue: startOfDay(dayOf(now) + RETURN_INTERVALS[0]), reviewRetired: 0 }
  if (isRetired(stat)) return { reviewStep: step, reviewDue: 0, reviewRetired: Number(stat.reviewRetired) }
  // Spelled again before it comes back, say later the same day as the miss,
  // it has not been rechecked yet.
  if (due > now) return { reviewStep: step, reviewDue: due, reviewRetired: 0 }
  const next = step + 1
  if (next >= RETURN_INTERVALS.length) return { reviewStep: step, reviewDue: 0, reviewRetired: now }
  return { reviewStep: next, reviewDue: startOfDay(dayOf(now) + RETURN_INTERVALS[next]), reviewRetired: 0 }
}

// A grown-up marking the written test. Ticked means the word is passed off
// and leaves review camp; unticked means it was misspelled on paper, which is
// a miss like any other and sends it back to camp. Spelling to dictation on
// paper is independent spelling, so it moves the review schedule the same way
// a typed answer does.
//
// `schedule` decides the word's review fields; the tutor passes its own (see
// recordWritten in tutor.js) so a word whose pattern is retained stays off the
// schedule. On its own this moves the ordinary ladder.
export function markWritten(progress, word, passed, { now = Date.now(), schedule = scheduleReview } = {}) {
  const previous = progress.mastered[word] || DEFAULT_WORD_STAT
  const stat = passed
    ? {
      ...previous,
      ...schedule(previous, true, now),
      passedOff: now,
      written: now,
      sinceWrong: Math.max(previous.sinceWrong || 0, REVIEW_CLEAR),
      lastSeen: now,
      tries: (previous.tries || 0) + 1,
      right: (previous.right || 0) + 1,
    }
    : {
      ...previous,
      ...schedule(previous, false, now),
      passedOff: 0,
      written: 0,
      sinceWrong: 0,
      lastWrong: now,
      lastSeen: now,
      tries: (previous.tries || 0) + 1,
      missedModes: { ...(previous.missedModes || {}), written: ((previous.missedModes || {}).written || 0) + 1 },
    }
  return { ...progress, mastered: { ...progress.mastered, [word]: stat } }
}

/* ---------------------------------------------------------- review camp -- */

// Whole-word recall answers needed to walk a word back out of review camp. One is not
// enough: a lucky guess on a three-option question should not clear a word the
// child could not spell yesterday.
export const REVIEW_CLEAR = 2

// Only a recall answer walks a word out of camp, so a review trail has to ask
// for recall far more often than an ordinary trail — otherwise the exit is
// gated on questions the trail hardly ever asks, and camp never drains. Half:
// enough that a word meets a recall question most trails, while the supported
// modes still carry the words the child is stuck on.
export const REVIEW_RECALL_SHARE = 0.5

export function needsReview(progress, word) {
  const stat = progress?.mastered?.[word]
  if (!stat || !stat.lastWrong) return false
  return (stat.sinceWrong || 0) < REVIEW_CLEAR
}

// Every word the player has missed and not yet walked back, neediest first:
// fewest recall answers since the miss, then the most recent mistake. Callers
// pass the pool to search — the tiers plus whatever their grown-up typed in.
export function reviewWords(progress, words) {
  return words
    .filter((entry) => needsReview(progress, entry.word))
    .sort((left, right) => {
      const a = progress.mastered[left.word]
      const b = progress.mastered[right.word]
      return (a.sinceWrong || 0) - (b.sinceWrong || 0) || (b.lastWrong || 0) - (a.lastWrong || 0)
    })
}

// What a player picks when they have no idea how to spell the word. It is
// graded as a miss so the word comes back for a second look, but it is never a
// real answer, so nothing in the UI should try to match it against an option.
export const UNKNOWN_ANSWER = '__i-dont-know__'

export function shuffle(items, random = Math.random) {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1))
    ;[result[index], result[swapIndex]] = [result[swapIndex], result[index]]
  }
  return result
}

/* ---------------------------------------------------------------- modes -- */

export const MODES = ['listen', 'missing', 'chunks', 'memory', 'type']

// A mode can only be used for a word that carries the data it needs. Curated
// tier words carry everything; a parent-entered word may carry nothing but the
// word itself, so every mode has to say what it requires.
const MODE_REQUIREMENTS = {
  listen: (word) => Array.isArray(word.distractors) && word.distractors.length >= 2,
  missing: (word) => Array.isArray(word.chunks) && word.chunks.length >= 2,
  chunks: (word) => Array.isArray(word.chunks) && word.chunks.length >= 2,
  // Memory trail shows the word and takes it away again, so it needs nothing
  // but the word — and, unlike typing, no speech either.
  memory: () => true,
  type: () => true,
}

// The pattern exercises (src/exercises.jsx). They are kept out of MODES, which
// is what the ordinary round planner may pick, so no tier, list, review or
// pass-off trail plans one. A second look can still be one: review camp hands
// buildRound curriculum entries, and `easierMode` steps a missed curriculum
// word down its own ladder (spot, gap, boxes, build), so a review-camp miss
// may come back as a pattern exercise. That is intended. Each one needs the
// hand-aligned graphemes that only curriculum words carry (`fix` included, although its component
// only reads `distractors`), so a tier word or a parent's list word supports
// exactly the modes it always did.
export const PATTERN_MODES = ['spot', 'sort', 'gap', 'boxes', 'fix', 'build']

const hasGraphemes = (word) => Array.isArray(word?.graphemes) && word.graphemes.length > 0

// Whether an entry carries a hand alignment with a usable focus: graphemes,
// and a focus index that points into them. The one check for "this word can
// show and teach its pattern", used by the modes, the tutor and the UI.
export function hasFocus(word) {
  return hasGraphemes(word) && Number.isInteger(word.focus) && word.focus >= 0 && word.focus < word.graphemes.length
}

Object.assign(MODE_REQUIREMENTS, {
  spot: hasFocus,
  // A sort item is built for the occasion: it carries its own bins and cards.
  sort: (word) => Array.isArray(word.bins) && word.bins.length >= 2 && Array.isArray(word.cards) && word.cards.length >= 2,
  gap: (word) => hasFocus(word) && Array.isArray(word.options) && word.options.length >= 2,
  boxes: (word) => hasGraphemes(word) && word.graphemes.length >= 2,
  fix: (word) => hasGraphemes(word) && Array.isArray(word.distractors) && word.distractors.length >= 1,
  build: (word) => typeof word.base === 'string' && Boolean(word.base) && typeof word.suffix === 'string' && Boolean(word.suffix),
})

// Modes that need speech: typing from the spoken word, and sorting words heard
// one at a time.
const AUDIO_MODES = ['type', 'sort']

export function supportedModes(word, { audio = true } = {}) {
  return [...MODES, ...PATTERN_MODES].filter((mode) => {
    if (AUDIO_MODES.includes(mode) && !audio) return false
    return MODE_REQUIREMENTS[mode](word)
  })
}

// Easiest to hardest across every mode, for stepping down from a pattern mode
// a word cannot do. The ordinary ladder below stays as it was.
export const PATTERN_MODE_DIFFICULTY = ['listen', 'spot', 'missing', 'gap', 'chunks', 'boxes', 'build', 'fix', 'memory', 'type']

export function resolveMode(word, wanted, { audio = true } = {}) {
  const available = supportedModes(word, { audio })
  if (available.includes(wanted)) return wanted
  if (PATTERN_MODES.includes(wanted)) {
    // Sort sits beside spot: both are recognition, neither asks for a spelling.
    const rank = PATTERN_MODE_DIFFICULTY.indexOf(wanted === 'sort' ? 'spot' : wanted)
    for (let step = wanted === 'sort' ? rank : rank - 1; step >= 0; step -= 1) {
      if (available.includes(PATTERN_MODE_DIFFICULTY[step])) return PATTERN_MODE_DIFFICULTY[step]
    }
  }
  // Step down the difficulty ladder rather than jumping to an arbitrary mode:
  // a word that cannot be typed should land on the next-hardest thing it can
  // do, not on the easiest. Below the ladder, prefer any non-typing fallback so
  // a round does not turn into all typing.
  const wantedRank = MODE_DIFFICULTY.indexOf(wanted)
  for (let step = wantedRank - 1; step >= 0; step -= 1) {
    if (available.includes(MODE_DIFFICULTY[step])) return MODE_DIFFICULTY[step]
  }
  return available.find((mode) => mode !== 'type') || available[0] || 'type'
}

// Easiest to hardest: picking from three spellings gives the most support,
// typing from nothing but the spoken word the least. Memory trail sits just
// below typing — the word was on screen a moment ago, so there is something to
// reach for.
export const MODE_DIFFICULTY = ['listen', 'missing', 'chunks', 'memory', 'type']

// The second-look ladder for a curriculum word. A missed spelling of a
// pattern word is a missed grapheme, so the second look should put the word's
// sounds back in front of the child — tiles in sound boxes, then the missing
// grapheme — rather than flash the whole word in memory trail, which shows the
// answer without teaching where it went wrong. Suffix words build from base +
// suffix in place of boxes. Modes off the ladder enter it where they sit.
const SECOND_LOOK = ['listen', 'spot', 'gap', 'boxes', 'type']
const SECOND_LOOK_ENTRY = { sort: 1, missing: 2, chunks: 3, build: 3, fix: 4, memory: 4 }

function patternEasierMode(word, mode, available) {
  const ladder = MODE_REQUIREMENTS.build(word) ? SECOND_LOOK.map((entry) => (entry === 'boxes' ? 'build' : entry)) : SECOND_LOOK
  const current = ladder.includes(mode) ? ladder.indexOf(mode) : SECOND_LOOK_ENTRY[mode] ?? -1
  for (let step = current - 1; step >= 0; step -= 1) {
    if (available.includes(ladder[step])) return ladder[step]
  }
  return null
}

export function easierMode(word, mode, { audio = true } = {}) {
  const available = supportedModes(word, { audio })
  if (hasGraphemes(word)) {
    const easier = patternEasierMode(word, mode, available)
    if (easier) return easier
  }
  const current = MODE_DIFFICULTY.indexOf(mode)
  for (let step = current - 1; step >= 0; step -= 1) {
    if (available.includes(MODE_DIFFICULTY[step])) return MODE_DIFFICULTY[step]
  }
  return available.find((entry) => entry !== mode) || mode
}

// A missed word comes back before the trail ends, one step easier than the
// mode it was missed in — seeing it again is the point, not scoring it again.
//
// The introductions do not come back with it: the word has been met now, and
// the pattern's discover card belongs to the first question of the trail.
export function makeRetry(item, { audio = true } = {}) {
  const { meet: _meet, intro: _intro, ...rest } = item
  return { ...rest, mode: easierMode(item, item.mode, { audio }), retry: true }
}

// The two modes that ask a player to produce the whole word from nothing on
// screen. Checkpoints alternate between them so a trail asks for recall twice
// in two different ways rather than twice the same way.
export const RECALL_MODES = ['type', 'memory']

// Recall checkpoints land at roughly evenly spaced positions, ending on the
// last question. At length 8 the anchors are indices 3 and 7; each one except
// the last may drift a slot either way so two trails do not feel identical,
// and the two recall modes are dealt in a random order rather than always
// typing first.
export function planModes(length, random = Math.random, { recallShare = RECALL_SHARE } = {}) {
  if (length <= 0) return []
  const checkpoints = Math.min(length, Math.max(1, Math.round(length * recallShare)))
  const recall = shuffle(RECALL_MODES, random)
  const checkpointAt = new Map()
  for (let slot = 1; slot <= checkpoints; slot += 1) {
    const anchor = Math.round((slot * length) / checkpoints) - 1
    const drift = slot === checkpoints ? 0 : Math.floor(random() * 3) - 1
    let index = Math.min(length - 1, Math.max(0, anchor + drift))
    while (checkpointAt.has(index) && index < length - 1) index += 1
    checkpointAt.set(index, recall[(slot - 1) % recall.length])
  }
  const cycle = shuffle(['listen', 'missing', 'chunks'], random)
  const plan = []
  let cursor = 0
  for (let index = 0; index < length; index += 1) {
    if (checkpointAt.has(index)) {
      plan.push(checkpointAt.get(index))
      continue
    }
    plan.push(cycle[cursor % cycle.length])
    cursor += 1
  }
  return plan
}

// Ordering for a tier trail. Up to half the trail is revision: words the
// player has met but not passed off, longest-unseen first, so a word does not
// vanish into a pool of sixty-four for a month. The rest is new ground. Words
// already passed off are only drawn when nothing else is left.
function orderByNeed(shuffled, wanted, progress) {
  const revision = shuffled
    .filter((entry) => !['new', 'passed'].includes(masteryOf(progress, entry.word)))
    .sort((left, right) => (progress.mastered[left.word]?.lastSeen || 0) - (progress.mastered[right.word]?.lastSeen || 0))
  const fresh = shuffled.filter((entry) => masteryOf(progress, entry.word) === 'new')
  const passed = shuffled.filter((entry) => masteryOf(progress, entry.word) === 'passed')
  const revisionShare = Math.ceil(wanted / 2)
  return [...revision.slice(0, revisionShare), ...fresh, ...revision.slice(revisionShare), ...passed]
}

// Word selection, round length, and mode assignment are independent inputs so
// a round can be built from a tier, a review queue, a daily seed, or a custom
// word pack without changing anything below this line.
//
// `progress` lets the round respect each word's ceiling (see `modeCeiling`)
// and hand the recall checkpoints to words that are ready for them. Without
// it every word is treated as fully known, which is what the tests want.
// `passOff` builds the pass-off trail: every word, typed from sound alone.
export function buildRound({
  words, length, random = Math.random, audio = true, recallShare = RECALL_SHARE, progress = null, passOff = false, priority = false,
}) {
  if (passOff) {
    return shuffle(words, random).map((entry) => ({ ...entry, mode: resolveMode(entry, 'type', { audio }), passOff: true }))
  }
  const shuffled = shuffle(words, random)
  const wanted = length == null ? shuffled.length : Math.min(length, shuffled.length)
  // Take the front of a list that arrives already ordered by need, otherwise
  // sample with a bias towards words the player has not passed off yet.
  const pool = priority ? words : (progress ? orderByNeed(shuffled, wanted, progress) : shuffled)
  const picked = pool.slice(0, Math.max(0, wanted))
  const plan = planModes(picked.length, random, { recallShare })
  if (!progress) return picked.map((entry, index) => ({ ...entry, mode: resolveMode(entry, plan[index], { audio }) }))

  // Give recall slots to the words that can take them: a checkpoint asked of a
  // word the child met thirty seconds ago would be capped down to a supporting
  // question anyway, so swap in a word that is ready to be typed.
  const ready = picked.filter((entry) => capMode('type', modeCeiling(progress, entry.word)) === 'type')
  const rest = picked.filter((entry) => !ready.includes(entry))
  const arranged = new Array(picked.length)
  plan.forEach((mode, index) => {
    if (RECALL_MODES.includes(mode) && ready.length) arranged[index] = ready.shift()
  })
  const leftovers = shuffle([...ready, ...rest], random)
  for (let index = 0; index < arranged.length; index += 1) {
    if (!arranged[index]) arranged[index] = leftovers.shift()
  }
  return arranged.map((entry, index) => ({
    ...entry,
    mode: resolveMode(entry, capMode(plan[index], modeCeiling(progress, entry.word)), { audio }),
    // A word the player has never met is introduced before it is asked.
    meet: masteryOf(progress, entry.word) === 'new',
  }))
}

/* --------------------------------------------------------------- blanks -- */

const VOWELS = ['a', 'e', 'i', 'o', 'u']

// Fallback only. Curated words carry an authored `blank`, because generated
// decoys are non-words a player can eliminate without knowing the spelling.
export function generateDecoys(target) {
  if (target.length === 1) {
    return VOWELS.filter((vowel) => vowel !== target)
  }
  const pool = []
  // Swapping a vowel keeps the chunk pronounceable, so the player has to know
  // the spelling rather than spot the one option that looks like English.
  for (let index = 0; index < target.length; index += 1) {
    if (!VOWELS.includes(target[index])) continue
    for (const vowel of VOWELS) {
      if (vowel !== target[index]) pool.push(target.slice(0, index) + vowel + target.slice(index + 1))
    }
  }
  const last = target[target.length - 1]
  if (!VOWELS.includes(last)) pool.push(target + last)
  pool.push(target.slice(0, -1))
  // Only reached for chunks with no vowel to swap, e.g. 'thm'.
  pool.push(target[0] + target)
  pool.push(target.split('').reverse().join(''))
  return [...new Set(pool)].filter((option) => option && option !== target)
}

export function blankFor(word, random = Math.random) {
  const chunks = word.chunks || []
  const authored = word.blank
  const at = Math.min(authored ? authored.at : Math.max(0, chunks.length - 2), Math.max(0, chunks.length - 1))
  const target = chunks[at]
  const source = authored?.options?.length ? authored.options : generateDecoys(target)
  // Trim decoys *before* adding the target so shuffling can never drop it.
  const decoys = [...new Set(source)].filter((option) => option !== target).slice(0, 2)
  return { at, target, options: shuffle([target, ...decoys], random) }
}

export function blankSentence(sentence, word) {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return sentence.replace(new RegExp(escaped, 'i'), '_____')
}

/* ------------------------------------------------------------- progress -- */

// `practice` marks a second look at a word already missed this trail. It still
// updates that word's record, but it does not touch the streak or the accuracy
// counters — those describe first attempts, and a retry should never feel like
// a way to inflate them or a way to lose a streak twice for one mistake.
//
// `unknown` marks an "I don't know" — a fair thing to ask for, but not an
// attempt, so it earns nothing. Otherwise tapping it eight times would be the
// quickest trail in the app.
//
// `passOff` marks an answer inside a pass-off trail: a correct one stamps the
// word as passed off. Any first-attempt miss, in any mode, clears that stamp.
export function awardAnswer(progress, word, isCorrect, {
  mode = null, now = Date.now(), practice = false, unknown = false, passOff = false,
} = {}) {
  const streak = practice ? progress.streak : (isCorrect ? progress.streak + 1 : 0)
  const xpEarned = practice
    ? (isCorrect ? PRACTICE_XP : 0)
    : (isCorrect ? CORRECT_XP + Math.min(streak, STREAK_BONUS_CAP) : (unknown ? 0 : PARTICIPATION_XP))
  const firefliesEarned = practice
    ? (isCorrect ? 1 : 0)
    : (isCorrect ? (streak >= STREAK_FIREFLY_BONUS_AT ? 2 : 1) : 0)

  const previous = progress.mastered[word]
  const missedModes = { ...(previous?.missedModes || {}) }
  if (!isCorrect && mode) missedModes[mode] = (missedModes[mode] || 0) + 1

  const typedDays = [...(previous?.typedDays || [])]
  if (isCorrect && !practice && mode === 'type' && !typedDays.includes(dayOf(now))) typedDays.push(dayOf(now))

  const stat = {
    right: (previous?.right || 0) + (isCorrect ? 1 : 0),
    tries: (previous?.tries || 0) + 1,
    // Review Camp promises spelling, not lucky multiple-choice picks. Only the
    // two whole-word recall modes move a missed word toward leaving camp.
    sinceWrong: isCorrect
      ? (previous?.sinceWrong || 0) + (RECALL_MODES.includes(mode) ? 1 : 0)
      : 0,
    lastSeen: now,
    lastWrong: isCorrect ? previous?.lastWrong || 0 : now,
    missedModes,
    typedDays: typedDays.slice(-10),
    passedOff: isCorrect ? (passOff && mode === 'type' ? now : previous?.passedOff || 0) : (practice ? previous?.passedOff || 0 : 0),
    written: isCorrect || practice ? previous?.written || 0 : 0,
    // The stat is rebuilt from scratch above, so anything it does not own has
    // to be carried across or it would be wiped by every answer.
    ...scheduleOf(previous),
  }

  return {
    xpEarned,
    firefliesEarned,
    progress: {
      ...progress,
      xp: progress.xp + xpEarned,
      fireflies: progress.fireflies + firefliesEarned,
      streak,
      bestStreak: Math.max(progress.bestStreak, streak),
      wordsPracticed: progress.wordsPracticed + (practice ? 0 : 1),
      correctAnswers: progress.correctAnswers + (!practice && isCorrect ? 1 : 0),
      mastered: { ...progress.mastered, [word]: stat },
    },
  }
}

export function finishSession(progress) {
  const next = {
    ...progress,
    sessionsCompleted: progress.sessionsCompleted + 1,
    xp: progress.xp + SESSION_BONUS,
  }
  const earned = BADGES.filter((badge) => badge.test(next)).map((badge) => badge.id)
  // Union, never a replacement: a badge already discovered is never taken back.
  return { ...next, badges: [...new Set([...progress.badges, ...earned])] }
}

function normalizeMastered(raw) {
  const out = {}
  if (!raw || typeof raw !== 'object') return out
  for (const [word, stat] of Object.entries(raw)) {
    if (!stat || typeof stat !== 'object') continue
    out[word] = {
      ...DEFAULT_WORD_STAT,
      ...stat,
      missedModes: { ...(stat.missedModes || {}) },
      typedDays: Array.isArray(stat.typedDays) ? stat.typedDays.filter(Number.isFinite) : [],
    }
  }
  return out
}

export function normalizeProgress(saved) {
  if (!saved || typeof saved !== 'object') return newProgress()
  const curve = Number(saved.xpCurve) || 1
  const rawXp = Math.max(0, Number(saved.xp) || 0)
  return {
    ...DEFAULT_PROGRESS,
    ...saved,
    // One-time conversion off the old flat 120-per-level curve.
    xp: curve < XP_CURVE_VERSION ? migrateXp(rawXp) : rawXp,
    xpCurve: XP_CURVE_VERSION,
    badges: Array.isArray(saved.badges) ? [...new Set(saved.badges)] : [],
    mastered: normalizeMastered(saved.mastered),
  }
}

export function loadProgress(storage = localStorage) {
  try {
    return normalizeProgress(JSON.parse(storage.getItem(STORAGE_KEY)))
  } catch {
    return newProgress()
  }
}

export function saveProgress(progress, storage = localStorage) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(progress))
    return true
  } catch {
    // Private-mode or quota failures must not take the game down.
    return false
  }
}

export function newProgress() {
  return { ...DEFAULT_PROGRESS, badges: [], mastered: {} }
}
