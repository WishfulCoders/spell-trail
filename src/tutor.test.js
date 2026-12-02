import { describe, expect, it } from 'vitest'
import {
  FAST_LANE_STEPS, RETURN_INTERVALS, REVIEW_CLEAR, UNKNOWN_ANSWER, awardAnswer, masteryOf, needsReview, newProgress, normalizeProgress,
  supportedModes,
} from './game.js'
import {
  DIAGNOSTIC_SIZE, MAX_ATTEMPTS, MIN_TYPE_GAP, MISSION_REVIEW, RETAINED_DAYS, RETAINED_DELAYED, RETAINED_INDEPENDENT,
  DUE_BACKLOG, MISSION_REVIEW_MAX, MISSION_SIZE, RETAINED_WORDS, REVIEW_INTERVALS, TRANSFER_READY_AT, TRANSFER_WORDS,
  buildDiagnostic, buildMission, dueWords, finishDiagnostic, finishesDiagnostic, needsDiagnostic, nextReview, normalizeTutor,
  FIRST_SPOT_CHECK_DAYS, SPOT_CHECK_DAYS, markShown, patternOverview, recordAnswer, recordWritten, reportSummary, reviewSlots,
  skillEvidence, skillState,
} from './tutor.js'
import { PATTERN_WORDS } from './curriculum/index.js'

const DAY = 86_400_000
// Eight in the morning local time, so a few minutes later is still the same
// day in whatever time zone the suite runs in. Days roll over at local midnight.
const at = (days, minutes = 0) => new Date(2024, 9, 4 + days, 8, minutes).getTime()
// Local midnight at the start of the day `days` after the first one.
const midnight = (days) => new Date(2024, 9, 4 + days).getTime()
// The first day's number: the local date, counted like a UTC day number.
const DAY0 = Date.UTC(2024, 9, 4) / DAY

function seeded(seed = 1) {
  let state = seed
  return () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648)
}

/* -------------------------------------------------------------- fixtures -- */

// Small inline families in the curriculum's flattened shape, so these tests
// do not depend on content that is still being written.
function family(id, kind, patterns, spellings) {
  return {
    id,
    group: 'Fixture',
    label: id,
    sound: `the ${id} sound`,
    kind,
    patterns: patterns.map(([suffix, grapheme, words]) => {
      const patternId = `${id}-${suffix}`
      return {
        id: patternId,
        grapheme,
        label: grapheme || suffix,
        tip: 'Usually.',
        words: words.map(([word, graphemes, focus, extra = {}]) => ({
          word,
          sentence: `We saw the ${word} today.`,
          graphemes,
          focus,
          distractors: [`${word}z`, `${word}q`],
          patternId,
          familyId: id,
          kind,
          transfer: Boolean(extra.transfer),
          chunks: [word.slice(0, 2), word.slice(2)],
          options: [graphemes[focus], ...spellings.filter((spelling) => spelling !== graphemes[focus])],
          ...extra,
        })),
      }
    }),
  }
}

const T = { transfer: true }
const LONG_I = family('long-i', 'grapheme', [
  ['igh', 'igh', [
    ['bright', ['b', 'r', 'igh', 't'], 2], ['night', ['n', 'igh', 't'], 1], ['light', ['l', 'igh', 't'], 1],
    ['might', ['m', 'igh', 't'], 1], ['sight', ['s', 'igh', 't'], 1], ['fight', ['f', 'igh', 't'], 1],
    ['flight', ['f', 'l', 'igh', 't'], 2, T], ['slight', ['s', 'l', 'igh', 't'], 2, T],
  ]],
  ['i_e', 'i_e', [
    ['kite', ['k', 'i_e', 't'], 1], ['time', ['t', 'i_e', 'm'], 1], ['line', ['l', 'i_e', 'n'], 1],
    ['mine', ['m', 'i_e', 'n'], 1], ['pine', ['p', 'i_e', 'n'], 1], ['wide', ['w', 'i_e', 'd'], 1],
    ['shine', ['sh', 'i_e', 'n'], 1, T], ['glide', ['g', 'l', 'i_e', 'd'], 2, T],
  ]],
], ['igh', 'i_e', 'ie'])
const LONG_A = family('long-a', 'grapheme', [
  ['ai', 'ai', [
    ['rain', ['r', 'ai', 'n'], 1], ['pain', ['p', 'ai', 'n'], 1], ['wait', ['w', 'ai', 't'], 1],
    ['mail', ['m', 'ai', 'l'], 1], ['tail', ['t', 'ai', 'l'], 1], ['sail', ['s', 'ai', 'l'], 1],
    ['trail', ['t', 'r', 'ai', 'l'], 2, T], ['faint', ['f', 'ai', 'n', 't'], 1, T],
  ]],
  ['a_e', 'a_e', [
    ['cake', ['c', 'a_e', 'k'], 1], ['make', ['m', 'a_e', 'k'], 1], ['late', ['l', 'a_e', 't'], 1],
    ['game', ['g', 'a_e', 'm'], 1], ['name', ['n', 'a_e', 'm'], 1], ['gate', ['g', 'a_e', 't'], 1],
    ['shade', ['sh', 'a_e', 'd'], 1, T], ['blame', ['b', 'l', 'a_e', 'm'], 2, T],
  ]],
], ['ai', 'a_e', 'ay'])
const doubled = (word, graphemes, focus, base, extra = {}) => [word, graphemes, focus, { base, suffix: 'ing', ...extra }]
const DOUBLE = family('double', 'suffix', [
  ['it', null, [
    doubled('hopping', ['h', 'o', 'pp', 'i', 'ng'], 2, 'hop'), doubled('running', ['r', 'u', 'nn', 'i', 'ng'], 2, 'run'),
    doubled('sitting', ['s', 'i', 'tt', 'i', 'ng'], 2, 'sit'), doubled('shopping', ['sh', 'o', 'pp', 'i', 'ng'], 2, 'shop'),
    doubled('clapping', ['c', 'l', 'a', 'pp', 'i', 'ng'], 3, 'clap'), doubled('swimming', ['s', 'w', 'i', 'mm', 'i', 'ng'], 3, 'swim'),
    doubled('skipping', ['s', 'k', 'i', 'pp', 'i', 'ng'], 3, 'skip', T), doubled('dropping', ['d', 'r', 'o', 'pp', 'i', 'ng'], 3, 'drop', T),
  ]],
], ['pp', 'p', 'nn', 'n', 'tt', 't', 'mm', 'm'])

const FAMILIES = [LONG_I, LONG_A]
const WITH_SUFFIX = [DOUBLE, LONG_I]
const ALL = [LONG_I, LONG_A, DOUBLE].flatMap((entry) => entry.patterns.flatMap((pattern) => pattern.words))
const word = (spelling) => ALL.find((entry) => entry.word === spelling)
const IGH = 'long-i-igh'
const I_E = 'long-i-i_e'

function answer(progress, spelling, mode, correct, now, extra = {}, options = {}) {
  return recordAnswer(progress, { ...word(spelling), mode, ...extra }, correct, { now, ...options })
}
const play = (...args) => answer(...args).progress
// An answer to the quest's own focus work, the only kind that introduces a
// pattern (buildMission flags those items `taught`).
const teach = (progress, spelling, mode, correct, now, extra = {}, options = {}) => (
  play(progress, spelling, mode, correct, now, { taught: true, ...extra }, options))

function fresh() {
  return normalizeTutor(newProgress())
}

// bright with a miss on record (a wrong pick the day before it was first
// typed), so its schedule takes every step instead of the fast lane.
function missedOnce() {
  return play(fresh(), 'bright', 'listen', false, at(-1))
}

/* -------------------------------------------------------------- evidence -- */

describe('pattern evidence', () => {
  it('never counts a recognition or cued answer as independent', () => {
    let progress = fresh()
    for (const mode of ['listen', 'spot', 'gap', 'boxes', 'fix', 'missing', 'chunks', 'memory']) {
      progress = play(progress, 'bright', mode, true, at(0))
    }
    // A correct second look in typing mode is still not a first attempt.
    progress = play(progress, 'bright', 'type', true, at(0), { retry: true })
    expect(progress.skills[IGH].independent).toBe(0)
    expect(progress.skills[IGH].recognition).toBe(2)
    expect(progress.skills[IGH].cued).toBe(7)
    expect(skillState(progress, IGH)).toBe('learning')
  })

  it('counts a first-attempt typed answer as independent, but not "I don\'t know"', () => {
    const shrug = answer(fresh(), 'bright', 'type', true, at(0), {}, { choice: UNKNOWN_ANSWER })
    expect(shrug.evidence.independent).toBe(false)
    expect(shrug.progress.skills[IGH].independent).toBe(0)
    const typed = answer(fresh(), 'bright', 'type', true, at(0), {}, { choice: 'bright' })
    expect(typed.evidence).toMatchObject({ level: 'independent', correct: true, independent: true })
    expect(typed.progress.skills[IGH]).toMatchObject({ independent: 1, words: ['bright'], days: [DAY0] })
    expect(skillState(typed.progress, IGH)).toBe('practicing')
  })

  it('starts every pattern at new', () => {
    expect(skillState(fresh(), IGH)).toBe('new')
    expect(skillState({}, IGH)).toBe('new')
  })

  it('does not call typing a word a few questions after seeing it delayed', () => {
    let progress = play(fresh(), 'bright', 'boxes', true, at(0))
    const sameSession = answer(progress, 'bright', 'type', true, at(0, 3))
    expect(sameSession.evidence.independent).toBe(true)
    expect(sameSession.evidence.delayed).toBe(false)
    progress = sameSession.progress
    const nextDay = answer(progress, 'bright', 'type', true, at(1))
    expect(nextDay.evidence.delayed).toBe(true)
    expect(nextDay.progress.skills[IGH].delayed).toBe(1)
  })

  it('never counts a word that was taught as transfer, even if it is marked transfer', () => {
    // flight is a transfer word, but here it was shown first.
    let progress = play(fresh(), 'flight', 'boxes', true, at(0))
    const typed = answer(progress, 'flight', 'type', true, at(0, 5), { transfer: true })
    expect(typed.evidence.transfer).toBe(false)
    expect(typed.progress.skills[IGH].transfer).toBe(0)
    // And a never-met ordinary word typed cold is independent, not transfer.
    progress = play(fresh(), 'night', 'type', true, at(0), { diagnostic: true })
    expect(progress.skills[IGH]).toMatchObject({ independent: 1, transfer: 0 })
  })

  it('counts a transfer word once, the first time it is asked', () => {
    const first = answer(fresh(), 'flight', 'type', true, at(0), { transfer: true })
    expect(first.evidence.transfer).toBe(true)
    expect(first.progress.skills[IGH]).toMatchObject({ transfer: 1, transferWords: ['flight'] })
    const again = answer(first.progress, 'flight', 'type', true, at(3), { transfer: true })
    expect(again.evidence.transfer).toBe(false)
    expect(again.evidence.delayed).toBe(true)
    expect(again.progress.skills[IGH]).toMatchObject({ transfer: 1, transferWords: ['flight'], independent: 2 })
  })

  it('needs every retained threshold, not most of them', () => {
    const base = { independent: RETAINED_INDEPENDENT, words: ['a', 'b', 'c'].slice(0, RETAINED_WORDS), days: [1, 2].slice(0, RETAINED_DAYS), delayed: RETAINED_DELAYED }
    const state = (overrides) => skillState({ skills: { [IGH]: { recognition: 0, cued: 0, transfer: 0, misses: 0, transferWords: [], confusions: {}, ...base, ...overrides } } }, IGH)
    expect(state({})).toBe('retained')
    expect(state({ independent: RETAINED_INDEPENDENT - 1 })).toBe('practicing')
    expect(state({ words: base.words.slice(1) })).toBe('practicing')
    expect(state({ days: base.days.slice(1) })).toBe('practicing')
    expect(state({ delayed: 0 })).toBe('practicing')
    expect(state({ transferWords: ['flight'] })).toBe('retained')
    expect(state({ transferWords: ['flight', 'slight'].slice(0, TRANSFER_WORDS) })).toBe('transfer')
    // Transfer words prove nothing without retention behind them.
    expect(state({ delayed: 0, transferWords: ['flight', 'slight'] })).toBe('practicing')
  })

  it('reaches retained through real answers across two days, with one of them delayed', () => {
    let progress = fresh()
    for (const spelling of ['bright', 'night', 'light']) progress = play(progress, spelling, 'type', true, at(0))
    expect(skillState(progress, IGH)).toBe('practicing')
    progress = play(progress, 'bright', 'type', true, at(1))
    expect(skillState(progress, IGH)).toBe('practicing')
    progress = play(progress, 'night', 'type', true, at(1, 1))
    expect(skillState(progress, IGH)).toBe('retained')
    progress = play(progress, 'flight', 'type', true, at(1, 2), { transfer: true })
    expect(skillState(progress, IGH)).toBe('retained')
    progress = play(progress, 'slight', 'type', true, at(1, 3), { transfer: true })
    expect(skillState(progress, IGH)).toBe('transfer')
  })

  it('reports retention and transfer evidence separately, with the top confusions', () => {
    let progress = play(fresh(), 'bright', 'type', true, at(0))
    for (let index = 0; index < 3; index += 1) {
      progress = play(progress, 'night', 'type', false, at(0, index + 1), {}, {
        choice: 'nite', analysis: { tags: ['vowel'], soundsRight: true, confusion: { expected: 'igh', wrote: 'i_e', index: 1 }, message: '' },
      })
    }
    progress = play(progress, 'light', 'type', false, at(0, 9), {}, { choice: 'lyt', analysis: { tags: [], soundsRight: true, confusion: { expected: 'igh', wrote: 'y', index: 1 }, message: '' } })
    const evidence = skillEvidence(progress, IGH)
    expect(evidence).toMatchObject({ state: 'practicing', independent: 1, words: 1, days: 1, misses: 4 })
    expect(evidence.confusions).toEqual([{ grapheme: 'i_e', count: 3 }, { grapheme: 'y', count: 1 }])
    expect(evidence.retention.independent).toEqual({ have: 1, need: RETAINED_INDEPENDENT, met: false })
    expect(evidence.retention.met).toBe(false)
    expect(evidence.transfer).toEqual({ have: 0, need: TRANSFER_WORDS, met: false, words: [] })
  })
})

/* -------------------------------------------------------------- schedule -- */

describe('spaced review', () => {
  it('steps through every interval for a word with a miss on record, then retires it', () => {
    let progress = play(missedOnce(), 'bright', 'type', true, at(0))
    expect(progress.mastered.bright.reviewStep).toBe(1)
    expect(nextReview(progress, 'bright')).toBe(midnight(1))
    // Typing it again the same day neither advances it nor moves it.
    const again = play(progress, 'bright', 'type', true, at(0, 10))
    expect(again.mastered.bright).toMatchObject({ reviewStep: 1, reviewDue: progress.mastered.bright.reviewDue })
    let day = 0
    for (let step = 1; step < REVIEW_INTERVALS.length; step += 1) {
      day += REVIEW_INTERVALS[step - 1]
      progress = play(progress, 'bright', 'type', true, at(day))
      expect(nextReview(progress, 'bright')).toBe(midnight(day + REVIEW_INTERVALS[step]))
    }
    expect(progress.mastered.bright.reviewStep).toBe(REVIEW_INTERVALS.length)
    // Spelled right when the last interval comes round: retired, never due again.
    day += REVIEW_INTERVALS[REVIEW_INTERVALS.length - 1]
    progress = play(progress, 'bright', 'type', true, at(day))
    expect(nextReview(progress, 'bright')).toBe(0)
    expect(progress.mastered.bright.reviewRetired).toBe(at(day))
    expect(dueWords(progress, [word('bright')], { now: at(day + 365) })).toEqual([])
    expect(reportSummary(progress, { now: at(day + 365), families: FAMILIES }).dueCount).toBe(0)
  })

  it('fast-tracks a word that has never been missed: 1 day, 7, 30, then retired', () => {
    let progress = play(fresh(), 'bright', 'type', true, at(0))
    expect(nextReview(progress, 'bright')).toBe(midnight(1))
    progress = play(progress, 'bright', 'type', true, at(1))
    expect(nextReview(progress, 'bright')).toBe(midnight(8))
    progress = play(progress, 'bright', 'type', true, at(8))
    expect(nextReview(progress, 'bright')).toBe(midnight(38))
    progress = play(progress, 'bright', 'type', true, at(38))
    expect(nextReview(progress, 'bright')).toBe(0)
    expect(progress.mastered.bright.reviewRetired).toBe(at(38))
  })

  it('puts a retired word back at the start on a first-attempt miss, and then takes every step', () => {
    let progress = fresh()
    for (const day of [0, 1, 8, 38]) progress = play(progress, 'bright', 'type', true, at(day))
    expect(progress.mastered.bright.reviewRetired).toBeGreaterThan(0)
    // A second look that goes wrong is practice and changes nothing.
    expect(play(progress, 'bright', 'boxes', false, at(50), { retry: true }).mastered.bright.reviewRetired).toBe(at(38))
    progress = play(progress, 'bright', 'listen', false, at(50))
    expect(progress.mastered.bright).toMatchObject({ reviewStep: 0, reviewDue: midnight(51), reviewRetired: 0 })
    progress = play(progress, 'bright', 'type', true, at(51))
    progress = play(progress, 'bright', 'type', true, at(52))
    expect(nextReview(progress, 'bright')).toBe(midnight(52 + REVIEW_INTERVALS[1]))
  })

  it('drops back to the start on a first-attempt miss without erasing the word\'s history', () => {
    let progress = play(fresh(), 'bright', 'type', true, at(0))
    progress = play(progress, 'bright', 'type', true, at(1))
    // Never missed, so the second success skipped a step.
    expect(progress.mastered.bright.reviewStep).toBe(1 + FAST_LANE_STEPS)
    const missed = answer(progress, 'bright', 'listen', false, at(8))
    expect(missed.progress.mastered.bright).toMatchObject({ reviewStep: 0, right: 2, tries: 3 })
    expect(missed.progress.mastered.bright.typedDays).toHaveLength(2)
    expect(missed.nextDue).toBe(midnight(9))
  })

  it('is not moved by recognition, cued or second-look answers', () => {
    const typed = play(fresh(), 'bright', 'type', true, at(0))
    let progress = typed
    for (const mode of ['listen', 'gap', 'boxes', 'memory', 'fix']) progress = play(progress, 'bright', mode, true, at(2))
    progress = play(progress, 'bright', 'boxes', false, at(2), { retry: true })
    expect(progress.mastered.bright.reviewStep).toBe(1)
    expect(progress.mastered.bright.reviewDue).toBe(typed.mastered.bright.reviewDue)
  })

  it('does not step on a due word that was put on screen earlier the same day', () => {
    let progress = play(fresh(), 'bright', 'type', true, at(0))
    progress = play(progress, 'bright', 'boxes', true, at(2))
    const typed = answer(progress, 'bright', 'type', true, at(2, 5))
    expect(typed.evidence.independent).toBe(true)
    expect(typed.progress.mastered.bright.reviewStep).toBe(1)
    // Asked cold the next day, it steps on (two steps: it has never been missed).
    expect(play(typed.progress, 'bright', 'type', true, at(3)).mastered.bright.reviewStep).toBe(1 + FAST_LANE_STEPS)
  })

  it('survives a JSON round trip and the ordinary loader', () => {
    const progress = play(play(missedOnce(), 'bright', 'type', true, at(0)), 'bright', 'type', true, at(1))
    const restored = normalizeTutor(normalizeProgress(JSON.parse(JSON.stringify(progress))))
    expect(restored.mastered.bright).toMatchObject({ reviewStep: 2, reviewDue: progress.mastered.bright.reviewDue })
    const later = play(restored, 'bright', 'type', true, at(4))
    expect(later.mastered.bright.reviewStep).toBe(3)
    // A retirement survives too.
    let retired = fresh()
    for (const day of [0, 1, 8, 38]) retired = play(retired, 'kite', 'type', true, at(day))
    const back = normalizeTutor(normalizeProgress(JSON.parse(JSON.stringify(retired))))
    expect(back.mastered.kite).toMatchObject({ reviewDue: 0, reviewRetired: at(38) })
  })

  it('applies to every word, including tier and list words with no pattern', () => {
    const result = recordAnswer(fresh(), { word: 'garden', mode: 'type' }, true, { now: at(0) })
    expect(result.skill).toBeNull()
    expect(result.nextDue).toBe(midnight(1))
  })

  it('lists due words most overdue first, by the schedule alone', () => {
    let progress = play(fresh(), 'bright', 'type', true, at(0))
    progress = play(progress, 'kite', 'type', true, at(1))
    progress = play(progress, 'rain', 'listen', false, at(3))
    progress = play(progress, 'cake', 'type', true, at(3))
    const pool = ['cake', 'rain', 'kite', 'bright', 'night'].map(word)
    // rain is in review camp, but its miss scheduled it for tomorrow.
    expect(needsReview(progress, 'rain')).toBe(true)
    expect(dueWords(progress, pool, { now: at(3, 30) }).map((entry) => entry.word)).toEqual(['bright', 'kite'])
    expect(dueWords(progress, pool, { now: at(4) }).map((entry) => entry.word)).toEqual(['bright', 'kite', 'rain', 'cake'])
    // A camp word with no schedule (missed before schedules existed) is not due.
    const unscheduled = { ...progress, mastered: { ...progress.mastered, night: { right: 0, tries: 1, sinceWrong: 0, lastWrong: at(0), lastSeen: at(0) } } }
    expect(needsReview(unscheduled, 'night')).toBe(true)
    expect(dueWords(unscheduled, pool, { now: at(4) }).map((entry) => entry.word)).not.toContain('night')
    const early = play(fresh(), 'bright', 'type', true, at(0))
    expect(dueWords(early, pool, { now: at(0, 30) })).toEqual([])
    expect(dueWords(early, pool, { now: at(1) }).map((entry) => entry.word)).toEqual(['bright'])
    expect(nextReview(progress, 'night')).toBe(0)
  })
})

/* ---------------------------------------------------------------- answers -- */

describe('recordAnswer', () => {
  it('pays and streaks exactly as awardAnswer does for the existing modes', () => {
    const start = { ...fresh(), streak: 3, bestStreak: 3 }
    for (const mode of ['listen', 'missing', 'chunks', 'memory', 'type']) {
      for (const correct of [true, false]) {
        const ours = recordAnswer(start, { ...word('bright'), mode }, correct, { now: at(0) })
        const theirs = awardAnswer(start, 'bright', correct, { mode, now: at(0) })
        expect(ours.xpEarned).toBe(theirs.xpEarned)
        expect(ours.firefliesEarned).toBe(theirs.firefliesEarned)
        expect(ours.progress.streak).toBe(theirs.progress.streak)
        expect(masteryOf(ours.progress, 'bright')).toBe(masteryOf(theirs.progress, 'bright'))
        expect(needsReview(ours.progress, 'bright')).toBe(needsReview(theirs.progress, 'bright'))
      }
    }
  })

  it('gives identical results for identical calls, and leaves its input alone', () => {
    const start = play(fresh(), 'bright', 'boxes', true, at(0))
    const snapshot = JSON.stringify(start)
    const args = [{ ...word('night'), mode: 'type' }, false, { now: at(1), choice: 'nite', analysis: { tags: ['vowel'], soundsRight: true, confusion: { expected: 'igh', wrote: 'i_e', index: 1 }, message: 'x' } }]
    const one = recordAnswer(start, ...args)
    const two = recordAnswer(start, ...args)
    expect(one).toEqual(two)
    expect(JSON.stringify(start)).toBe(snapshot)
  })

  it('reports the skill change and when the word comes back', () => {
    const result = answer(fresh(), 'bright', 'type', true, at(0))
    expect(result.skill).toEqual({ patternId: IGH, before: 'new', after: 'practicing' })
    expect(result.nextDue).toBe(nextReview(result.progress, 'bright'))
  })

  it('logs the raw answer only where the child produced a spelling', () => {
    let progress = play(fresh(), 'bright', 'type', false, at(0), {}, {
      choice: 'Brite ', analysis: { tags: ['vowel-team'], soundsRight: true, confusion: { expected: 'igh', wrote: 'i_e', index: 2 }, message: '' },
    })
    progress = play(progress, 'night', 'listen', false, at(0, 1), {}, { choice: 'nite' })
    progress = play(progress, 'light', 'type', false, at(0, 2), {}, { choice: UNKNOWN_ANSWER })
    const [typed, picked, shrug] = progress.attempts
    expect(typed).toMatchObject({ word: 'bright', answer: 'Brite ', correct: false, mode: 'type', patternId: IGH, level: 'independent', tags: ['vowel-team'], wrote: 'i_e', at: at(0) })
    expect(picked.answer).toBeUndefined()
    expect(picked.level).toBe('recognition')
    expect(shrug).toMatchObject({ unknown: true, correct: false })
    expect(shrug.answer).toBeUndefined()
  })

  it('keeps the attempt log capped, dropping the oldest', () => {
    let progress = fresh()
    for (let index = 0; index < MAX_ATTEMPTS + 5; index += 1) progress = play(progress, 'bright', 'listen', true, at(0, index))
    expect(progress.attempts).toHaveLength(MAX_ATTEMPTS)
    expect(progress.attempts[0].at).toBe(at(0, 5))
  })

  it('reads a confusion off a wrong gap pick, and ignores slips outside the pattern', () => {
    const gap = play(fresh(), 'bright', 'gap', false, at(0), {}, { choice: 'brite' })
    expect(gap.skills[IGH].confusions).toEqual({ i_e: 1 })
    const elsewhere = play(fresh(), 'bright', 'type', false, at(0), {}, {
      choice: 'brigt', analysis: { tags: [], soundsRight: false, confusion: { expected: 't', wrote: 'gt', index: 3 }, message: '' },
    })
    expect(elsewhere.skills[IGH].confusions).toEqual({})
    expect(elsewhere.skills[IGH].misses).toBe(1)
  })

  it('credits a curriculum word to its pattern whichever trail it comes from, without calling it taught', () => {
    // friend is in a tier and in the curriculum; a tier entry says nothing about patterns.
    const tier = { word: 'friend', sentence: 'My friend.', chunks: ['fr', 'iend'], distractors: ['frend', 'freind'] }
    const typed = recordAnswer(fresh(), { ...tier, mode: 'type' }, true, { now: at(0) })
    expect(typed.skill).toEqual({ patternId: 'tricky-words-sounds', before: 'new', after: 'practicing' })
    expect(typed.progress.skills['tricky-words-sounds']).toMatchObject({ independent: 1, words: ['friend'], introduced: 0 })
    expect(typed.progress.attempts[0].patternId).toBe('tricky-words-sounds')
    // The curriculum's alignment still places a confusion: ee for the ie.
    const missed = recordAnswer(fresh(), { ...tier, mode: 'type' }, false, {
      now: at(0), choice: 'freend', analysis: { tags: [], soundsRight: true, confusion: { expected: 'ie', wrote: 'ee', index: 2 }, message: '' },
    })
    expect(missed.progress.skills['tricky-words-sounds'].confusions).toEqual({ ee: 1 })
  })

  it('credits a list word tagged with a pattern but carrying no graphemes', () => {
    const tagged = { word: 'frighten', sentence: 'Do not frighten the cat.', chunks: ['fright', 'en'], patternId: IGH, familyId: 'long-i', custom: true }
    const typed = recordAnswer(fresh(), { ...tagged, mode: 'type' }, true, { now: at(0) })
    expect(typed.progress.skills[IGH]).toMatchObject({ independent: 1, words: ['frighten'], transfer: 0, introduced: 0 })
    expect(typed.evidence).toMatchObject({ independent: true, transfer: false })
    // A slip at the igh is a confusion about the pattern; one elsewhere is not.
    const atPattern = recordAnswer(fresh(), { ...tagged, mode: 'type' }, false, {
      now: at(0), choice: 'friten', analysis: { tags: [], soundsRight: false, confusion: { expected: 'igh', wrote: 'i', index: 2 }, message: '' },
    })
    expect(atPattern.progress.skills[IGH].confusions).toEqual({ i: 1 })
    const elsewhere = recordAnswer(fresh(), { ...tagged, mode: 'type' }, false, {
      now: at(0), choice: 'frightin', analysis: { tags: [], soundsRight: false, confusion: { expected: 'e', wrote: 'i', index: 4 }, message: '' },
    })
    expect(elsewhere.progress.skills[IGH].confusions).toEqual({})
    expect(elsewhere.progress.skills[IGH].misses).toBe(1)
  })

  it('never counts a curriculum transfer word as transfer unless the quest flagged it', () => {
    // birthday is held back as a transfer word for ay, and also sits in a tier.
    const result = recordAnswer(fresh(), { word: 'birthday', sentence: 'Happy birthday.', mode: 'type' }, true, { now: at(0) })
    expect(result.progress.skills['long-a-ay']).toMatchObject({ independent: 1, transfer: 0, transferWords: [] })
    expect(result.evidence.transfer).toBe(false)
  })

  it('does not earn delayed evidence from two sessions on the same local evening', () => {
    const afterSchool = new Date(2024, 9, 4, 16, 50).getTime()
    const afterDinner = new Date(2024, 9, 4, 19, 30).getTime()
    const nextMorning = new Date(2024, 9, 5, 7, 30).getTime()
    let progress = play(fresh(), 'bright', 'boxes', true, afterSchool)
    const evening = answer(progress, 'bright', 'type', true, afterDinner)
    expect(evening.evidence.delayed).toBe(false)
    progress = evening.progress
    expect(progress.skills[IGH].days).toEqual([DAY0])
    const morning = answer(progress, 'bright', 'type', true, nextMorning)
    expect(morning.evidence.delayed).toBe(true)
    expect(morning.progress.skills[IGH].days).toEqual([DAY0, DAY0 + 1])
  })

  it('scores a sort once, as recognition for both patterns, without touching a word', () => {
    const item = {
      ...word('bright'),
      mode: 'sort',
      bins: [{ patternId: IGH, label: 'igh' }, { patternId: I_E, label: 'i_e' }],
      cards: ['bright', 'night', 'kite', 'time'].map((spelling) => ({ word: spelling, patternId: word(spelling).patternId, sentence: word(spelling).sentence })),
    }
    const start = fresh()
    const result = recordAnswer(start, item, true, { now: at(0), choice: '4 of 4' })
    expect(result.progress.mastered).toEqual({})
    expect(result.progress.skills[IGH].recognition).toBe(1)
    expect(result.progress.skills[I_E].recognition).toBe(1)
    expect(result.xpEarned).toBe(awardAnswer(start, 'bright', true, { mode: 'sort' }).xpEarned)
    expect(result.progress.attempts[0]).toMatchObject({ mode: 'sort', level: 'recognition', correct: true })
    const missed = recordAnswer(start, item, false, { now: at(0) })
    expect(missed.progress.mastered).toEqual({})
    expect(missed.progress.skills[IGH].misses).toBe(1)
    expect(missed.progress.skills[I_E]).toBeUndefined()
  })

  it('treats a missed transfer word as unfamiliar, not as a failure of the pattern', () => {
    const onStreak = { ...play(fresh(), 'bright', 'type', true, at(0)), streak: 4, bestStreak: 4 }
    const result = answer(onStreak, 'flight', 'type', false, at(0, 5), { transfer: true }, {
      choice: 'flite', analysis: { tags: [], soundsRight: true, confusion: { expected: 'igh', wrote: 'i_e', index: 2 }, message: '' },
    })
    const { progress } = result
    expect(progress.streak).toBe(4)
    expect(needsReview(progress, 'flight')).toBe(false)
    expect(progress.skills[IGH].misses).toBe(0)
    expect(progress.skills[IGH].confusions).toEqual({ i_e: 1 })
    expect(nextReview(progress, 'flight')).toBe(0)
    expect(masteryOf(progress, 'flight')).toBe('seen')
    expect(progress.attempts.at(-1).kind).toBe('transfer')
    // Now exposed: a later success is ordinary evidence and never transfer.
    const later = answer(progress, 'flight', 'type', true, at(2), { transfer: true })
    expect(later.evidence.transfer).toBe(false)
    expect(later.progress.skills[IGH].transfer).toBe(0)
  })

  it('makes a diagnostic miss free, but counts a diagnostic success as real evidence', () => {
    const onStreak = { ...fresh(), streak: 2, bestStreak: 2 }
    const missed = play(onStreak, 'night', 'type', false, at(0), { diagnostic: true }, {
      choice: 'nite', analysis: { tags: [], soundsRight: true, confusion: { expected: 'igh', wrote: 'i_e', index: 1 }, message: '' },
    })
    expect(missed.streak).toBe(2)
    expect(needsReview(missed, 'night')).toBe(false)
    expect(missed.skills[IGH]).toMatchObject({ misses: 1, confusions: { i_e: 1 }, diagnostic: 'missed', introduced: 0 })
    expect(nextReview(missed, 'night')).toBe(0)
    expect(missed.attempts[0]).toMatchObject({ kind: 'diagnostic', answer: 'nite' })

    const passed = play(onStreak, 'kite', 'type', true, at(0), { diagnostic: true })
    expect(passed.skills[I_E]).toMatchObject({ independent: 1, diagnostic: 'passed', introduced: 0 })
    expect(passed.streak).toBe(3)
    // Right in the check is evidence, but the word is not put on the schedule:
    // tomorrow's quest is not the check over again.
    expect(nextReview(passed, 'kite')).toBe(0)
    expect(passed.mastered.kite.reviewStep).toBeUndefined()
  })

  it('still takes a passed word back after an ordinary first-attempt miss', () => {
    let progress = play(fresh(), 'bright', 'type', true, at(0), { passOff: true })
    expect(masteryOf(progress, 'bright')).toBe('passed')
    progress = play(progress, 'bright', 'gap', false, at(1))
    expect(masteryOf(progress, 'bright')).not.toBe('passed')
    expect(needsReview(progress, 'bright')).toBe(true)
  })
})

/* ---------------------------------------------------------------- mission -- */

function lastShownGaps(items) {
  const lastShown = new Map()
  const gaps = []
  items.forEach((item, index) => {
    if (item.mode === 'type' && !item.review && !item.transfer && lastShown.has(item.word)) {
      gaps.push(index - lastShown.get(item.word))
    }
    const shown = item.mode === 'sort' ? item.cards.map((card) => card.word) : [item.word]
    for (const spelling of shown) lastShown.set(spelling, index)
  })
  return gaps
}

// A player who has been through `days` of missions, answering everything right.
function practiced(days, { families = FAMILIES, random = seeded(7) } = {}) {
  let progress = fresh()
  const pool = families.flatMap((entry) => entry.patterns.flatMap((pattern) => pattern.words))
  for (let day = 0; day < days; day += 1) {
    const { items } = buildMission(progress, { now: at(day), random, pool, families })
    items.forEach((item, index) => { progress = recordAnswer(progress, item, true, { now: at(day, index) }).progress })
  }
  return { progress, pool }
}

/* ------------------------------------------------- review regressions -- */

describe('regressions from review', () => {
  it('counts a word shown on a sort card as seen, so typing it later that day earns no delayed credit', () => {
    // rain met on day 0; on day 3 it is a card in a sort, then typed.
    let progress = teach(fresh(), 'rain', 'type', true, at(0))
    const sort = {
      ...word('cake'), mode: 'sort', taught: true,
      bins: [{ patternId: 'long-a-ai', label: 'ai' }, { patternId: 'long-a-a_e', label: 'a_e' }],
      cards: ['cake', 'make', 'rain', 'pain'].map((spelling) => ({ word: spelling, patternId: word(spelling).patternId, sentence: '' })),
    }
    progress = recordAnswer(progress, sort, true, { now: at(3) }).progress
    expect(progress.mastered.rain.lastSeen).toBe(at(3))
    // A card word never met stays unmet: seeing is not meeting.
    expect(progress.mastered.pain).toBeUndefined()
    const typed = answer(progress, 'rain', 'type', true, at(3, 5))
    expect(typed.evidence).toMatchObject({ independent: true, delayed: false })
  })

  it('stamps words shown on a discover card the same way, and nothing else', () => {
    const progress = teach(fresh(), 'bright', 'type', true, at(0))
    const shown = markShown(progress, ['bright', 'night'], at(2))
    expect(shown.mastered.bright).toEqual({ ...progress.mastered.bright, lastSeen: at(2) })
    expect(shown.mastered.night).toBeUndefined()
    expect(masteryOf(shown, 'bright')).toBe(masteryOf(progress, 'bright'))
    expect(answer(shown, 'bright', 'type', true, at(2, 1)).evidence.delayed).toBe(false)
    expect(markShown(progress, [], at(2))).toBe(progress)
  })

  it('introduces a pattern only through the quest\'s own focus work', () => {
    // A tier miss, then the same word as a review item: neither is teaching.
    let progress = recordAnswer(fresh(), { word: 'time', sentence: 'What time is it?', mode: 'listen' }, false, { now: at(0) }).progress
    progress = play(progress, 'time', 'type', true, at(1), { review: true })
    progress = play(progress, 'kite', 'type', true, at(1, 1), { review: true, spotCheck: true })
    expect(progress.skills[I_E].introduced).toBe(0)
    const forced = buildMission(progress, { now: at(1, 5), random: seeded(), families: FAMILIES, patternId: I_E })
    expect(forced.focus.isNew).toBe(true)
    expect(forced.items[0].intro).toBe(true)
    // Every focus item carries the flag; reviews and transfer probes never do.
    const { items } = buildMission(progress, { now: at(2), random: seeded(), pool: ALL, families: FAMILIES })
    expect(items.filter((item) => item.review).every((item) => !item.taught)).toBe(true)
    expect(items.filter((item) => !item.review && !item.transfer).every((item) => item.taught)).toBe(true)
    expect(recordAnswer(progress, items.find((item) => item.taught), true, { now: at(2) }).progress.skills[items.find((item) => item.taught).patternId].introduced).toBe(at(2))
  })

  it('lets a device with no speech clear its due words and keep meeting new patterns', () => {
    const loose = ['garden', 'pencil', 'rocket', 'basket', 'jacket', 'button', 'dragon', 'wagon']
      .map((spelling) => ({ word: spelling, sentence: `The ${spelling}.`, distractors: [`${spelling}z`, `${spelling}q`] }))
    let progress = fresh()
    loose.forEach((entry, index) => { progress = recordAnswer(progress, { ...entry, mode: 'memory' }, false, { now: at(0, index), choice: 'x' }).progress })
    const dues = []
    for (let day = 1; day <= 7; day += 1) {
      const mission = buildMission(progress, { now: at(day), random: seeded(day), pool: [...PATTERN_WORDS, ...loose], audio: false })
      dues.push(mission.dueCount)
      for (const item of mission.items) expect(['type', 'sort']).not.toContain(item.mode)
      mission.items.forEach((item, index) => { progress = recordAnswer(progress, item, true, { now: at(day, index + 1), choice: item.word }).progress })
    }
    expect(dues[0]).toBe(loose.length)
    expect(Math.min(...dues.slice(1))).toBeLessThan(loose.length)
    expect(dues[dues.length - 1]).toBeLessThan(loose.length)
    // More than the two the learning cap would otherwise allow.
    expect(Object.values(progress.skills).filter((skill) => skill.introduced).length).toBeGreaterThanOrEqual(3)
    // A correct memory answer on a review item stays cued evidence.
    expect(Object.values(progress.skills).every((skill) => skill.independent === 0)).toBe(true)
  })

  it('does not put words from the starting-point check on the review schedule', () => {
    let progress = fresh()
    for (const [index, spelling] of ['bright', 'kite', 'rain', 'cake'].entries()) {
      progress = play(progress, spelling, 'type', true, at(0, index), { diagnostic: true })
    }
    expect(dueWords(progress, ALL, { now: at(1) })).toEqual([])
    const { items, focus } = buildMission(progress, { now: at(1), random: seeded(), pool: ALL, families: FAMILIES })
    expect(focus).not.toBeNull()
    expect(items.some((item) => item.review)).toBe(false)
    expect(progress.skills[IGH].independent).toBe(1)
  })

  it('keeps a written-test tick from rescheduling a word whose pattern is retained', () => {
    const { progress } = retainIgh()
    const ticked = recordWritten(progress, 'night', true, { now: at(4) })
    expect(ticked.mastered.night).toMatchObject({ reviewDue: 0, passedOff: at(4) })
    // A curriculum word of the retained pattern, never on the schedule.
    const tight = recordWritten(progress, 'tight', true, { now: at(4) })
    expect(tight.mastered.tight).toMatchObject({ reviewDue: 0, reviewRetired: at(4) })
    // Crossed out: the short way back, like any miss.
    const crossed = recordWritten(progress, 'night', false, { now: at(4) })
    expect(crossed.mastered.night).toMatchObject({ reviewStep: 0, reviewDue: midnight(5), reviewRetired: 0 })
    // A word outside the curriculum keeps the ordinary ladder.
    expect(recordWritten(progress, 'garden', true, { now: at(4) }).mastered.garden.reviewDue).toBe(midnight(5))
  })

  it('leaves "I don\'t know" out of recent misspellings, and logs a gap pick', () => {
    let progress = play(fresh(), 'bright', 'type', false, at(0), {}, { choice: UNKNOWN_ANSWER })
    progress = play(progress, 'night', 'gap', false, at(0, 1), {}, { choice: 'nite' })
    const { recentMisspellings } = reportSummary(progress, { now: at(1), families: FAMILIES })
    expect(recentMisspellings.map((entry) => entry.word)).toEqual(['night'])
    expect(recentMisspellings[0]).toMatchObject({ answer: 'nite', mode: 'gap' })
  })
})

/* ------------------------------------------------- retained patterns -- */

// bright, night and sight are igh words in the real curriculum as well as the
// fixture; frighten is a parent's list word tagged igh, outside the curriculum.
const frighten = { word: 'frighten', sentence: 'Do not frighten the cat.', chunks: ['fright', 'en'], patternId: IGH, familyId: 'long-i', custom: true }

// igh typed on two days with one delayed success: retained at bright on day 1.
function retainIgh() {
  let progress = fresh()
  progress = teach(progress, 'bright', 'type', true, at(0))
  progress = teach(progress, 'night', 'type', true, at(0, 1))
  progress = teach(progress, 'sight', 'type', true, at(0, 2))
  progress = recordAnswer(progress, { ...frighten, mode: 'type' }, true, { now: at(0, 3) }).progress
  const crossing = answer(progress, 'bright', 'type', true, at(1))
  return crossing
}

describe('a retained pattern', () => {
  it('takes its curriculum words off the schedule the moment it is retained', () => {
    const crossing = retainIgh()
    const { progress } = crossing
    expect(crossing.skill).toMatchObject({ before: 'practicing', after: 'retained' })
    expect(crossing.nextDue).toBe(0)
    expect(progress.skills[IGH].retainedAt).toBe(at(1))
    for (const spelling of ['bright', 'night', 'sight']) {
      expect(progress.mastered[spelling], spelling).toMatchObject({ reviewDue: 0, reviewRetired: at(1) })
    }
    // The parent's own word keeps its schedule.
    expect(progress.mastered.frighten.reviewDue).toBeGreaterThan(0)
    const pool = [...['bright', 'night', 'sight'].map(word), frighten]
    expect(dueWords(progress, pool, { now: at(60) }).map((entry) => entry.word)).toEqual(['frighten'])
    expect(reportSummary(progress, { now: at(60), families: FAMILIES }).dueCount).toBe(1)
  })

  it('does not schedule a word of the pattern met for the first time afterwards', () => {
    const { progress } = retainIgh()
    // tight is a curriculum igh word, met here in a tier trail.
    const tight = recordAnswer(progress, { word: 'tight', sentence: 'A tight knot.', mode: 'type' }, true, { now: at(3) })
    expect(tight.progress.mastered.tight).toMatchObject({ reviewDue: 0, reviewRetired: at(3) })
    expect(tight.nextDue).toBe(0)
  })

  it('brings a word missed afterwards back on the short ladder: next day, a week, retired', () => {
    let { progress } = retainIgh()
    progress = play(progress, 'night', 'listen', false, at(5))
    expect(progress.mastered.night).toMatchObject({ reviewStep: 0, reviewDue: midnight(6), reviewRetired: 0 })
    // Typed right again the same day, it has not been rechecked yet.
    expect(play(progress, 'night', 'type', true, at(5, 30)).mastered.night.reviewDue).toBe(midnight(6))
    progress = play(progress, 'night', 'type', true, at(6))
    expect(progress.mastered.night).toMatchObject({ reviewDue: midnight(6 + RETURN_INTERVALS[1]), reviewRetired: 0 })
    progress = play(progress, 'night', 'type', true, at(6 + RETURN_INTERVALS[1]))
    expect(progress.mastered.night).toMatchObject({ reviewDue: 0, reviewRetired: at(6 + RETURN_INTERVALS[1]) })
    // The others stayed off throughout.
    expect(progress.mastered.bright.reviewDue).toBe(0)
  })

  it('restarts the short ladder on a miss anywhere along it', () => {
    let { progress } = retainIgh()
    progress = play(progress, 'night', 'listen', false, at(5))
    progress = play(progress, 'night', 'type', true, at(6))
    progress = play(progress, 'night', 'type', false, at(13))
    expect(progress.mastered.night).toMatchObject({ reviewStep: 0, reviewDue: midnight(14), reviewRetired: 0 })
    progress = play(progress, 'night', 'type', true, at(14))
    expect(progress.mastered.night.reviewDue).toBe(midnight(14 + RETURN_INTERVALS[1]))
  })

  it('keeps the full ladder for a list word tagged with the retained pattern', () => {
    let { progress } = retainIgh()
    const listItem = { ...frighten, mode: 'type' }
    progress = recordAnswer(progress, listItem, false, { now: at(5) }).progress
    progress = recordAnswer(progress, listItem, true, { now: at(6) }).progress
    expect(progress.mastered.frighten).toMatchObject({ reviewStep: 1, reviewDue: midnight(7) })
    progress = recordAnswer(progress, listItem, true, { now: at(7) }).progress
    expect(progress.mastered.frighten).toMatchObject({ reviewStep: 2, reviewDue: midnight(7 + REVIEW_INTERVALS[1]) })
  })

  it('is spot-checked FIRST_SPOT_CHECK_DAYS after it is retained, with a met taught word, least recently seen first', () => {
    let { progress } = retainIgh()
    // night was seen longest ago (bright was typed again on day 1). flight is a
    // transfer word: even met and seen longer ago still, it is never a spot check.
    progress = play(progress, 'flight', 'type', true, at(-1))
    const opts = { random: seeded(), pool: ALL, families: FAMILIES }
    const early = buildMission(progress, { ...opts, now: at(FIRST_SPOT_CHECK_DAYS) })
    expect(early.items.some((item) => item.spotCheck)).toBe(false)
    const { items } = buildMission(progress, { ...opts, now: at(1 + FIRST_SPOT_CHECK_DAYS) })
    const checks = items.filter((item) => item.spotCheck)
    expect(checks).toHaveLength(1)
    expect(checks[0]).toMatchObject({ word: 'night', mode: 'type', review: true, patternId: IGH })
    // No speech, no spot check: it has to be typed from sound.
    expect(buildMission(progress, { ...opts, now: at(1 + FIRST_SPOT_CHECK_DAYS), audio: false }).items.some((item) => item.spotCheck)).toBe(false)
  })

  it('gives overdue scheduled words the review slots first', () => {
    let { progress } = retainIgh()
    const loose = ['garden', 'pencil', 'rocket', 'basket', 'jacket'].map((spelling) => ({ word: spelling, sentence: `The ${spelling}.` }))
    loose.slice(0, 2).forEach((entry, index) => { progress = recordAnswer(progress, { ...entry, mode: 'type' }, true, { now: at(30, index) }).progress })
    const pool = [...ALL, ...loose]
    const roomy = buildMission(progress, { now: at(31), random: seeded(), pool, families: FAMILIES })
    expect(roomy.items.filter((item) => item.review).map((item) => Boolean(item.spotCheck))).toEqual([false, false, true])
    // With the review block already full of due words, the check waits.
    loose.slice(2).forEach((entry, index) => { progress = recordAnswer(progress, { ...entry, mode: 'type' }, true, { now: at(30, 5 + index) }).progress })
    const full = buildMission(progress, { now: at(31), random: seeded(), pool, families: FAMILIES })
    expect(full.items.some((item) => item.spotCheck)).toBe(false)
  })

  it('counts a correct spot check as delayed evidence, and then waits SPOT_CHECK_DAYS', () => {
    const { progress } = retainIgh()
    const check = { ...word('sight'), mode: 'type', review: true, spotCheck: true }
    const right = recordAnswer(progress, check, true, { now: at(31) })
    expect(right.evidence).toMatchObject({ independent: true, delayed: true })
    expect(right.progress.skills[IGH].checkedAt).toBe(at(31))
    expect(right.progress.mastered.sight.reviewDue).toBe(0)
    expect(right.progress.attempts.at(-1).kind).toBe('check')
    const opts = { random: seeded(), pool: ALL, families: FAMILIES }
    expect(buildMission(right.progress, { ...opts, now: at(31 + FIRST_SPOT_CHECK_DAYS) }).items.some((item) => item.spotCheck)).toBe(false)
    expect(buildMission(right.progress, { ...opts, now: at(30 + SPOT_CHECK_DAYS) }).items.some((item) => item.spotCheck)).toBe(false)
    expect(buildMission(right.progress, { ...opts, now: at(31 + SPOT_CHECK_DAYS) }).items.some((item) => item.spotCheck)).toBe(true)
  })

  it('puts a missed spot check word back on the schedule and the pattern back in focus', () => {
    const { progress } = retainIgh()
    const opts = { random: seeded(), pool: ALL, families: FAMILIES }
    expect(buildMission(progress, { ...opts, now: at(31) }).focus.patternId).not.toBe(IGH)
    const check = { ...word('sight'), mode: 'type', review: true, spotCheck: true }
    const missed = recordAnswer(progress, check, false, { now: at(31), choice: 'site' })
    expect(missed.progress.mastered.sight).toMatchObject({ reviewStep: 0, reviewDue: midnight(32), reviewRetired: 0 })
    expect(missed.progress.skills[IGH].misses).toBe(progress.skills[IGH].misses + 1)
    expect(skillState(missed.progress, IGH)).toBe('retained')
    expect(buildMission(missed.progress, { ...opts, now: at(32) }).focus).toEqual({ patternId: IGH, familyId: 'long-i', isNew: false })
  })
})

describe('daily mission', () => {
  it('opens a fresh player on the first pattern, with its discover card', () => {
    const { items, focus, dueCount } = buildMission(fresh(), { now: at(0), random: seeded(), families: FAMILIES })
    expect(focus).toEqual({ patternId: IGH, familyId: 'long-i', isNew: true })
    expect(dueCount).toBe(0)
    expect(items.length).toBeGreaterThanOrEqual(10)
    expect(items.length).toBeLessThanOrEqual(12)
    expect(items[0].intro).toBe(true)
    expect(items.filter((item) => item.intro)).toHaveLength(1)
    expect(items.every((item) => item.patternId && item.familyId)).toBe(true)
    // Supported first, typing last, three teach words typed.
    expect(['boxes', 'spot']).toContain(items[0].mode)
    expect(items.filter((item) => item.mode === 'type')).toHaveLength(3)
    expect(items.some((item) => item.transfer || item.review)).toBe(false)
  })

  it('meets each never-met teach word once, on its first appearance', () => {
    const { items } = buildMission(fresh(), { now: at(0), random: seeded(3), families: FAMILIES })
    const seen = new Set()
    for (const item of items) {
      if (item.mode === 'sort') continue
      expect(Boolean(item.meet)).toBe(!seen.has(item.word))
      seen.add(item.word)
    }
  })

  it('keeps every typing item at least two places after its word was on screen', () => {
    for (let seed = 1; seed <= 12; seed += 1) {
      for (const days of [0, 1, 3, 6]) {
        const { progress, pool } = practiced(days, { random: seeded(seed) })
        const { items } = buildMission(progress, { now: at(days), random: seeded(seed + 100), pool, families: FAMILIES })
        for (const gap of lastShownGaps(items)) expect(gap).toBeGreaterThanOrEqual(MIN_TYPE_GAP)
      }
    }
  })

  it('puts due words first, typed and flagged as review, most overdue first', () => {
    let progress = play(fresh(), 'rain', 'type', true, at(0))
    progress = play(progress, 'cake', 'type', true, at(1))
    progress = play(progress, 'mail', 'type', true, at(2))
    progress = play(progress, 'name', 'type', true, at(2, 1))
    const pool = ALL
    const { items, dueCount } = buildMission(progress, { now: at(5), random: seeded(), pool, families: FAMILIES })
    expect(dueCount).toBe(4)
    const review = items.slice(0, MISSION_REVIEW)
    expect(review.map((item) => item.word)).toEqual(['rain', 'cake', 'mail'])
    expect(review.every((item) => item.review && item.mode === 'type' && !item.meet)).toBe(true)
    expect(items.slice(MISSION_REVIEW).some((item) => item.review)).toBe(false)
    expect(items.length).toBeLessThanOrEqual(12)
  })

  it('never asks a mode a word cannot support, and drops typing and sorting without audio', () => {
    for (const audio of [true, false]) {
      for (const days of [0, 2, 5]) {
        const { progress, pool } = practiced(days)
        const { items } = buildMission(progress, { now: at(days), random: seeded(days + 1), pool, families: WITH_SUFFIX.concat(FAMILIES.slice(1)), audio })
        for (const item of items) expect(supportedModes(item, { audio }), `${item.word} as ${item.mode}`).toContain(item.mode)
        if (!audio) expect(items.some((item) => item.mode === 'type' || item.mode === 'sort' || item.transfer)).toBe(false)
      }
    }
  })

  it('compares the focus pattern with another spelling from the same family', () => {
    const { items } = buildMission(fresh(), { now: at(0), random: seeded(2), families: FAMILIES })
    const sort = items.find((item) => item.mode === 'sort')
    expect(sort).toBeTruthy()
    expect(sort.bins.map((bin) => bin.patternId).sort()).toEqual([I_E, IGH])
    expect(sort.cards.length).toBeGreaterThanOrEqual(4)
    expect(sort.cards.length).toBeLessThanOrEqual(6)
    expect(sort.cards.every((card) => !word(card.word).transfer)).toBe(true)
    expect(supportedModes(sort)).toContain('sort')
  })

  it('builds suffix words from base and suffix instead of sound boxes', () => {
    const { items, focus } = buildMission(fresh(), { now: at(0), random: seeded(), families: WITH_SUFFIX })
    expect(focus.familyId).toBe('double')
    expect(items.some((item) => item.mode === 'boxes')).toBe(false)
    expect(items.filter((item) => item.mode === 'build').length).toBeGreaterThan(0)
    // A family with one pattern has nothing to sort against.
    expect(items.some((item) => item.mode === 'sort')).toBe(false)
  })

  it('gives a pattern already at practicing fewer scaffolds and more typing', () => {
    const single = [{ ...LONG_I, patterns: [LONG_I.patterns[0]] }]
    const learning = buildMission(fresh(), { now: at(0), random: seeded(), families: single }).items
    // Introduced and typed right once, with nothing going wrong since.
    let progress = teach(fresh(), 'bright', 'boxes', true, at(0))
    progress = teach(progress, 'bright', 'type', true, at(0, 5))
    expect(skillState(progress, IGH)).toBe('practicing')
    const { items, focus } = buildMission(progress, { now: at(1), random: seeded(), families: single })
    expect(focus).toEqual({ patternId: IGH, familyId: 'long-i', isNew: false })
    const typed = (list) => list.filter((item) => item.mode === 'type').length
    const scaffolds = (list) => list.length - typed(list)
    expect(typed(items)).toBeGreaterThan(typed(learning))
    expect(scaffolds(items)).toBeLessThan(scaffolds(learning))
    expect(scaffolds(items)).toBeLessThanOrEqual(typed(items))
  })

  it('introduces new patterns in curriculum order, but not while two sit in learning', () => {
    let progress = teach(fresh(), 'bright', 'boxes', true, at(0))
    expect(skillState(progress, IGH)).toBe('learning')
    // One pattern in learning: room for the next one.
    expect(buildMission(progress, { now: at(0, 10), random: seeded(), families: FAMILIES }).focus)
      .toEqual({ patternId: I_E, familyId: 'long-i', isNew: true })
    progress = teach(progress, 'kite', 'boxes', true, at(0, 11))
    const { focus } = buildMission(progress, { now: at(0, 20), random: seeded(), families: FAMILIES })
    expect([IGH, I_E]).toContain(focus.patternId)
    expect(focus.isNew).toBe(false)
  })

  it('holds back new patterns while the review backlog is large', () => {
    let progress = fresh()
    const spellings = ['bright', 'night', 'light', 'might', 'sight', 'fight', 'kite', 'time', 'line'].slice(0, DUE_BACKLOG + 1)
    spellings.forEach((spelling, index) => { progress = teach(progress, spelling, 'type', true, at(0, index)) })
    const single = { now: at(1), random: seeded(), pool: ALL }
    const held = buildMission(progress, { ...single, families: FAMILIES })
    expect(held.dueCount).toBe(DUE_BACKLOG + 1)
    expect(held.focus.isNew).toBe(false)
    const lighter = buildMission(progress, { ...single, pool: ALL.filter((entry) => entry.word !== spellings[0]), families: FAMILIES })
    expect(lighter.focus).toEqual({ patternId: 'long-a-ai', familyId: 'long-a', isNew: true })
  })

  it('gives review more of the session as the backlog grows, without running long', () => {
    expect(reviewSlots(0)).toBe(MISSION_REVIEW)
    expect(reviewSlots(DUE_BACKLOG)).toBe(MISSION_REVIEW)
    expect(reviewSlots(DUE_BACKLOG + 1)).toBe(MISSION_REVIEW + 1)
    expect(reviewSlots(DUE_BACKLOG + 4)).toBe(MISSION_REVIEW + 2)
    expect(reviewSlots(500)).toBe(MISSION_REVIEW_MAX)

    let progress = fresh()
    const spellings = ['bright', 'night', 'light', 'might', 'kite', 'time', 'line', 'mine', 'rain', 'pain', 'wait', 'mail', 'cake', 'make']
    spellings.forEach((spelling, index) => { progress = teach(progress, spelling, 'type', true, at(0, index)) })
    for (let seed = 1; seed <= 8; seed += 1) {
      const { items, dueCount, focus } = buildMission(progress, { now: at(1), random: seeded(seed), pool: ALL, families: FAMILIES })
      expect(dueCount).toBe(spellings.length)
      expect(items.filter((item) => item.review)).toHaveLength(MISSION_REVIEW_MAX)
      expect(items.length).toBeLessThanOrEqual(MISSION_SIZE)
      // The focus pattern still gets a scaffold and a typed word or more.
      expect(focus).toBeTruthy()
      const block = items.filter((item) => !item.review && !item.transfer)
      expect(block.length).toBeGreaterThanOrEqual(3)
      expect(block.some((item) => item.mode === 'type')).toBe(true)
    }
  })

  describe('over the backlog limit', () => {
    // Words outside every pattern, so they load the schedule without putting
    // any pattern in progress.
    const loose = ['garden', 'pencil', 'rocket', 'basket', 'jacket', 'button', 'dragon'].slice(0, DUE_BACKLOG + 1)
      .map((spelling) => ({ word: spelling, sentence: `The ${spelling} is here.` }))
    const backlog = (progress) => loose.reduce((next, entry, index) => recordAnswer(next, { ...entry, mode: 'type' }, true, { now: at(0, index) }).progress, progress)

    it('is review only when nothing is in progress', () => {
      const { items, focus, dueCount } = buildMission(backlog(fresh()), { now: at(1), random: seeded(), pool: [...ALL, ...loose], families: FAMILIES })
      expect(dueCount).toBe(loose.length)
      expect(focus).toBeNull()
      expect(items.map((item) => item.word).sort()).toEqual(loose.map((entry) => entry.word).sort())
      expect(items.every((item) => item.review)).toBe(true)
      // Just under the limit, the next pattern is introduced as usual.
      const lighter = buildMission(backlog(fresh()), { now: at(1), random: seeded(), pool: [...ALL, ...loose.slice(1)], families: FAMILIES })
      expect(lighter.focus).toEqual({ patternId: IGH, familyId: 'long-i', isNew: true })
    })

    it('keeps teaching a pattern already in progress alongside the reviews', () => {
      const progress = teach(backlog(fresh()), 'bright', 'boxes', true, at(0, 30))
      const { items, focus } = buildMission(progress, { now: at(1), random: seeded(), pool: [...ALL, ...loose], families: FAMILIES })
      expect(focus).toEqual({ patternId: IGH, familyId: 'long-i', isNew: false })
      expect(items.some((item) => item.review)).toBe(true)
      expect(items.some((item) => !item.review)).toBe(true)
    })

    it('does not introduce a pattern even when it is flagged as going badly', () => {
      // The starting-point check missed ai, which would normally come first.
      const checked = play(fresh(), 'rain', 'type', false, at(0, 40), { diagnostic: true })
      expect(buildMission(checked, { now: at(1), random: seeded(), pool: ALL, families: FAMILIES }).focus.patternId).toBe('long-a-ai')
      const { focus } = buildMission(backlog(checked), { now: at(1), random: seeded(), pool: [...ALL, ...loose], families: FAMILIES })
      expect(focus).toBeNull()
    })

    it('still lets the child pick a new pattern on the map', () => {
      const { focus, items } = buildMission(backlog(fresh()), {
        now: at(1), random: seeded(), pool: [...ALL, ...loose], families: FAMILIES, patternId: 'long-a-ai',
      })
      expect(focus).toEqual({ patternId: 'long-a-ai', familyId: 'long-a', isNew: true })
      expect(items.some((item) => item.review)).toBe(false)
    })
  })

  it('goes back to a pattern that is going badly before anything new', () => {
    let progress = play(fresh(), 'bright', 'type', true, at(0))
    progress = play(progress, 'night', 'type', true, at(0, 1))
    progress = play(progress, 'light', 'type', false, at(0, 2), {}, { choice: 'lite' })
    expect(skillState(progress, IGH)).toBe('practicing')
    expect(buildMission(progress, { now: at(1), random: seeded(), families: FAMILIES }).focus.patternId).toBe(IGH)
  })

  it('treats a diagnostic miss as a reason to teach, and a diagnostic pass as a reason to wait', () => {
    let progress = play(fresh(), 'bright', 'type', true, at(0), { diagnostic: true })
    progress = play(progress, 'rain', 'type', false, at(0, 1), { diagnostic: true })
    const missed = buildMission(progress, { now: at(1), random: seeded(), families: FAMILIES })
    expect(missed.focus).toEqual({ patternId: 'long-a-ai', familyId: 'long-a', isNew: true })
    expect(missed.items[0].intro).toBe(true)
    // With the miss out of the way, the passed pattern still waits behind fresh ones.
    const onlyPass = play(fresh(), 'bright', 'type', true, at(0), { diagnostic: true })
    expect(buildMission(onlyPass, { now: at(1), random: seeded(), families: FAMILIES }).focus.patternId).toBe(I_E)
  })

  it('ends with at most one transfer word, only once the pattern has been typed enough', () => {
    let progress = fresh()
    for (const [index, spelling] of ['bright', 'night', 'light'].slice(0, TRANSFER_READY_AT - 1).entries()) {
      progress = play(progress, spelling, 'type', true, at(0, index))
    }
    const single = [{ ...LONG_I, patterns: [LONG_I.patterns[0]] }]
    expect(buildMission(progress, { now: at(1), random: seeded(), families: single }).items.some((item) => item.transfer)).toBe(false)
    progress = play(progress, 'light', 'type', true, at(0, 5))
    for (let seed = 1; seed <= 6; seed += 1) {
      const { items } = buildMission(progress, { now: at(1), random: seeded(seed), families: single, pool: ALL })
      const transfers = items.filter((item) => item.transfer)
      expect(transfers).toHaveLength(1)
      expect(items.at(-1).transfer).toBe(true)
      expect(items.at(-1).mode).toBe('type')
      expect(items.at(-1).meet).toBeUndefined()
      // Never taught, never on screen before it is asked.
      const probe = transfers[0].word
      expect(word(probe).transfer).toBe(true)
      expect(items.slice(0, -1).some((item) => item.word === probe || item.cards?.some((card) => card.word === probe))).toBe(false)
    }
    // No probe without audio: shown on screen it would be copying.
    expect(buildMission(progress, { now: at(1), random: seeded(), families: single, audio: false }).items.some((item) => item.transfer)).toBe(false)
  })

  it('marks only its own probe, and a transfer word back for review is not one', () => {
    let progress = fresh()
    for (const [index, spelling] of ['bright', 'night', 'light'].entries()) progress = play(progress, spelling, 'type', true, at(0, index))
    const single = [{ ...LONG_I, patterns: [LONG_I.patterns[0]] }]
    const { items } = buildMission(progress, { now: at(1), random: seeded(), families: single, pool: ALL })
    expect(items.filter((item) => item.probe)).toEqual([items.at(-1)])
    // Asked and spelled: its first success schedules it for tomorrow, when it
    // comes back as an ordinary review word.
    progress = play(progress, items.at(-1).word, 'type', true, at(1, 30), items.at(-1))
    // Only its own word in the pool, so the words typed on day 0 do not take the review slots.
    const again = buildMission(progress, { now: at(2, 30), random: seeded(), families: single, pool: [word(items.at(-1).word)] })
    const back = again.items.find((item) => item.word === items.at(-1).word)
    expect(back).toMatchObject({ review: true, transfer: true })
    expect(back.probe).toBeUndefined()
  })

  it('never offers a transfer word that has already been asked', () => {
    let progress = fresh()
    for (const [index, spelling] of ['bright', 'night', 'light'].entries()) progress = play(progress, spelling, 'type', true, at(0, index))
    progress = play(progress, 'flight', 'type', true, at(0, 5), { transfer: true })
    progress = play(progress, 'slight', 'type', false, at(0, 6), { transfer: true })
    const single = [{ ...LONG_I, patterns: [LONG_I.patterns[0]] }]
    expect(buildMission(progress, { now: at(1), random: seeded(), families: single }).items.some((item) => item.transfer)).toBe(false)
  })

  it('is a review-only session when there is no pattern left to work on', () => {
    const friend = { word: 'friend', sentence: 'My friend.', mode: 'type' }
    let progress = recordAnswer(fresh(), friend, true, { now: at(0) }).progress
    progress = recordAnswer(progress, friend, false, { now: at(1) }).progress
    const { items, focus } = buildMission(progress, { now: at(3), random: seeded(), families: [], pool: [{ word: 'friend', sentence: 'My friend.' }] })
    expect(focus).toBeNull()
    expect(items).toEqual([expect.objectContaining({ word: 'friend', mode: 'type', review: true })])
  })

  it('focuses on a pattern picked from the map, without the review block', () => {
    // Two words due, and a miss on a_e, so the picker would go back to a_e.
    let progress = teach(fresh(), 'rain', 'type', true, at(0))
    progress = teach(progress, 'cake', 'type', false, at(0, 1), {}, { choice: 'caik' })
    const chosen = buildMission(progress, { now: at(2), random: seeded(), pool: ALL, families: FAMILIES })
    expect(chosen.focus.patternId).toBe('long-a-a_e')
    expect(chosen.items.some((item) => item.review)).toBe(true)

    const { items, focus, dueCount } = buildMission(progress, {
      now: at(2), random: seeded(), pool: ALL, families: FAMILIES, patternId: 'long-a-ai',
    })
    expect(focus).toEqual({ patternId: 'long-a-ai', familyId: 'long-a', isNew: false })
    expect(dueCount).toBe(chosen.dueCount)
    expect(items.some((item) => item.review)).toBe(false)
    expect(items.length).toBeGreaterThanOrEqual(6)
    expect(items.every((item) => item.patternId === 'long-a-ai')).toBe(true)
    for (const gap of lastShownGaps(items)) expect(gap).toBeGreaterThanOrEqual(MIN_TYPE_GAP)

    // A pattern never introduced opens on its discover card, even out of order.
    const fresher = buildMission(fresh(), { now: at(0), random: seeded(), families: FAMILIES, patternId: 'long-a-a_e' })
    expect(fresher.focus).toEqual({ patternId: 'long-a-a_e', familyId: 'long-a', isNew: true })
    expect(fresher.items[0].intro).toBe(true)

    // An id that is not in the curriculum falls back to the usual choice.
    const unknown = buildMission(fresh(), { now: at(0), random: seeded(), families: FAMILIES, patternId: 'no-such-pattern' })
    expect(unknown.focus.patternId).toBe(IGH)
  })

  it('builds the same mission from the same inputs', () => {
    const { progress, pool } = practiced(2)
    const one = buildMission(progress, { now: at(2), random: seeded(9), pool, families: FAMILIES })
    const two = buildMission(progress, { now: at(2), random: seeded(9), pool, families: FAMILIES })
    expect(one).toEqual(two)
  })
})

/* ------------------------------------------------------------- diagnostic -- */

describe('starting-point check', () => {
  it('types one untaught word per family per pass, rotating through the patterns', () => {
    const items = buildDiagnostic(fresh(), { random: seeded(), families: [...FAMILIES, DOUBLE] })
    expect(items.length).toBeGreaterThanOrEqual(10)
    expect(items.length).toBeLessThanOrEqual(DIAGNOSTIC_SIZE)
    expect(items.every((item) => item.mode === 'type' && item.diagnostic && !item.meet)).toBe(true)
    expect(items.some((item) => item.transfer)).toBe(false)
    expect(new Set(items.map((item) => item.word)).size).toBe(items.length)
    // The first pass visits each family once.
    expect(items.slice(0, 3).map((item) => item.familyId)).toEqual(['long-i', 'long-a', 'double'])
    // Both patterns of a two-pattern family get checked.
    const longI = new Set(items.filter((item) => item.familyId === 'long-i').map((item) => item.patternId))
    expect(longI).toEqual(new Set([IGH, I_E]))
  })

  it('skips words already met, and needs speech', () => {
    const progress = play(fresh(), 'bright', 'boxes', true, at(0))
    const items = buildDiagnostic(progress, { random: seeded(), families: FAMILIES })
    expect(items.some((item) => item.word === 'bright')).toBe(false)
    expect(buildDiagnostic(progress, { families: FAMILIES, audio: false })).toEqual([])
  })

  it('remembers that it has been done', () => {
    expect(needsDiagnostic(fresh())).toBe(true)
    const done = finishDiagnostic(fresh(), { now: at(0) })
    expect(done.diagnosticAt).toBe(at(0))
    expect(needsDiagnostic(done)).toBe(false)
  })

  it('stops being offered once a quest has introduced a pattern, but not for tier history alone', () => {
    // Tier and list trails credit curriculum words to their patterns, but only
    // the quest's focus work introduces one: an upgrading player is still offered it.
    const tierOnly = play(fresh(), 'bright', 'type', true, at(0))
    expect(tierOnly.skills[IGH].introduced).toBe(0)
    expect(needsDiagnostic(tierOnly)).toBe(true)
    const underWay = teach(fresh(), 'bright', 'boxes', true, at(0))
    expect(needsDiagnostic(underWay)).toBe(false)
  })

  it('is finished by its last answer, not by the Finish button', () => {
    const items = buildDiagnostic(fresh(), { random: seeded(), families: FAMILIES })
    expect(finishesDiagnostic(items, items.length - 1)).toBe(true)
    expect(finishesDiagnostic(items, 0)).toBe(false)
    expect(finishesDiagnostic(items, items.length)).toBe(false)
    expect(finishesDiagnostic([{ word: 'x', mode: 'type' }], 0)).toBe(false)
    expect(finishesDiagnostic(null, 0)).toBe(false)
  })
})

/* ---------------------------------------------------------------- reading -- */

describe('reading the state back', () => {
  it('lays out every family and pattern with its state', () => {
    const progress = play(fresh(), 'bright', 'type', true, at(0))
    const overview = patternOverview(progress, { families: FAMILIES })
    expect(overview.map((entry) => entry.id)).toEqual(['long-i', 'long-a'])
    expect(overview[0].patterns.map((entry) => [entry.id, entry.state])).toEqual([[IGH, 'practicing'], [I_E, 'new']])
    expect(overview[0].patterns[0].evidence.independent).toBe(1)
  })

  it('summarises typed accuracy by week, delayed recall, confusions and recent misspellings', () => {
    let progress = fresh()
    // Week before last-7: two typed, one right.
    progress = play(progress, 'bright', 'type', true, at(0))
    progress = play(progress, 'night', 'type', false, at(0, 1), {}, { choice: 'nite', analysis: { tags: ['vowel'], soundsRight: true, confusion: { expected: 'igh', wrote: 'i_e', index: 1 }, message: '' } })
    // This week: bright typed on a later day (delayed, right), light missed.
    progress = play(progress, 'bright', 'type', true, at(9))
    progress = play(progress, 'night', 'type', false, at(9, 1), {}, { choice: 'nyte', analysis: { tags: ['vowel'], soundsRight: true, confusion: { expected: 'igh', wrote: 'y', index: 1 }, message: '' } })
    progress = play(progress, 'light', 'listen', true, at(9, 2))
    // Untaught words are reported apart from taught accuracy.
    progress = play(progress, 'kite', 'type', false, at(9, 3), { diagnostic: true }, { choice: 'kight' })
    const report = reportSummary(progress, { now: at(10), families: FAMILIES })
    // `words` is how many different words the answers were about.
    expect(report.typed.last7).toEqual({ correct: 1, total: 2, rate: 0.5, words: 2 })
    expect(report.typed.previous7).toEqual({ correct: 1, total: 2, rate: 0.5, words: 2 })
    expect(report.delayed).toEqual({ correct: 1, total: 2, rate: 0.5, words: 2 })
    expect(report.diagnostic).toEqual({ correct: 0, total: 1, rate: 0, words: 1 })
    expect(report.confusions.slice(0, 2)).toEqual([
      expect.objectContaining({ patternId: IGH, expected: 'igh', wrote: 'i_e', count: 1 }),
      expect.objectContaining({ patternId: IGH, expected: 'igh', wrote: 'y', count: 1 }),
    ])
    expect(report.recentMisspellings.map((entry) => [entry.word, entry.answer])).toEqual([['kite', 'kight'], ['night', 'nyte'], ['night', 'nite']])
    expect(report.recentMisspellings[1].tags).toEqual(['vowel'])
    // kite's starting-point miss is evidence too: i_e is in learning.
    expect(report.patterns).toEqual({ new: 2, learning: 1, practicing: 1, retained: 0, transfer: 0 })
    // night was missed yesterday; bright is next due in three days; kite's miss was free.
    expect(report.dueCount).toBe(1)
    expect(report).not.toHaveProperty('mastery')
  })

  it('defaults an older save and drops junk without losing real data', () => {
    expect(normalizeTutor({ xp: 3, mastered: { said: { right: 1, tries: 1 } } })).toMatchObject({
      xp: 3, skills: {}, attempts: [], diagnosticAt: 0, mastered: { said: { right: 1, tries: 1, reviewStep: 0, reviewDue: 0 } },
    })
    const restored = normalizeTutor({
      diagnosticAt: 'soon',
      mastered: { said: { tries: 1, reviewStep: 99, reviewDue: -4 }, junk: 7 },
      skills: {
        [IGH]: { independent: '3', words: ['bright', 4, 'bright'], days: [1, 'x'], confusions: { i_e: 2, y: 'lots' }, diagnostic: 'maybe' },
        broken: 'nope',
      },
      attempts: [{ word: 'bright', mode: 'type', at: at(0), correct: true, level: 'independent', answer: 'bright' }, { mode: 'type' }, null, 'x'],
    })
    expect(restored.diagnosticAt).toBe(0)
    expect(restored.mastered.said).toMatchObject({ reviewStep: REVIEW_INTERVALS.length, reviewDue: 0 })
    expect(restored.mastered.junk).toBeUndefined()
    expect(restored.skills.broken).toBeUndefined()
    expect(restored.skills[IGH]).toMatchObject({ independent: 3, words: ['bright'], days: [1], confusions: { i_e: 2 }, diagnostic: null, misses: 0 })
    expect(restored.attempts).toEqual([{ word: 'bright', mode: 'type', at: at(0), correct: true, level: 'independent', answer: 'bright' }])
    // Normalizing twice changes nothing.
    expect(normalizeTutor(restored)).toEqual(restored)
  })

  it('leaves review camp working the way it always has', () => {
    let progress = play(fresh(), 'bright', 'type', false, at(0))
    expect(needsReview(progress, 'bright')).toBe(true)
    for (let clean = 0; clean < REVIEW_CLEAR; clean += 1) progress = play(progress, 'bright', 'type', true, at(1, clean))
    expect(needsReview(progress, 'bright')).toBe(false)
  })
})
