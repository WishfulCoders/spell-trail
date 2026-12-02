// The tutor: evidence per spelling pattern, a spaced-review schedule per word,
// an attempt log for the grown-up report, and the daily mission that ties them
// together. It sits on top of game.js — `recordAnswer` wraps `awardAnswer`, so
// XP, fireflies, streaks, the mastery ladder and review camp behave exactly as
// they do in an ordinary trail — and it is pure: every function takes the
// progress it reads and returns a new one, with `now` and `random` injectable.
//
// Anything that reads the curriculum takes `families` (default: the real one)
// so it can be tested against small fixtures while the content is written.

import {
  REVIEW_INTERVALS, UNKNOWN_ANSWER, awardAnswer, dayOf, hasFocus, markWritten, masteryOf, needsReview, resolveMode,
  scheduleReturn, scheduleReview, shuffle, supportedModes,
} from './game.js'
import { chunksFor, joinGraphemes, swapGrapheme } from './graphemes.js'
import { FAMILIES, PATTERN_WORDS, focusOptions, patternById, patternWord } from './curriculum/index.js'

export { REVIEW_INTERVALS }

const DAY_MS = 86_400_000

/* ------------------------------------------------------------ constants -- */

// What a correct answer in each mode proves. Recognition: the right spelling
// was there to be picked. Cued: something on screen carried part of the
// answer. Independent: the word was heard and typed with nothing to lean on.
export const MODE_EVIDENCE = {
  listen: 'recognition',
  spot: 'recognition',
  sort: 'recognition',
  missing: 'cued',
  chunks: 'cued',
  gap: 'cued',
  boxes: 'cued',
  fix: 'cued',
  build: 'cued',
  // The word was on screen a moment ago, so this is holding, not spelling.
  memory: 'cued',
  type: 'independent',
}

// Modes whose answer is a whole spelling, and how the child arrived at it:
// typed, built from pieces, or picked (the gap exercise previews each choice
// as the whole word). These keep the raw answer in the attempt log and get
// error analysis; the UI labels the answer from the same map. A pick of a
// whole word (listen, spot) is one of our own options and says nothing the
// mode and the result do not already say.
export const SPELLING_MODES = Object.freeze({
  type: 'typed', memory: 'typed', fix: 'typed', build: 'typed', chunks: 'built', boxes: 'built', gap: 'picked',
})
const PRODUCED_MODES = Object.keys(SPELLING_MODES)

export const SKILL_STATES = ['new', 'learning', 'practicing', 'retained', 'transfer']

// Retained: the pattern has been spelled from sound alone often enough, in
// enough different words, on enough different days, and at least once after a
// gap of a day or more — so it is not one word memorised this afternoon.
export const RETAINED_INDEPENDENT = 5
export const RETAINED_WORDS = 3
export const RETAINED_DAYS = 2
export const RETAINED_DELAYED = 1
// Transfer: retained, and spelled right in words the child was never taught.
export const TRANSFER_WORDS = 2
// Independent successes on a pattern before a mission tries it on an unseen word.
export const TRANSFER_READY_AT = 3

export const MAX_ATTEMPTS = 400

// The daily mission: about eleven scored items, roughly five minutes.
export const MISSION_SIZE = 11
export const MISSION_REVIEW = 3
// The most review a mission gives way to when words pile up, leaving about
// five items for the focus pattern so a session still teaches something.
export const MISSION_REVIEW_MAX = 6
export const TEACH_WORDS = 3
const PRACTICE_WORDS_MAX = 5
// While more words than this are due, no new pattern is introduced and the
// review block grows: three reviews a session cannot keep up with a pattern
// a day, and every new pattern adds more.
export const DUE_BACKLOG = MISSION_REVIEW * 2

// How many of the mission's slots go to review. Three while the backlog is
// small; past DUE_BACKLOG, one more for every two words over, up to
// MISSION_REVIEW_MAX. The focus block shrinks by as much, so a session stays
// about the same length however much is due.
export function reviewSlots(dueCount) {
  if (!(dueCount > DUE_BACKLOG)) return MISSION_REVIEW
  return Math.min(MISSION_REVIEW_MAX, MISSION_REVIEW + Math.ceil((dueCount - DUE_BACKLOG) / 2))
}
// A word's typing item sits at least this many places after the last item that
// put its spelling on screen. Typing a word straight after seeing it is copying.
export const MIN_TYPE_GAP = 2

// How often a retained pattern is spot-checked, in days. Once a pattern is
// retained its words leave the review schedule (see recordAnswer), and one
// taught word, typed cold about this often, stands in for all of them. The
// first check comes sooner: a pattern can be retained after a single
// overnight gap, so a week later is the first real test of whether it stuck.
export const FIRST_SPOT_CHECK_DAYS = 7
export const SPOT_CHECK_DAYS = 30

export const DIAGNOSTIC_SIZE = 12

// Caps on the per-pattern lists so a long-lived save stays small.
const SKILL_WORDS_CAP = 40
const SKILL_DAYS_CAP = 60
const TRANSFER_WORDS_CAP = 20
const TAGS_CAP = 6
// How far back the focus picker looks when asking "is this pattern going badly".
const RECENT_WINDOW = 5

/* ---------------------------------------------------------------- skills -- */

export const DEFAULT_SKILL = Object.freeze({
  recognition: 0,
  cued: 0,
  independent: 0,
  delayed: 0,
  transfer: 0,
  // Distinct words spelled independently, distinct days with an independent
  // success, and distinct never-taught words spelled right.
  words: [],
  days: [],
  transferWords: [],
  // { grapheme: count } — what was written where this pattern's spelling was wanted.
  confusions: {},
  misses: 0,
  // First taught (not merely diagnosed or probed), and last touched.
  introduced: 0,
  lastSeen: 0,
  // Result of the starting-point check, if this pattern was in it: 'passed' | 'missed'.
  diagnostic: null,
  // When the pattern first reached retained, and when it was last spot-checked.
  // Together they say when the next spot check is due.
  retainedAt: 0,
  checkedAt: 0,
})

function skillOf(progress, patternId) {
  return progress?.skills?.[patternId] || DEFAULT_SKILL
}

function hasEvidence(skill) {
  return skill.recognition + skill.cued + skill.independent + skill.misses > 0
    || Object.keys(skill.confusions || {}).length > 0
}

const isDone = (state) => state === 'retained' || state === 'transfer'

function isRetained(skill) {
  return skill.independent >= RETAINED_INDEPENDENT
    && (skill.words || []).length >= RETAINED_WORDS
    && (skill.days || []).length >= RETAINED_DAYS
    && skill.delayed >= RETAINED_DELAYED
}

export function skillState(progress, patternId) {
  const skill = skillOf(progress, patternId)
  if (!hasEvidence(skill)) return 'new'
  if (!(skill.independent > 0)) return 'learning'
  if (!isRetained(skill)) return 'practicing'
  return (skill.transferWords || []).length >= TRANSFER_WORDS ? 'transfer' : 'retained'
}

function topConfusions(skill, limit = 3) {
  return Object.entries(skill.confusions || {})
    .map(([grapheme, count]) => ({ grapheme, count }))
    .sort((left, right) => right.count - left.count || left.grapheme.localeCompare(right.grapheme))
    .slice(0, limit)
}

const toward = (have, need) => ({ have, need, met: have >= need })

// For the UI. Retention and transfer are reported separately on purpose: a
// pattern can be firmly retained in the taught words and still not carry over
// to new ones, and the grown-up should be able to see which.
export function skillEvidence(progress, patternId) {
  const skill = skillOf(progress, patternId)
  return {
    patternId,
    state: skillState(progress, patternId),
    recognition: skill.recognition,
    cued: skill.cued,
    independent: skill.independent,
    delayed: skill.delayed,
    misses: skill.misses,
    words: (skill.words || []).length,
    days: (skill.days || []).length,
    confusions: topConfusions(skill),
    introduced: skill.introduced,
    lastSeen: skill.lastSeen,
    diagnostic: skill.diagnostic,
    retention: {
      independent: toward(skill.independent, RETAINED_INDEPENDENT),
      words: toward((skill.words || []).length, RETAINED_WORDS),
      days: toward((skill.days || []).length, RETAINED_DAYS),
      delayed: toward(skill.delayed, RETAINED_DELAYED),
      met: isRetained(skill),
    },
    transfer: {
      ...toward((skill.transferWords || []).length, TRANSFER_WORDS),
      words: [...(skill.transferWords || [])],
    },
  }
}

const addDistinct = (list, value, cap) => (list.includes(value) ? list : [...list, value].slice(-cap))

/* -------------------------------------------------------------- schedule -- */

// The schedule alone decides what is due. Review camp is its own track on the
// trail map and does not feed the quest: a miss already puts the word back at
// the start of the schedule, due tomorrow, and counting camp as well made one
// miss cost several days of review slots (camp needs two clean recall answers,
// and a quest asks a review word once). A retired word has no due time.
function isDueStat(stat, now) {
  return Boolean(stat) && (stat.reviewDue || 0) > 0 && stat.reviewDue <= now
}

// The same word can sit in a tier and a parent's list. Keep one entry, and
// prefer the curriculum one, which carries the pattern.
function dedupe(pool) {
  const byWord = new Map()
  for (const entry of pool || []) {
    if (!entry || typeof entry.word !== 'string') continue
    const existing = byWord.get(entry.word)
    if (!existing || (!existing.patternId && entry.patternId)) byWord.set(entry.word, entry)
  }
  return [...byWord.values()]
}

// Entries of `pool` that are due for review, most overdue first; among words
// due at the same moment, the most recent mistake first.
export function dueWords(progress, pool, { now = Date.now() } = {}) {
  const mastered = progress?.mastered || {}
  return dedupe(pool)
    .filter((entry) => isDueStat(mastered[entry.word], now))
    .map((entry, order) => ({ entry, order, stat: mastered[entry.word] }))
    .sort((left, right) => left.stat.reviewDue - right.stat.reviewDue
      || (right.stat.lastWrong || 0) - (left.stat.lastWrong || 0)
      || left.order - right.order)
    .map(({ entry }) => entry)
}

export function nextReview(progress, word) {
  return Number(progress?.mastered?.[word]?.reviewDue) || 0
}

/* ---------------------------------------------------------- the answers -- */

export function evidenceLevel(mode, { retry = false } = {}) {
  const level = MODE_EVIDENCE[mode] || 'recognition'
  // A second look is practice: the word was just shown in the feedback.
  return retry && level === 'independent' ? 'cued' : level
}

// Which pattern an answer is evidence for. A curriculum word counts toward its
// pattern whichever trail it arrives through — typed in a tier trail or from a
// parent's list, it was still spelled — so a word that does not say is looked
// up. An item that does say (a quest item, or a list word tagged with the
// pattern found in it) is taken at its word.
function patternFor(item) {
  if (typeof item.patternId === 'string' && item.patternId) return item.patternId
  return patternWord(item.word)?.patternId || null
}

// Where the pattern sits in the word: the item's own alignment, else the
// curriculum's for the same word and pattern. A tier or list entry for a
// curriculum word carries no graphemes of its own.
function alignmentFor(item, patternId) {
  if (hasFocus(item)) return item
  const authored = patternWord(item.word)
  return authored && authored.patternId === patternId && hasFocus(authored) ? authored : null
}

// Which grapheme the child put where the pattern's spelling belonged. The
// analyzer's verdict wins; a wrong pick in the gap exercise is read straight
// off the spelling it previewed.
function confusionFor(item, choice, analysis, patternId) {
  const aligned = alignmentFor(item, patternId)
  const target = aligned ? aligned.graphemes[aligned.focus] : null
  // A word with no alignment at all (a list word tagged with a pattern the
  // analyser found in it) can still be checked against the pattern's own
  // spelling, so a slip elsewhere in the word is not pinned on the pattern.
  const wanted = target || (patternId ? patternById(patternId)?.grapheme : null) || null
  const found = analysis?.confusion
  if (found && typeof found.wrote === 'string' && found.wrote) {
    // A slip somewhere else in the word is not a confusion about this pattern.
    if (wanted && found.expected && found.expected !== wanted) return null
    return found.wrote === wanted ? null : found.wrote
  }
  if (item.mode === 'gap' && target && typeof choice === 'string' && Array.isArray(item.options)) {
    const picked = item.options.find((option) => {
      if (option === target) return false
      const swapped = swapGrapheme(item.graphemes, item.focus, option)
      return swapped && joinGraphemes(swapped) === choice
    })
    return picked || null
  }
  return null
}

function updateSkill(skill, change) {
  const next = {
    ...DEFAULT_SKILL,
    ...skill,
    words: [...(skill.words || [])],
    days: [...(skill.days || [])],
    transferWords: [...(skill.transferWords || [])],
    confusions: { ...(skill.confusions || {}) },
  }
  const { now } = change
  if (change.success) next[change.success] += 1
  if (change.independent) {
    next.words = addDistinct(next.words, change.word, SKILL_WORDS_CAP)
    next.days = addDistinct(next.days, dayOf(now), SKILL_DAYS_CAP)
    if (change.delayed) next.delayed += 1
    if (change.transfer) {
      next.transfer += 1
      next.transferWords = addDistinct(next.transferWords, change.word, TRANSFER_WORDS_CAP)
    }
  }
  if (change.miss) next.misses += 1
  if (change.confusion) next.confusions[change.confusion] = (next.confusions[change.confusion] || 0) + 1
  if (change.teach && !next.introduced) next.introduced = now
  if (change.diagnostic) next.diagnostic = change.diagnostic
  if (change.check) next.checkedAt = now
  next.lastSeen = now
  return next
}

function appendAttempt(attempts, record) {
  return [...(attempts || []), record].slice(-MAX_ATTEMPTS)
}

// The single entry point for every answer in every kind of trail.
//
// `item` is a round entry: a word plus `mode` and the flags `retry`, `passOff`,
// `review`, `transfer`, `diagnostic`, `meet`, `taught`, `spotCheck`,
// `noSpeech`. It may come from any trail: a curriculum word is credited to its
// pattern even from a tier or a list (see `patternFor`), but only the quest's
// own focus work (flagged `taught` by buildMission) introduces a pattern, and
// only a `transfer` word never asked before can ever be transfer evidence (the
// quest also flags its probe `probe`, which is what the screens read). `choice` is the raw answer
// (UNKNOWN_ANSWER for "I don't know"); `analysis` is the error analyzer's
// verdict on a wrong produced answer, computed by the caller.
//
// Pure: the same inputs always give the same result, so the caller must apply
// it once per answer (the UI guards against a double submit).
export function recordAnswer(progress, item, isCorrect, { choice = null, now = Date.now(), analysis = null } = {}) {
  const base = { ...progress, skills: progress.skills || {}, attempts: progress.attempts || [] }
  const unknown = choice === UNKNOWN_ANSWER
  const correct = Boolean(isCorrect) && !unknown
  const retry = Boolean(item.retry)
  const mode = item.mode
  const level = evidenceLevel(mode, { retry })
  const patternId = patternFor(item)
  // Taught, as opposed to merely met: only the quest's focus block teaches a
  // pattern, and it says so with a flag. A review, a spot check, or a tier or
  // list trail that happens to ask a curriculum word is evidence for the
  // pattern, but it did not introduce it, and the pattern still deserves its
  // discover card when the quest gets there. The flag, not the shape of the
  // word: every quest item is a full curriculum entry.
  const taught = Boolean(item.taught)

  if (mode === 'sort') return recordSort(base, item, correct, { now, unknown, retry, level })

  const previous = base.mastered?.[item.word]
  const met = (previous?.tries || 0) > 0
  // A transfer word that has never been shown or asked. Once asked, it is an
  // ordinary exposed word and nothing about it is transfer evidence again.
  const cold = Boolean(item.transfer) && !met && !retry
  const diagnostic = Boolean(item.diagnostic)
  const independent = correct && level === 'independent'
  // At least a calendar day since the word was last on screen — asked, or
  // shown in a sort or on a discover card (see markShown).
  const afterGap = !retry && met && (previous.lastSeen || 0) > 0 && dayOf(previous.lastSeen) < dayOf(now)
  // Spelled after that gap: retention, not the echo of a few questions ago.
  const spaced = level === 'independent' && afterGap
  // Without speech nothing can be typed from sound, so buildMission asks a
  // review word in memory trail and flags it `noSpeech`. A correct answer
  // stays cued evidence — the word was on screen a moment before — but it is
  // the best recall the device allows, so it moves the word's schedule as a
  // typed answer would. Otherwise a word missed on a quiet device could never
  // leave the due list.
  const recalled = independent || (correct && Boolean(item.noSpeech) && mode === 'memory' && !retry)
  const delayed = independent && spaced
  const transferWin = independent && cold
  // Misses that cost nothing: a word never taught (the starting-point check)
  // or never shown (a transfer probe) spelled another plausible way proves
  // nothing, so no streak reset, no knock-off, no review camp, no schedule.
  const free = !correct && (diagnostic || cold)

  const awarded = awardAnswer(base, item.word, correct, {
    mode, now, practice: retry, unknown, passOff: Boolean(item.passOff),
  })
  let next = awarded.progress
  let stat = next.mastered[item.word]
  if (free) {
    stat = {
      ...stat,
      lastWrong: previous?.lastWrong || 0,
      sinceWrong: previous?.sinceWrong || 0,
      passedOff: previous?.passedOff || 0,
      written: previous?.written || 0,
    }
    next = { ...next, streak: base.streak }
  }
  let skill = null
  const confusion = !correct && !retry ? confusionFor(item, choice, analysis, patternId) : null
  if (patternId) {
    const before = skillState(base, patternId)
    let updated = updateSkill(skillOf(base, patternId), {
      now,
      word: item.word,
      success: correct ? level : null,
      independent,
      delayed,
      transfer: transferWin,
      // A transfer miss is not a failure of the pattern; a diagnostic miss is
      // exactly what the check is looking for.
      miss: !correct && !retry && !cold,
      confusion,
      teach: taught && !diagnostic && !cold,
      diagnostic: diagnostic && !retry ? (correct ? 'passed' : 'missed') : null,
      check: Boolean(item.spotCheck) && !retry,
    })
    next = { ...next, skills: { ...next.skills, [patternId]: updated } }
    const after = skillState(next, patternId)
    if (!isDone(before) && isDone(after)) {
      updated = { ...updated, retainedAt: now }
      next = { ...next, skills: { ...next.skills, [patternId]: updated } }
    }
    skill = { patternId, before, after }
  }

  // Only first attempts move the schedule: an independent success steps it
  // on, any real miss sends it back to the start. Recognition and cued
  // answers leave it where it is.
  // A word already on the schedule only steps on when it was retrieved after
  // a gap: typed after being scaffolded on screen earlier today, it was
  // spelled, but the spacing was not tested.
  //
  // A curriculum word whose pattern is retained is not scheduled at all: the
  // pattern's spot check stands in for its words (see buildMission). Its
  // successes retire it instead, unless it is on the schedule because it was
  // missed after the pattern was retained, in which case it takes the short
  // way back (RETURN_INTERVALS in game.js) to retirement. Parent-typed and
  // tier words outside the curriculum keep their own full schedule whatever
  // pattern they are tagged with.
  //
  // The starting-point check gives pattern evidence but never schedules: it
  // was finding out, and a word it found the child can spell does not need
  // to come back tomorrow (its misses are free, above).
  const ownPattern = patternWord(item.word)?.patternId || null
  const steps = recalled && (!(previous?.reviewStep > 0) || afterGap)
  if (!retry && !free && !diagnostic && (steps || !correct)) {
    stat = { ...stat, ...scheduleFor(next, item.word, previous, correct, now) }
  }
  next = { ...next, mastered: { ...next.mastered, [item.word]: stat } }
  // The answer that makes a pattern retained takes all of its words off the
  // schedule at once, misses before that point included. Retiring them, rather
  // than hiding them from the due list, keeps every stored due time honest:
  // the report's due count and "comes back in…" both read the stat as it is.
  if (skill && !isDone(skill.before) && isDone(skill.after) && ownPattern === patternId) {
    next = { ...next, mastered: retirePattern(next.mastered, patternId, now) }
    stat = next.mastered[item.word]
  }

  const record = {
    word: item.word,
    mode,
    correct,
    at: now,
    level,
    ...(PRODUCED_MODES.includes(mode) && typeof choice === 'string' && !unknown ? { answer: choice } : {}),
    ...(unknown ? { unknown: true } : {}),
    ...(patternId ? { patternId } : {}),
    ...(retry ? { retry: true } : {}),
    ...(attemptKind(item, cold) ? { kind: attemptKind(item, cold) } : {}),
    // An independent first attempt on a word last seen on an earlier day,
    // right or wrong: the denominator of the delayed-review success rate.
    ...(spaced ? { delayed: true } : {}),
    ...(!correct && Array.isArray(analysis?.tags) && analysis.tags.length
      ? { tags: analysis.tags.filter((tag) => typeof tag === 'string').slice(0, TAGS_CAP) } : {}),
    ...(confusion ? { wrote: confusion } : {}),
  }
  next = { ...next, attempts: appendAttempt(base.attempts, record) }

  return {
    progress: next,
    xpEarned: awarded.xpEarned,
    firefliesEarned: awarded.firefliesEarned,
    evidence: { level, correct, independent, delayed, transfer: transferWin },
    skill,
    nextDue: stat.reviewDue || 0,
  }
}

function attemptKind(item, cold) {
  if (item.diagnostic) return 'diagnostic'
  if (cold) return 'transfer'
  if (item.passOff) return 'passOff'
  if (item.spotCheck) return 'check'
  if (item.review) return 'review'
  return null
}

// The review fields an answer (or a written-test mark) gives a word. A
// curriculum word whose pattern is retained is off the schedule: a success
// retires it, unless it is on the short way back after a miss.
function scheduleFor(progress, word, previous, correct, now) {
  const own = patternWord(word)?.patternId || null
  if (!own || !isDone(skillState(progress, own))) return scheduleReview(previous, correct, now)
  if (correct && !(previous?.reviewDue > 0)) {
    return { reviewStep: previous?.reviewStep || 0, reviewDue: 0, reviewRetired: previous?.reviewRetired || now }
  }
  return scheduleReturn(previous, correct, now)
}

// A grown-up ticking (or not) a word on a written test: game.js's markWritten,
// with the tutor's schedule, so a word whose pattern is retained stays off it.
// Use this rather than markWritten wherever a profile has tutor progress.
export function recordWritten(progress, word, passed, { now = Date.now() } = {}) {
  return markWritten(progress, word, passed, { now, schedule: (stat, success, at) => scheduleFor(progress, word, stat, success, at) })
}

// Words whose spelling was put on screen without being asked: a sort's cards,
// a discover card's examples. Seeing a word is not meeting it — nothing about
// its mastery, its schedule or its tries changes — but it does count as
// having seen it today, so typing it a few minutes later cannot earn
// "delayed" credit. Only words already met carry a record to stamp; a word
// never met cannot earn delayed credit anyway.
export function markShown(progress, words, now = Date.now()) {
  const mastered = progress?.mastered || {}
  let changed = null
  for (const word of words || []) {
    const stat = mastered[word]
    if (!stat || !(stat.tries > 0) || (stat.lastSeen || 0) >= now) continue
    changed ||= { ...mastered }
    changed[word] = { ...stat, lastSeen: now }
  }
  return changed ? { ...progress, mastered: changed } : progress
}

function retirePattern(mastered, patternId, now) {
  const out = { ...mastered }
  for (const [word, stat] of Object.entries(mastered)) {
    if (!(stat?.reviewDue > 0) || patternWord(word)?.patternId !== patternId) continue
    out[word] = { ...stat, reviewDue: 0, reviewRetired: now }
  }
  return out
}

// A sort is scored once, as recognition for every pattern on the table. It is
// about the patterns, not the anchor word, so it touches no word's record.
function recordSort(base, item, correct, { now, unknown, retry, level }) {
  const awarded = awardAnswer(base, item.word, correct, { mode: 'sort', now, practice: retry, unknown })
  // No word is asked, but every card's spelling was on screen.
  const shown = [item.word, ...(item.cards || []).map((card) => card.word)]
  let next = { ...awarded.progress, mastered: markShown(base, shown, now).mastered }
  const patternIds = [...new Set([item.patternId, ...(item.bins || []).map((bin) => bin.patternId)].filter(Boolean))]
  const focusBefore = item.patternId ? skillState(base, item.patternId) : null
  const skills = { ...next.skills }
  if (correct) {
    for (const patternId of patternIds) {
      skills[patternId] = updateSkill(skillOf(base, patternId), {
        now, word: item.word, success: level, teach: Boolean(item.taught) && patternId === item.patternId,
      })
    }
  } else if (item.patternId) {
    skills[item.patternId] = updateSkill(skillOf(base, item.patternId), {
      now, word: item.word, miss: !retry, teach: Boolean(item.taught),
    })
  }
  next = { ...next, skills }
  const record = {
    word: item.word,
    mode: 'sort',
    correct,
    at: now,
    level,
    ...(item.patternId ? { patternId: item.patternId } : {}),
    ...(retry ? { retry: true } : {}),
  }
  next = { ...next, attempts: appendAttempt(base.attempts, record) }
  return {
    progress: next,
    xpEarned: awarded.xpEarned,
    firefliesEarned: awarded.firefliesEarned,
    evidence: { level, correct, independent: false, delayed: false, transfer: false },
    skill: item.patternId ? { patternId: item.patternId, before: focusBefore, after: skillState(next, item.patternId) } : null,
    nextDue: 0,
  }
}

/* ------------------------------------------------------------ curriculum -- */

const FLATTENED = new WeakMap()

// The curriculum's own words when reading the real curriculum (they carry the
// authored legacy blank); otherwise the same flattening, done here, so test
// fixtures and content in progress behave like the real thing.
function familyWords(family) {
  if (FLATTENED.has(family)) return FLATTENED.get(family)
  let words
  if (FAMILIES.includes(family)) {
    words = PATTERN_WORDS.filter((entry) => entry.familyId === family.id)
  } else {
    words = family.patterns.flatMap((pattern) => pattern.words.map((entry) => (entry.patternId ? entry : {
      ...entry,
      patternId: pattern.id,
      familyId: family.id,
      kind: family.kind,
      transfer: Boolean(entry.transfer),
      chunks: entry.chunks || (Array.isArray(entry.graphemes) ? chunksFor(entry.graphemes) : []),
      options: entry.options
        || (Array.isArray(entry.graphemes) && Number.isInteger(entry.focus) ? focusOptions(entry, family) : []),
    })))
  }
  FLATTENED.set(family, words)
  return words
}

// Every pattern in curriculum order, with its family and flattened words.
function patternList(families) {
  return families.flatMap((family) => family.patterns.map((pattern) => ({
    pattern,
    family,
    words: familyWords(family).filter((entry) => entry.patternId === pattern.id),
  })))
}

const isMet = (progress, word) => (progress?.mastered?.[word]?.tries || 0) > 0

/* --------------------------------------------------------------- mission -- */

// The pattern's most recent first attempts (newest first), leaving out
// transfer probes, which are not evidence against the pattern.
function recentAttempts(progress, patternId) {
  const out = []
  const attempts = progress.attempts || []
  for (let index = attempts.length - 1; index >= 0 && out.length < RECENT_WINDOW; index -= 1) {
    const attempt = attempts[index]
    if (attempt.patternId === patternId && !attempt.retry && attempt.kind !== 'transfer') out.push(attempt)
  }
  return out
}

function checkMissed(progress, patternId) {
  const [latest] = recentAttempts(progress, patternId)
  return Boolean(latest) && latest.kind === 'check' && !latest.correct
}

// How badly a pattern is going right now: misses in its last few first
// attempts, a miss on its latest typed attempt, or a starting-point miss not
// yet answered by a success. Zero means nothing is going wrong.
function struggle(progress, patternId) {
  const skill = skillOf(progress, patternId)
  const recent = recentAttempts(progress, patternId)
  const misses = recent.filter((attempt) => !attempt.correct).length
  const lastTyped = recent.find((attempt) => attempt.level === 'independent')
  let score = misses >= 2 ? misses : 0
  if (lastTyped && !lastTyped.correct) score += 2
  if (skill.diagnostic === 'missed' && !(skill.independent > 0)) score += 2
  return score
}

// The one pattern today's mission is about, or null for a review-only one.
//   1. A pattern that is going badly (recent misses, a missed starting-point
//      check), worst first.
//   2. Otherwise a new pattern, in curriculum order — but only while fewer than
//      two introduced patterns sit in `learning`, so new ones do not pile up
//      untyped. Patterns the starting-point check passed come after all the
//      others.
//   3. Otherwise a pattern in progress: learning before practicing, then the
//      one left alone longest. Practicing patterns also keep moving through
//      spaced review, which is where their delayed evidence comes from.
//   4. Otherwise a retained pattern that still has untried transfer words.
// While more than DUE_BACKLOG words are due, the gate is hard: only patterns
// already introduced are considered (1 and 3), and with none in progress the
// mission is review only. A pattern picked on the map (`patternId` in
// buildMission) is not subject to it.
function chooseFocus(progress, families, dueCount = 0, { audio = true, now = Date.now() } = {}) {
  const patterns = patternList(families)
    .map((entry, order) => ({
      ...entry,
      order,
      skill: skillOf(progress, entry.pattern.id),
      state: skillState(progress, entry.pattern.id),
      teachable: entry.words.filter((word) => !word.transfer),
    }))
    .filter((entry) => entry.teachable.length > 0)
  const done = (entry) => ['retained', 'transfer'].includes(entry.state)

  // Over the backlog limit nothing new is introduced at all — not even a
  // pattern that a tier miss or the starting-point check flags as going badly.
  // A new pattern adds words to the schedule faster than review drains it.
  const gated = dueCount > DUE_BACKLOG
  // A retained pattern comes back here only when its spot check was missed:
  // its older misses are history, but a miss a month on is news.
  const struggling = patterns
    .filter((entry) => (!done(entry) || checkMissed(progress, entry.pattern.id)) && (!gated || entry.skill.introduced))
    .map((entry) => ({ entry, score: struggle(progress, entry.pattern.id) }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || left.entry.order - right.entry.order)
  if (struggling.length) return struggling[0].entry

  // Only patterns the quest has introduced: answering a curriculum word in a
  // tier or list trail puts its pattern in `learning` too, and a child who
  // plays a lot of tier trails should not have new patterns held back for it.
  //
  // Without speech nothing is typed from sound, so no pattern can get past
  // learning, and a cap of two would stop the curriculum for good. On a quiet
  // device a pattern stops counting once it has a cued success and has been
  // worked on again on a later day than it was introduced: that is as far as
  // this device can take it, and it still comes back through review and step 3.
  const quietStall = (entry) => !audio && entry.skill.cued > 0 && entry.skill.lastSeen > 0
    && dayOf(entry.skill.lastSeen) > dayOf(entry.skill.introduced)
  const learning = patterns.filter((entry) => entry.skill.introduced && entry.state === 'learning' && !quietStall(entry)).length
  const fresh = patterns.filter((entry) => !entry.skill.introduced && !done(entry))
  const ranked = [
    ...fresh.filter((entry) => entry.skill.diagnostic !== 'passed'),
    ...fresh.filter((entry) => entry.skill.diagnostic === 'passed'),
  ]
  if (learning < 2 && !gated && ranked.length) return ranked[0]

  const inProgress = patterns
    .filter((entry) => entry.skill.introduced && ['learning', 'practicing'].includes(entry.state))
    .sort((left, right) => (left.state === 'learning' ? 0 : 1) - (right.state === 'learning' ? 0 : 1)
      || left.skill.lastSeen - right.skill.lastSeen
      || left.order - right.order)
  if (inProgress.length) return inProgress[0]
  // Nothing in progress and too much due: a review-only session, which is
  // what brings the backlog back under the limit.
  if (gated) return null
  if (ranked.length) return ranked[0]

  const transferLeft = patterns
    .filter((entry) => entry.state === 'retained' && entry.words.some((word) => word.transfer && !isMet(progress, word.word)))
    .sort((left, right) => left.skill.lastSeen - right.skill.lastSeen || left.order - right.order)
  return transferLeft[0] || null
}

// Teach words: finish what was started (met, not yet spelled, or in review
// camp), then new words, then words spelled but due, and only then words
// already scheduled for later — scaffolding those would spoil their spacing.
//
// `shown` is the words the discover card's tip spells out. A word already met
// that the tip names would be answered by the card before its first question,
// so it goes last; a never-met word is shown in full on its meet card anyway.
function rankTeachWords(progress, words, now, random, shown = new Set()) {
  const rank = (entry) => {
    const stat = progress.mastered?.[entry.word]
    if (!stat || !(stat.tries > 0)) return 1
    if (shown.has(entry.word)) return 4
    if (needsReview(progress, entry.word) || !(stat.typedDays || []).length) return 0
    if (isDueStat(stat, now)) return 2
    return 3
  }
  return shuffle(words, random)
    .map((entry, order) => ({ entry, order, rank: rank(entry) }))
    .sort((left, right) => left.rank - right.rank || left.order - right.order)
    .map(({ entry }) => entry)
}

// The words a pattern's tip spells out ("make → making, hope → hoping").
export function tipWords(pattern) {
  return new Set(String(pattern?.tip || '').toLowerCase().match(/[a-z]+/g) || [])
}

const canAsk = (word, mode, audio) => supportedModes(word, { audio }).includes(mode)
const firstAskable = (word, modes, audio) => modes.find((mode) => canAsk(word, mode, audio)) || null

// A sort compares the focus pattern with another spelling of the same sound,
// preferably the one the child keeps writing instead.
function sortItemFor(anchor, focus, { teach, random }) {
  const family = focus.family
  const others = patternList([family]).filter((entry) => entry.pattern.id !== focus.pattern.id)
  if (!others.length) return null
  const confused = topConfusions(focus.skill, 10).map((entry) => entry.grapheme)
  const contrasts = [...others].sort((left, right) => {
    const a = confused.indexOf(left.pattern.grapheme)
    const b = confused.indexOf(right.pattern.grapheme)
    return (a < 0 ? Infinity : a) - (b < 0 ? Infinity : b)
  })
  const contrast = contrasts.find((entry) => entry.words.filter((word) => !word.transfer).length >= 2)
  if (!contrast) return null
  const teachWords = new Set(teach.map((entry) => entry.word))
  // Prefer focus-pattern cards the mission is not about to ask, so the sort
  // does not put a teach word's spelling on screen again.
  const focusPool = focus.teachable.filter((word) => word.word !== anchor.word)
  const focusCards = [anchor, ...shuffle(focusPool.filter((word) => !teachWords.has(word.word)), random),
    ...focusPool.filter((word) => teachWords.has(word.word))].slice(0, 3)
  const contrastCards = shuffle(contrast.words.filter((word) => !word.transfer), random).slice(0, 3)
  if (focusCards.length < 2) return null
  const bins = family.patterns
    .filter((pattern) => pattern.id === focus.pattern.id || pattern.id === contrast.pattern.id)
    .map((pattern) => ({ patternId: pattern.id, label: pattern.label }))
  const cards = shuffle([...focusCards, ...contrastCards], random)
    .map((word) => ({ word: word.word, patternId: word.patternId, sentence: word.sentence }))
  // The anchor's note is a clue about that one word; a sort is about several,
  // and its feedback must not carry it.
  const { note: _note, ...rest } = anchor
  return { ...rest, mode: 'sort', bins, cards }
}

const retrievalMode = (word, audio) => resolveMode(word, 'type', { audio })

// Retained patterns whose spot check is due, longest unchecked first, each
// with the word to ask: a taught word the child has met, not already back on
// the schedule from a miss, least recently seen first. Never a transfer word,
// which is kept for transfer probes.
function spotChecks(progress, families, now, skip) {
  const today = dayOf(now)
  return patternList(families)
    .map((entry) => ({ ...entry, skill: skillOf(progress, entry.pattern.id) }))
    .filter((entry) => !skip.patterns.has(entry.pattern.id) && isDone(skillState(progress, entry.pattern.id)))
    .map((entry) => ({
      ...entry,
      last: entry.skill.checkedAt || entry.skill.retainedAt || entry.skill.lastSeen || 0,
      wait: entry.skill.checkedAt ? SPOT_CHECK_DAYS : FIRST_SPOT_CHECK_DAYS,
    }))
    .filter((entry) => today - dayOf(entry.last) >= entry.wait)
    .sort((left, right) => left.last - right.last)
    .map((entry) => entry.words
      .filter((word) => !word.transfer && isMet(progress, word.word) && !skip.words.has(word.word)
        && !(progress.mastered[word.word]?.reviewDue > 0))
      .sort((left, right) => (progress.mastered[left.word].lastSeen || 0) - (progress.mastered[right.word].lastSeen || 0))[0])
    .filter(Boolean)
}

// Lays the focus block out so every typing item sits at least MIN_TYPE_GAP
// places after the word was last on screen. A typing item that cannot be
// spaced (a pattern with a single teachable word) is dropped: the rule wins.
function spaceOut(sequence) {
  const out = []
  const lastShown = new Map()
  const pending = []
  const shows = (item) => (item.mode === 'sort' ? (item.cards || []).map((card) => card.word) : [item.word])
  const eligible = (item) => !lastShown.has(item.word) || out.length - lastShown.get(item.word) >= MIN_TYPE_GAP
  const flush = () => {
    for (let index = 0; index < pending.length; index += 1) {
      if (eligible(pending[index])) {
        out.push(pending.splice(index, 1)[0])
        index = -1
      }
    }
  }
  for (const item of sequence) {
    if (item.retrieve) {
      pending.push(item)
    } else {
      for (const word of shows(item)) lastShown.set(word, out.length)
      out.push(item)
    }
    flush()
  }
  return out
}

// A pattern the child picked on the pattern map, in the same shape chooseFocus
// returns. Null when the id is unknown or the pattern has nothing to teach.
function forcedFocus(progress, families, patternId) {
  const order = patternList(families).findIndex((entry) => entry.pattern.id === patternId)
  if (order < 0) return null
  const entry = patternList(families)[order]
  const teachable = entry.words.filter((word) => !word.transfer)
  if (!teachable.length) return null
  return {
    ...entry,
    order,
    skill: skillOf(progress, patternId),
    state: skillState(progress, patternId),
    teachable,
  }
}

// The daily mission. `pool` is every word the player could know (tiers, their
// lists, and the curriculum); it is where review words come from.
//
// `patternId` forces the focus — the child tapped that pattern on the map —
// and leaves the review block out: they asked to work on one pattern, and the
// daily quest is still there for the words that are due.
export function buildMission(progress, {
  now = Date.now(), random = Math.random, audio = true, pool = [], families = FAMILIES, patternId = null,
} = {}) {
  const safe = { ...progress, mastered: progress?.mastered || {}, skills: progress?.skills || {}, attempts: progress?.attempts || [] }
  const due = dueWords(safe, pool, { now })
  const forced = patternId ? forcedFocus(safe, families, patternId) : null
  const picked = forced || chooseFocus(safe, families, due.length, { audio, now })
  const focus = picked ? { ...picked, isNew: !picked.skill.introduced } : null

  // 1. Review: the most overdue words, typed cold. Never a transfer word that
  // has not been asked, and nothing that could not be asked without audio.
  // More of them when the backlog is large (see reviewSlots).
  const reviewCap = forced ? 0 : focus ? reviewSlots(due.length) : MISSION_SIZE
  const scheduled = due
    .filter((entry) => !(entry.transfer && !isMet(safe, entry.word)))
    .slice(0, reviewCap)
    // Without speech a review word is asked in memory trail; the flag lets
    // recordAnswer move its schedule on a correct answer (see recalled).
    .map((entry) => ({ ...entry, mode: retrievalMode(entry, audio), review: true, ...(audio ? {} : { noSpeech: true }) }))
  // Spot checks take whatever review slots the due words leave: overdue
  // words come first. Typed from sound only, so not without audio, and not
  // for the pattern the mission is about anyway.
  const checks = audio && scheduled.length < reviewCap
    ? spotChecks(safe, families, now, {
      words: new Set(scheduled.map((entry) => entry.word)),
      patterns: new Set(focus ? [focus.pattern.id] : []),
    }).slice(0, reviewCap - scheduled.length).map((entry) => ({ ...entry, mode: 'type', review: true, spotCheck: true }))
    : []
  const review = [...scheduled, ...checks]
  if (!focus) return { items: review, focus: null, dueCount: due.length }

  // 4 (decided early, because it shortens the budget). A transfer probe needs
  // audio: shown on screen it would be copying, not transfer.
  const transferWord = audio && focus.skill.independent >= TRANSFER_READY_AT
    ? shuffle(focus.words.filter((word) => word.transfer && !isMet(safe, word.word)), random)[0]
    : null
  const budget = MISSION_SIZE - review.length - (transferWord ? 1 : 0)

  // 2-3. Scaffold, then retrieve. A pattern not yet typed right gets the full
  // run (supported, compare, fix); one already at practicing gets one
  // scaffold per word and more words typed.
  const reviewed = new Set(review.map((entry) => entry.word))
  const shownByTip = focus.isNew ? tipWords(focus.pattern) : new Set()
  const candidates = rankTeachWords(safe, focus.teachable.filter((word) => !reviewed.has(word.word)), now, random, shownByTip)
  const teaching = ['new', 'learning'].includes(focus.state)
  // Each word costs at least a scaffold and a typing item, so a budget cut by
  // a long review block teaches fewer words rather than running long.
  const fits = Math.max(2, Math.floor(budget / 2))
  const count = teaching
    ? Math.min(TEACH_WORDS, candidates.length, fits)
    : Math.min(candidates.length, PRACTICE_WORDS_MAX, fits)
  const teach = candidates.slice(0, count)
  const steps = teach.map((_, index) => (teaching ? ['supported', 'compare', 'fix'] : [index % 2 ? 'fix' : 'compare']))
  const total = teaching ? Math.max(count, Math.min(budget - count, count * 3)) : count

  const slots = []
  for (let round = 0; round < 3; round += 1) {
    teach.forEach((word, index) => { if (steps[index][round]) slots.push({ word, index, step: steps[index][round] }) })
  }

  let sortUsed = false
  const scaffolds = []
  for (const { word, index, step } of slots.slice(0, total)) {
    let item = null
    if (step === 'compare' && !sortUsed && audio && (teaching || isMet(safe, word.word))) {
      item = sortItemFor(word, focus, { teach, random })
      if (item) sortUsed = true
    }
    if (!item) {
      const order = {
        supported: ['build', ...(index % 2 ? ['spot', 'boxes'] : ['boxes', 'spot']), 'gap', 'chunks', 'missing', 'listen'],
        compare: ['gap', 'spot', 'boxes', 'missing', 'listen'],
        fix: ['fix', 'gap', 'boxes', 'chunks', 'listen'],
      }[step]
      const mode = firstAskable(word, order, audio)
      if (mode) item = { ...word, mode }
    }
    if (item) scaffolds.push(item)
  }

  // Typing order follows the order each word was last on screen, which keeps
  // the gap between seeing a word and spelling it as wide as the block allows.
  const lastAt = new Map()
  scaffolds.forEach((item, at) => {
    const shown = item.mode === 'sort' ? item.cards.map((card) => card.word) : [item.word]
    for (const word of shown) lastAt.set(word, at)
  })
  const scaffolded = new Set(scaffolds.filter((item) => item.mode !== 'sort').map((item) => item.word))
  const retrieve = teach
    // A word never met is never typed without being shown first.
    .filter((word) => scaffolded.has(word.word) || isMet(safe, word.word))
    .sort((left, right) => (lastAt.get(left.word) ?? -1) - (lastAt.get(right.word) ?? -1))
    .map((word) => ({ ...word, mode: retrievalMode(word, audio), retrieve: true }))

  const block = spaceOut([...scaffolds, ...retrieve]).map(({ retrieve: _drop, ...item }) => item)

  // Flags: the pattern's discover card before its first item, and a meet card
  // the first time a never-met teach word appears in its own right.
  const appeared = new Set()
  // `taught` marks the focus work, the only items that introduce a pattern.
  const flagged = block.map((item, index) => {
    const out = { ...item, taught: true }
    if (index === 0 && focus.isNew) out.intro = true
    if (item.mode !== 'sort' && !appeared.has(item.word)) {
      appeared.add(item.word)
      if (masteryOf(safe, item.word) === 'new') out.meet = true
    }
    return out
  })

  // `probe` marks this session's transfer probe. A curriculum entry carries
  // `transfer: true` for good, so once the word has been asked it comes back
  // as a review item still carrying it; only `probe` says "a new word to try".
  const transfer = transferWord ? [{ ...transferWord, mode: 'type', transfer: true, probe: true }] : []
  return {
    items: [...review, ...flagged, ...transfer],
    focus: { patternId: focus.pattern.id, familyId: focus.family.id, isNew: focus.isNew },
    dueCount: due.length,
  }
}

/* ------------------------------------------------------------ diagnostic -- */

// A one-time starting point: one untaught word per family per pass, rotating
// through each family's patterns, all typed. Words already met are skipped —
// the check is about patterns the child brings, not words just practiced.
// It needs speech; without it there is nothing to check fairly.
export function buildDiagnostic(progress, { random = Math.random, families = FAMILIES, audio = true } = {}) {
  if (!audio) return []
  const queues = families.map((family) => family.patterns.map((pattern) => shuffle(
    familyWords(family).filter((word) => word.patternId === pattern.id && !word.transfer && !isMet(progress, word.word)),
    random,
  ))).filter((patterns) => patterns.some((words) => words.length))

  const picked = []
  const used = new Set()
  for (let round = 0; picked.length < DIAGNOSTIC_SIZE; round += 1) {
    const pass = []
    queues.forEach((patterns) => {
      for (let offset = 0; offset < patterns.length; offset += 1) {
        const words = patterns[(round + offset) % patterns.length]
        const word = words.find((entry) => !used.has(entry.word))
        if (word) {
          used.add(word.word)
          pass.push(word)
          return
        }
      }
    })
    if (!pass.length) break
    // More families than slots left: spread the pass across the curriculum
    // rather than only ever checking the first families.
    const room = DIAGNOSTIC_SIZE - picked.length
    const spread = pass.length <= room ? pass : Array.from({ length: room }, (_, index) => pass[Math.floor((index * pass.length) / room)])
    picked.push(...spread)
  }
  return picked.map((word) => ({ ...word, mode: 'type', diagnostic: true }))
}

export function finishDiagnostic(progress, { now = Date.now() } = {}) {
  return { ...progress, diagnosticAt: now }
}

// Offered until the check is taken or skipped, or until the quest has
// introduced a pattern: by then the quests already know where this player is,
// and twelve cold words would only slow them down. A player coming from the
// older app with tier history alone has never had a pattern introduced (only
// the quest's focus work does that), so the check is still offered to them.
export function needsDiagnostic(progress) {
  if (Number(progress?.diagnosticAt) > 0) return false
  return !Object.values(progress?.skills || {}).some((skill) => Number(skill?.introduced) > 0)
}

// True when the answer at `index` is the starting-point check's last one, so
// the check can be marked finished as soon as that answer is recorded. A child
// who closes the app on the last feedback screen has still taken it.
export function finishesDiagnostic(items, index) {
  const list = Array.isArray(items) ? items : []
  if (!list[index]?.diagnostic) return false
  return !list.slice(index + 1).some((item) => item?.diagnostic)
}

/* --------------------------------------------------------------- reading -- */

export function patternOverview(progress, { families = FAMILIES } = {}) {
  return families.map((family) => ({
    id: family.id,
    group: family.group,
    label: family.label,
    sound: family.sound,
    kind: family.kind,
    patterns: family.patterns.map((pattern) => ({
      id: pattern.id,
      label: pattern.label,
      grapheme: pattern.grapheme || null,
      tip: pattern.tip,
      state: skillState(progress, pattern.id),
      evidence: skillEvidence(progress, pattern.id),
    })),
  }))
}

const rate = (correct, total) => ({ correct, total, rate: total ? correct / total : null })

// `total` counts answers, not words: a word reviewed three times is three
// answers. `words` is how many different words they were, so the report can
// say both rather than call answers words.
function tally(attempts) {
  return {
    ...rate(attempts.filter((attempt) => attempt.correct).length, attempts.length),
    words: new Set(attempts.map((attempt) => attempt.word)).size,
  }
}

// For the grown-up report. Deliberately no single blended "mastery percent":
// typed accuracy, delayed recall and transfer answer different questions.
export function reportSummary(progress, { now = Date.now(), families = FAMILIES, pool = null } = {}) {
  const attempts = progress?.attempts || []
  const firstTyped = attempts.filter((attempt) => attempt.level === 'independent' && !attempt.retry)
  // Untaught words (the starting-point check, transfer probes) are reported
  // separately so they do not drag down the accuracy of what was taught.
  const taughtTyped = firstTyped.filter((attempt) => !['transfer', 'diagnostic'].includes(attempt.kind))
  const since = (days) => now - days * DAY_MS
  const last7 = taughtTyped.filter((attempt) => attempt.at > since(7) && attempt.at <= now)
  const previous7 = taughtTyped.filter((attempt) => attempt.at > since(14) && attempt.at <= since(7))

  const index = new Map(patternList(families).map((entry) => [entry.pattern.id, entry]))
  const confusions = Object.entries(progress?.skills || {})
    .flatMap(([patternId, skill]) => Object.entries(skill.confusions || {}).map(([wrote, count]) => {
      const entry = index.get(patternId)
      return {
        patternId,
        familyId: entry?.family.id || null,
        label: entry?.pattern.label || patternId,
        expected: entry?.pattern.grapheme || null,
        wrote,
        count,
      }
    }))
    .sort((left, right) => right.count - left.count || left.patternId.localeCompare(right.patternId))
    .slice(0, 8)

  // Spellings the child actually wrote. An "I don't know" is not a
  // misspelling, and it logs no answer, so it never appears here.
  const recentMisspellings = attempts
    .filter((attempt) => !attempt.correct && !attempt.unknown && typeof attempt.answer === 'string')
    .slice(-10)
    .reverse()
    .map((attempt) => ({
      word: attempt.word,
      answer: attempt.answer,
      tags: attempt.tags || [],
      at: attempt.at,
      mode: attempt.mode,
      patternId: attempt.patternId || null,
    }))

  const patterns = Object.fromEntries(SKILL_STATES.map((state) => [state, 0]))
  for (const entry of index.values()) patterns[skillState(progress, entry.pattern.id)] += 1

  const dueCount = pool
    ? dueWords(progress, pool, { now }).length
    : Object.values(progress?.mastered || {}).filter((stat) => isDueStat(stat, now)).length

  return {
    typed: { last7: tally(last7), previous7: tally(previous7) },
    delayed: tally(firstTyped.filter((attempt) => attempt.delayed)),
    transfer: tally(firstTyped.filter((attempt) => attempt.kind === 'transfer')),
    diagnostic: tally(firstTyped.filter((attempt) => attempt.kind === 'diagnostic')),
    confusions,
    recentMisspellings,
    patterns,
    dueCount,
  }
}

/* ----------------------------------------------------------------- loading -- */

const toCount = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.floor(Number(value)) : 0)
const stamp = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0)
const wordList = (list, cap) => (Array.isArray(list)
  ? [...new Set(list.filter((entry) => typeof entry === 'string' && entry))].slice(-cap) : [])

function normalizeSkill(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const confusions = {}
  if (raw.confusions && typeof raw.confusions === 'object' && !Array.isArray(raw.confusions)) {
    for (const [grapheme, value] of Object.entries(raw.confusions)) if (toCount(value)) confusions[grapheme] = toCount(value)
  }
  return {
    recognition: toCount(raw.recognition),
    cued: toCount(raw.cued),
    independent: toCount(raw.independent),
    delayed: toCount(raw.delayed),
    transfer: toCount(raw.transfer),
    words: wordList(raw.words, SKILL_WORDS_CAP),
    days: Array.isArray(raw.days) ? [...new Set(raw.days.filter(Number.isInteger))].slice(-SKILL_DAYS_CAP) : [],
    transferWords: wordList(raw.transferWords, TRANSFER_WORDS_CAP),
    confusions,
    misses: toCount(raw.misses),
    introduced: stamp(raw.introduced),
    lastSeen: stamp(raw.lastSeen),
    diagnostic: ['passed', 'missed'].includes(raw.diagnostic) ? raw.diagnostic : null,
    retainedAt: stamp(raw.retainedAt),
    checkedAt: stamp(raw.checkedAt),
  }
}

const LEVELS = ['recognition', 'cued', 'independent']
const KINDS = ['diagnostic', 'transfer', 'passOff', 'check', 'review']

function normalizeAttempt(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.word !== 'string' || !raw.word) return null
  if (typeof raw.mode !== 'string' || !stamp(raw.at)) return null
  return {
    word: raw.word,
    mode: raw.mode,
    correct: raw.correct === true,
    at: stamp(raw.at),
    level: LEVELS.includes(raw.level) ? raw.level : evidenceLevel(raw.mode, { retry: raw.retry === true }),
    ...(typeof raw.answer === 'string' ? { answer: raw.answer.slice(0, 64) } : {}),
    ...(raw.unknown === true ? { unknown: true } : {}),
    ...(typeof raw.patternId === 'string' && raw.patternId ? { patternId: raw.patternId } : {}),
    ...(raw.retry === true ? { retry: true } : {}),
    ...(KINDS.includes(raw.kind) ? { kind: raw.kind } : {}),
    ...(raw.delayed === true ? { delayed: true } : {}),
    ...(Array.isArray(raw.tags) ? { tags: raw.tags.filter((tag) => typeof tag === 'string').slice(0, TAGS_CAP) } : {}),
    ...(typeof raw.wrote === 'string' && raw.wrote ? { wrote: raw.wrote } : {}),
  }
}

// Safe on an older save or a restored backup: missing fields get defaults and
// junk is dropped. Call it after game.js's normalizeProgress.
export function normalizeTutor(progress) {
  const source = progress && typeof progress === 'object' ? progress : {}
  const skills = {}
  if (source.skills && typeof source.skills === 'object' && !Array.isArray(source.skills)) {
    for (const [patternId, raw] of Object.entries(source.skills)) {
      const skill = normalizeSkill(raw)
      if (skill) skills[patternId] = skill
    }
  }
  const attempts = Array.isArray(source.attempts)
    ? source.attempts.map(normalizeAttempt).filter(Boolean).slice(-MAX_ATTEMPTS) : []
  const mastered = {}
  if (source.mastered && typeof source.mastered === 'object') {
    for (const [word, stat] of Object.entries(source.mastered)) {
      if (!stat || typeof stat !== 'object') continue
      mastered[word] = {
        ...stat,
        reviewStep: Math.min(toCount(stat.reviewStep), REVIEW_INTERVALS.length),
        reviewDue: stamp(stat.reviewDue),
        reviewRetired: stamp(stat.reviewRetired),
      }
    }
  }
  return { ...source, skills, attempts, diagnosticAt: stamp(source.diagnosticAt), mastered }
}
