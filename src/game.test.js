import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PROGRESS,
  LEVEL_REQUIREMENT_CAP,
  MAX_LEVEL,
  RECALL_MODES,
  RECALL_SHARE,
  REVIEW_CLEAR,
  REVIEW_RECALL_SHARE,
  ROUND_LENGTH,
  XP_CURVE_VERSION,
  awardAnswer,
  blankFor,
  canPassOff,
  capMode,
  markWritten,
  masteryOf,
  modeCeiling,
  blankSentence,
  buildRound,
  easierMode,
  finishSession,
  generateDecoys,
  levelFromXp,
  levelProgress,
  levelUpBonus,
  loadProgress,
  makeRetry,
  migrateXp,
  newProgress,
  normalizeProgress,
  needsReview,
  passedCount,
  passOffWords,
  planModes,
  resolveMode,
  reviewWords,
  saveProgress,
  settleLevelUps,
  supportedModes,
  totalXpForLevel,
  xpForLevelUp,
  xpIntoLevel,
  xpToNextLevel,
} from './game.js'
import {
  FAST_LANE_STEPS, MODES as MODES_FOR_PLANNER, PATTERN_MODES, RETURN_INTERVALS, REVIEW_INTERVALS, dayOf, isRetired, scheduleReturn,
  scheduleReview, startOfDay,
} from './game.js'
import { WORD_TIERS } from './words.js'

const ALL_WORDS = WORD_TIERS.flatMap((tier) => tier.words)

// Local wall-clock times in January 2026, so every day-boundary test means the
// same thing in whatever time zone the suite runs in. localTime(10) is local
// midnight at the start of 10 January.
const DAY_MS = 86_400_000
const localTime = (date, hours = 0, minutes = 0) => new Date(2026, 0, date, hours, minutes).getTime()
const DAY_ONE = Date.UTC(2026, 0, 1) / DAY_MS

describe('progress', () => {
  it('awards more than participation XP for a correct answer', () => {
    expect(awardAnswer(DEFAULT_PROGRESS, 'friend', true).xpEarned)
      .toBeGreaterThan(awardAnswer(DEFAULT_PROGRESS, 'friend', false).xpEarned)
  })

  it('reports the same XP it adds, so the UI cannot drift from the ledger', () => {
    const { progress, xpEarned } = awardAnswer({ ...DEFAULT_PROGRESS, streak: 3 }, 'friend', true)
    expect(progress.xp - DEFAULT_PROGRESS.xp).toBe(xpEarned)
  })

  it('resets a streak without erasing the best streak', () => {
    const next = awardAnswer({ ...DEFAULT_PROGRESS, streak: 4, bestStreak: 4 }, 'friend', false).progress
    expect(next.streak).toBe(0)
    expect(next.bestStreak).toBe(4)
  })

  it('records when a word was last missed, and in which mode', () => {
    const { progress } = awardAnswer(DEFAULT_PROGRESS, 'friend', false, { mode: 'type', now: 1000 })
    expect(progress.mastered.friend).toMatchObject({ tries: 1, right: 0, lastSeen: 1000, lastWrong: 1000 })
    expect(progress.mastered.friend.missedModes).toEqual({ type: 1 })
  })

  it('clears lastWrong tracking forward without mutating the previous entry', () => {
    const first = awardAnswer(DEFAULT_PROGRESS, 'friend', false, { mode: 'type', now: 1000 }).progress
    const second = awardAnswer(first, 'friend', true, { mode: 'listen', now: 2000 }).progress
    expect(second.mastered.friend).toMatchObject({ tries: 2, right: 1, lastWrong: 1000, lastSeen: 2000 })
    expect(first.mastered.friend.missedModes).toEqual({ type: 1 })
  })

  it('unlocks the first badge after a completed session', () => {
    expect(finishSession(DEFAULT_PROGRESS).badges).toContain('first-step')
  })

  it('never revokes a badge that was already discovered', () => {
    const earned = { ...DEFAULT_PROGRESS, badges: ['summit-star'] }
    expect(finishSession(earned).badges).toContain('summit-star')
  })

  it('starts at level 1 and reaches level 2 in two to four trails', () => {
    expect(levelFromXp(0)).toBe(1)
    // A default eight-word trail is worth roughly 105-155 XP.
    expect(levelFromXp(155 * 2)).toBe(1)
    expect(levelFromXp(155 * 4)).toBeGreaterThanOrEqual(2)
  })
})

describe('mastery ladder', () => {
  const words = [{ word: 'said' }, { word: 'they' }, { word: 'what' }]

  it('counts nothing on a fresh profile', () => {
    expect(passedCount(newProgress(), words)).toBe(0)
    expect(masteryOf(newProgress(), 'said')).toBe('new')
  })

  it('does not pass a word off for a multiple-choice answer', () => {
    const progress = awardAnswer(newProgress(), 'said', true, { mode: 'listen' }).progress
    expect(masteryOf(progress, 'said')).toBe('practicing')
    expect(passedCount(progress, words)).toBe(0)
  })

  it('calls a word spelled once it has been typed from sound alone', () => {
    const progress = awardAnswer(newProgress(), 'said', true, { mode: 'type' }).progress
    expect(masteryOf(progress, 'said')).toBe('spelled')
    expect(passedCount(progress, words)).toBe(0)
  })

  it('does not let memory trail count as spelling', () => {
    const progress = awardAnswer(newProgress(), 'said', true, { mode: 'memory' }).progress
    expect(masteryOf(progress, 'said')).toBe('practicing')
  })

  it('does not let a second look count as spelling', () => {
    const progress = awardAnswer(newProgress(), 'said', true, { mode: 'type', practice: true }).progress
    expect(masteryOf(progress, 'said')).toBe('practicing')
  })

  it('records each distinct day a word was typed right', () => {
    const one = awardAnswer(newProgress(), 'said', true, { mode: 'type', now: localTime(10, 9) }).progress
    const same = awardAnswer(one, 'said', true, { mode: 'type', now: localTime(10, 9) + 1000 }).progress
    const later = awardAnswer(same, 'said', true, { mode: 'type', now: localTime(12, 9) }).progress
    expect(later.mastered.said.typedDays).toEqual([DAY_ONE + 9, DAY_ONE + 11])
  })

  it('counts an after-school and an after-dinner trail as one day', () => {
    const school = awardAnswer(newProgress(), 'said', true, { mode: 'type', now: localTime(10, 16, 50) }).progress
    const dinner = awardAnswer(school, 'said', true, { mode: 'type', now: localTime(10, 19, 30) }).progress
    const bedtime = awardAnswer(dinner, 'said', true, { mode: 'type', now: localTime(10, 23, 59) }).progress
    expect(bedtime.mastered.said.typedDays).toEqual([DAY_ONE + 9])
  })

  it('passes a word off only when typed right in a pass-off trail', () => {
    const spelled = awardAnswer(newProgress(), 'said', true, { mode: 'type' }).progress
    const passed = awardAnswer(spelled, 'said', true, { mode: 'type', passOff: true, now: 5000 }).progress
    expect(masteryOf(passed, 'said')).toBe('passed')
    expect(passedCount(passed, words)).toBe(1)
  })

  it('takes a passed word back after a later first-attempt mistake', () => {
    const passed = awardAnswer(newProgress(), 'said', true, { mode: 'type', passOff: true }).progress
    const thenWrong = awardAnswer(passed, 'said', false, { mode: 'listen' }).progress
    expect(passedCount(thenWrong, words)).toBe(0)
    expect(needsReview(thenWrong, 'said')).toBe(true)
  })

  it('unlocks the pass-off trail once every word has been met', () => {
    let progress = newProgress()
    expect(canPassOff(progress, words)).toBe(false)
    for (const entry of words.slice(0, 2)) progress = awardAnswer(progress, entry.word, false, { mode: 'listen' }).progress
    expect(canPassOff(progress, words)).toBe(false)
    progress = awardAnswer(progress, words[2].word, false, { mode: 'listen' }).progress
    expect(canPassOff(progress, words)).toBe(true)
  })

  it('leaves already-passed words out of a pass-off, and offers none once the list is done', () => {
    let progress = newProgress()
    for (const entry of words) progress = awardAnswer(progress, entry.word, false, { mode: 'listen' }).progress
    progress = awardAnswer(progress, words[0].word, true, { mode: 'type', passOff: true }).progress
    expect(passOffWords(progress, words).map((entry) => entry.word)).toEqual([words[1].word, words[2].word])
    expect(canPassOff(progress, words)).toBe(true)
    for (const entry of words.slice(1)) {
      progress = awardAnswer(progress, entry.word, true, { mode: 'type', passOff: true }).progress
    }
    expect(passOffWords(progress, words)).toEqual([])
    expect(canPassOff(progress, words)).toBe(false)
  })

  it('lets a grown-up pass a word off from a written test, and send it back', () => {
    const ticked = markWritten(newProgress(), 'said', true, { now: 7000 })
    expect(masteryOf(ticked, 'said')).toBe('passed')
    expect(needsReview(ticked, 'said')).toBe(false)
    const crossed = markWritten(ticked, 'said', false, { now: 8000 })
    expect(masteryOf(crossed, 'said')).not.toBe('passed')
    expect(needsReview(crossed, 'said')).toBe(true)
    expect(crossed.mastered.said.missedModes.written).toBe(1)
  })

  it('pays nothing for an "I don\'t know"', () => {
    const { xpEarned, firefliesEarned } = awardAnswer(newProgress(), 'said', false, { mode: 'type', unknown: true })
    expect(xpEarned).toBe(0)
    expect(firefliesEarned).toBe(0)
  })

  it('ignores words from other trails', () => {
    const progress = awardAnswer(newProgress(), 'expedition', true, { mode: 'type', passOff: true }).progress
    expect(passedCount(progress, words)).toBe(0)
  })
})

describe('mode ceilings', () => {
  it('never asks a brand-new word to be typed', () => {
    expect(modeCeiling(newProgress(), 'said')).toBe('missing')
    expect(capMode('type', 'missing')).toBe('missing')
    expect(capMode('listen', 'missing')).toBe('listen')
  })

  it('opens up one rung at a time', () => {
    const seen = awardAnswer(newProgress(), 'said', false, { mode: 'listen' }).progress
    expect(modeCeiling(seen, 'said')).toBe('chunks')
    const once = awardAnswer(seen, 'said', true, { mode: 'chunks' }).progress
    expect(modeCeiling(once, 'said')).toBe('memory')
    const twice = awardAnswer(once, 'said', true, { mode: 'memory' }).progress
    expect(modeCeiling(twice, 'said')).toBe('type')
  })

  it('caps a fresh trail below recall when the player knows none of the words', () => {
    const round = buildRound({ words: WORD_TIERS[0].words, length: ROUND_LENGTH, progress: newProgress() })
    expect(round.every((item) => ['listen', 'missing'].includes(item.mode))).toBe(true)
  })

  it('hands the recall checkpoints to the words that are ready for them', () => {
    let progress = newProgress()
    const known = WORD_TIERS[0].words.slice(0, 2)
    for (const entry of known) {
      progress = awardAnswer(progress, entry.word, true, { mode: 'chunks' }).progress
      progress = awardAnswer(progress, entry.word, true, { mode: 'memory' }).progress
    }
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const round = buildRound({ words: WORD_TIERS[0].words, length: ROUND_LENGTH, progress })
      const recall = round.filter((item) => RECALL_MODES.includes(item.mode))
      expect(recall).toHaveLength(2)
      expect(recall.map((item) => item.word).sort()).toEqual(known.map((entry) => entry.word).sort())
    }
  })

  it('draws words the player has not passed off before ones they have', () => {
    let progress = newProgress()
    const passed = WORD_TIERS[0].words.slice(0, 60)
    for (const entry of passed) progress = awardAnswer(progress, entry.word, true, { mode: 'type', passOff: true }).progress
    const round = buildRound({ words: WORD_TIERS[0].words, length: 4, progress })
    const passedWords = new Set(passed.map((entry) => entry.word))
    expect(round.every((item) => !passedWords.has(item.word))).toBe(true)
  })

  it('flags words the player has never met so the trail can introduce them', () => {
    const progress = awardAnswer(newProgress(), WORD_TIERS[0].words[0].word, true, { mode: 'listen' }).progress
    const round = buildRound({ words: WORD_TIERS[0].words.slice(0, 3), length: 3, progress })
    expect(round.find((item) => item.word === WORD_TIERS[0].words[0].word).meet).toBe(false)
    expect(round.filter((item) => item.meet)).toHaveLength(2)
    expect(buildRound({ words: WORD_TIERS[0].words, length: 3 }).every((item) => item.meet === undefined)).toBe(true)
  })

  it('builds a pass-off trail that types every word', () => {
    const round = buildRound({ words: WORD_TIERS[0].words.slice(0, 5), passOff: true })
    expect(round).toHaveLength(5)
    expect(round.every((item) => item.mode === 'type' && item.passOff)).toBe(true)
  })
})

describe('review camp', () => {
  const words = [{ word: 'said' }, { word: 'they' }, { word: 'what' }]
  const missed = (progress, word, now) => awardAnswer(progress, word, false, { mode: 'type', now }).progress
  const right = (progress, word, now) => awardAnswer(progress, word, true, { mode: 'type', now }).progress

  it('is empty for a player who has missed nothing', () => {
    expect(reviewWords(newProgress(), words)).toEqual([])
  })

  it('gathers a word as soon as it is missed', () => {
    const progress = missed(newProgress(), 'said', 1000)
    expect(needsReview(progress, 'said')).toBe(true)
    expect(reviewWords(progress, words).map((entry) => entry.word)).toEqual(['said'])
  })

  it('keeps a word until it has been spelled right twice', () => {
    let progress = missed(newProgress(), 'said', 1000)
    for (let clean = 1; clean < REVIEW_CLEAR; clean += 1) {
      progress = right(progress, 'said', 1000 + clean)
      expect(needsReview(progress, 'said'), `cleared after ${clean} right answers`).toBe(true)
    }
    expect(needsReview(right(progress, 'said', 9000), 'said')).toBe(false)
  })

  it('only lets a whole-word recall answer count towards leaving camp', () => {
    const first = awardAnswer(newProgress(), 'said', false, { mode: 'type', now: 1000 }).progress
    const choiceRetry = awardAnswer(first, 'said', true, { mode: 'chunks', now: 2000, practice: true }).progress
    expect(choiceRetry.mastered.said.sinceWrong).toBe(0)
    const recallRetry = awardAnswer(choiceRetry, 'said', true, { mode: 'memory', now: 3000, practice: true }).progress
    expect(recallRetry.mastered.said.sinceWrong).toBe(1)
  })

  it('sends a word back to camp when it is missed again', () => {
    const cleared = right(right(missed(newProgress(), 'said', 1000), 'said', 2000), 'said', 3000)
    expect(needsReview(cleared, 'said')).toBe(false)
    expect(needsReview(missed(cleared, 'said', 4000), 'said')).toBe(true)
  })

  it('puts the neediest word first, then the freshest mistake', () => {
    let progress = missed(newProgress(), 'said', 1000)
    progress = missed(progress, 'they', 2000)
    progress = missed(progress, 'what', 3000)
    // 'said' has one clean answer behind it, so it needs the least work.
    progress = right(progress, 'said', 4000)
    expect(reviewWords(progress, words).map((entry) => entry.word)).toEqual(['what', 'they', 'said'])
  })

  // Only a recall answer retires a word, so the exit condition is worthless if a
  // review trail hardly ever asks for one — camp fills up and never drains. This
  // walks a perfect player through review trails and counts how many it takes to
  // empty an eight-word camp. Seeded so the count is a fact, not a coin toss.
  function trailsToEmptyCamp(recallShare) {
    let seed = 12345
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
    const pool = WORD_TIERS[0].words
    let progress = newProgress()
    for (const entry of pool.slice(0, 8)) progress = missed(progress, entry.word, 1)
    let trails = 0
    while (reviewWords(progress, pool).length && trails < 100) {
      trails += 1
      const camp = reviewWords(progress, pool)
      const round = buildRound({ words: camp.slice(0, 8), length: 8, random, recallShare })
      for (const entry of round) {
        progress = awardAnswer(progress, entry.word, true, { mode: entry.mode }).progress
      }
    }
    return trails
  }

  it('asks for recall often enough that camp actually drains', () => {
    expect(trailsToEmptyCamp(REVIEW_RECALL_SHARE)).toBeLessThanOrEqual(8)
  })

  it('drains faster than an ordinary trail would', () => {
    // The bug this guards: gating the exit on recall while leaving a review
    // trail at the ordinary one-in-four recall share.
    expect(trailsToEmptyCamp(REVIEW_RECALL_SHARE)).toBeLessThan(trailsToEmptyCamp(RECALL_SHARE))
  })

  it('only gathers words from the pool it was given', () => {
    const progress = missed(newProgress(), 'expedition', 1000)
    expect(reviewWords(progress, words)).toEqual([])
  })

  it('ignores a saved profile with no record of when a word was missed', () => {
    const loaded = normalizeProgress({ mastered: { said: { right: 0, tries: 1 } } })
    expect(needsReview(loaded, 'said')).toBe(false)
  })
})

describe('storage', () => {
  function fakeStorage(value) {
    return { getItem: () => value, setItem: () => {} }
  }

  it('falls back to a fresh profile on corrupt data', () => {
    expect(loadProgress(fakeStorage('{not json'))).toMatchObject({ xp: 0, mastered: {} })
  })

  it('backfills fields missing from an older saved profile', () => {
    const saved = JSON.stringify({ xp: 50, mastered: { friend: { right: 1, tries: 2 } } })
    const loaded = loadProgress(fakeStorage(saved))
    expect(loaded.mastered.friend).toEqual({ right: 1, tries: 2, sinceWrong: 0, lastSeen: 0, lastWrong: 0, missedModes: {}, typedDays: [], passedOff: 0, written: 0 })
    expect(loaded.badges).toEqual([])
  })

  it('reports failure instead of throwing when storage is unavailable', () => {
    const throwing = { getItem: () => null, setItem: () => { throw new Error('quota') } }
    expect(saveProgress(DEFAULT_PROGRESS, throwing)).toBe(false)
  })
})

describe('round building', () => {
  it('keeps two recall checkpoints in an eight-word trail, one of each kind', () => {
    const round = buildRound({ words: WORD_TIERS[0].words, length: ROUND_LENGTH, random: () => 0.5 })
    expect(round.filter((item) => item.mode === 'type')).toHaveLength(1)
    expect(round.filter((item) => item.mode === 'memory')).toHaveLength(1)
  })

  it('still includes a recall checkpoint in a three-word trail', () => {
    const plan = planModes(3, () => 0.5)
    expect(plan).toHaveLength(3)
    expect(plan.filter((mode) => RECALL_MODES.includes(mode))).toHaveLength(1)
  })

  it('always ends on a recall checkpoint but lets the earlier ones drift', () => {
    const seen = new Set()
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const plan = planModes(ROUND_LENGTH)
      expect(RECALL_MODES.includes(plan[ROUND_LENGTH - 1])).toBe(true)
      expect(plan.filter((mode) => RECALL_MODES.includes(mode))).toHaveLength(2)
      seen.add(plan.findIndex((mode) => RECALL_MODES.includes(mode)))
    }
    expect(seen.size).toBeGreaterThan(1)
  })

  it('gives a device with no speech a memory checkpoint instead of a typed one', () => {
    const round = buildRound({ words: WORD_TIERS[0].words, length: ROUND_LENGTH, random: () => 0.5, audio: false })
    expect(round.some((item) => item.mode === 'memory')).toBe(true)
  })

  it('spreads the non-typing modes evenly at full length', () => {
    const plan = planModes(ROUND_LENGTH, () => 0.5)
    for (const mode of ['listen', 'missing', 'chunks']) {
      expect(plan.filter((entry) => entry === mode)).toHaveLength(2)
    }
  })

  it('respects the requested length and never repeats a word', () => {
    const round = buildRound({ words: WORD_TIERS[1].words, length: 3 })
    expect(round).toHaveLength(3)
    expect(new Set(round.map((item) => item.word)).size).toBe(3)
  })

  it('falls back to the recall modes when a word carries no chunks or distractors', () => {
    const bare = { word: 'spelling', sentence: 'Spelling takes practice.' }
    expect(supportedModes(bare)).toEqual(['memory', 'type'])
    // Neither typing nor memory needs authored data, and memory keeps a trail
    // built from bare words from turning into nothing but typing.
    expect(resolveMode(bare, 'chunks')).toBe('memory')
  })

  it('drops typing when the device has no speech', () => {
    const round = buildRound({ words: WORD_TIERS[0].words, length: ROUND_LENGTH, audio: false })
    expect(round.some((item) => item.mode === 'type')).toBe(false)
  })
})

describe('missing-letter blanks', () => {
  it('always offers three distinct options including the answer', () => {
    for (const word of ALL_WORDS) {
      const blank = blankFor(word)
      expect(new Set(blank.options).size, `${word.word} has duplicate options`).toBe(3)
      expect(blank.options, `${word.word} lost its answer`).toContain(blank.target)
    }
  })

  it('blanks a chunk that is actually part of the word', () => {
    for (const word of ALL_WORDS) {
      expect(word.chunks.join(''), `${word.word} chunks do not spell the word`).toBe(word.word)
      expect(word.chunks[blankFor(word).at]).toBeTruthy()
    }
  })

  it('generates at least two usable decoys for a palindromic chunk', () => {
    // 'mem' reversed is 'mem' — the old generator collapsed to a coin flip here.
    expect(generateDecoys('mem').length).toBeGreaterThanOrEqual(2)
    expect(generateDecoys('mem')).not.toContain('mem')
  })

  it('generates decoys for a single-letter chunk that exclude the answer', () => {
    expect(generateDecoys('i')).not.toContain('i')
    expect(generateDecoys('i').length).toBeGreaterThanOrEqual(2)
  })

  it('varies the blanked chunk rather than always taking the same position', () => {
    const positions = new Set(ALL_WORDS.map((word) => blankFor(word).at))
    expect(positions.size).toBeGreaterThan(1)
  })
})

describe('sentence blanking', () => {
  it('hides the word in every curated sentence', () => {
    for (const word of ALL_WORDS) {
      const blanked = blankSentence(word.sentence, word.word)
      expect(blanked, `${word.word} not found in its sentence`).toContain('_____')
      expect(blanked.toLowerCase()).not.toContain(word.word)
    }
  })

  it('does not throw on a word containing regex characters', () => {
    expect(() => blankSentence('That costs $5 (roughly).', '$5 (roughly)')).not.toThrow()
    expect(blankSentence('That costs $5 (roughly).', '$5 (roughly)')).toBe('That costs _____.')
  })
})

describe('word data integrity', () => {
  it('covers six tiers with sixty-four words each', () => {
    expect(WORD_TIERS).toHaveLength(6)
    for (const tier of WORD_TIERS) {
      expect(tier.words.length, `${tier.id} word count`).toBe(64)
      expect(tier.icon, `${tier.id} icon`).toBeTruthy()
    }
  })

  it('gives every word two distinct distractors that are not the word', () => {
    for (const word of ALL_WORDS) {
      expect(word.distractors, `${word.word} distractor count`).toHaveLength(2)
      expect(new Set(word.distractors).size, `${word.word} duplicate distractors`).toBe(2)
      expect(word.distractors, `${word.word} distractor equals answer`).not.toContain(word.word)
    }
  })

  it('never repeats a word across tiers', () => {
    const seen = new Map()
    const dupes = []
    for (const tier of WORD_TIERS) {
      for (const entry of tier.words) {
        if (seen.has(entry.word)) dupes.push(`${entry.word} (${seen.get(entry.word)} + ${tier.id})`)
        else seen.set(entry.word, tier.id)
      }
    }
    expect(dupes, `duplicated across tiers: ${dupes.join(', ')}`).toEqual([])
  })

  it('uses a unique word within each tier', () => {
    for (const tier of WORD_TIERS) {
      expect(new Set(tier.words.map((word) => word.word)).size, `${tier.id} repeats a word`).toBe(tier.words.length)
    }
  })

  it('draws a varied trail from a tier larger than the round', () => {
    const first = buildRound({ words: WORD_TIERS[1].words, length: ROUND_LENGTH }).map((item) => item.word)
    const second = buildRound({ words: WORD_TIERS[1].words, length: ROUND_LENGTH }).map((item) => item.word)
    expect(first).toHaveLength(ROUND_LENGTH)
    expect(first.join()).not.toBe(second.join())
  })
})

describe('in-session correction', () => {
  const word = { word: 'friend', sentence: 'My friend saved me a seat.', chunks: ['fri', 'end'], distractors: ['freind', 'frend'], blank: { at: 0, options: ['fre', 'fir'] } }

  it('brings a missed word back one step easier', () => {
    expect(easierMode(word, 'type')).toBe('memory')
    expect(easierMode(word, 'memory')).toBe('chunks')
    expect(easierMode(word, 'chunks')).toBe('missing')
    expect(easierMode(word, 'missing')).toBe('listen')
  })

  it('keeps the easiest mode easiest rather than looping to typing', () => {
    expect(easierMode(word, 'listen')).not.toBe('type')
  })

  it('skips modes the word cannot support', () => {
    const bare = { word: 'spelling', sentence: 'Spelling takes practice.', distractors: ['speling', 'spellling'] }
    // No chunks, so building and gap-filling are both out of reach.
    expect(easierMode(bare, 'memory')).toBe('listen')
  })

  it('marks the retry and never repeats the original mode', () => {
    const retry = makeRetry({ ...word, mode: 'type' })
    expect(retry.retry).toBe(true)
    expect(retry.mode).not.toBe('type')
    expect(retry.word).toBe('friend')
  })

  it('does not bring back the meet card or the discover card on a second look', () => {
    const retry = makeRetry({ ...word, mode: 'type', meet: true, intro: true })
    expect(retry).not.toHaveProperty('meet')
    expect(retry).not.toHaveProperty('intro')
    expect(retry.retry).toBe(true)
  })

  it('does not offer a typing retry on a device with no speech', () => {
    expect(makeRetry({ ...word, mode: 'type' }, { audio: false }).mode).not.toBe('type')
  })

  it('leaves accuracy counters to first attempts only', () => {
    const first = awardAnswer(DEFAULT_PROGRESS, 'friend', false, { mode: 'type' }).progress
    const retry = awardAnswer(first, 'friend', true, { mode: 'chunks', practice: true }).progress
    expect(retry.wordsPracticed).toBe(1)
    expect(retry.correctAnswers).toBe(0)
  })

  it('does not let a retry break or rebuild the streak', () => {
    const onStreak = { ...DEFAULT_PROGRESS, streak: 4, bestStreak: 4 }
    expect(awardAnswer(onStreak, 'friend', false, { practice: true }).progress.streak).toBe(4)
    expect(awardAnswer(onStreak, 'friend', true, { practice: true }).progress.streak).toBe(4)
  })

  it('still records the retry against the word for later review', () => {
    const first = awardAnswer(DEFAULT_PROGRESS, 'friend', false, { mode: 'type', now: 1000 }).progress
    const retry = awardAnswer(first, 'friend', true, { mode: 'chunks', now: 2000, practice: true }).progress
    expect(retry.mastered.friend).toMatchObject({ tries: 2, right: 1, lastSeen: 2000, lastWrong: 1000 })
  })

  it('awards something for a correct retry but nothing for a second miss', () => {
    expect(awardAnswer(DEFAULT_PROGRESS, 'friend', true, { practice: true }).xpEarned).toBeGreaterThan(0)
    expect(awardAnswer(DEFAULT_PROGRESS, 'friend', false, { practice: true }).xpEarned).toBe(0)
  })
})

describe('levelling', () => {
  // A default eight-word trail is worth roughly 105-155 XP.
  const TRAIL_LOW = 105
  const TRAIL_HIGH = 155

  it('needs two to four trails for the first level-up', () => {
    const needed = xpForLevelUp(1)
    expect(needed / TRAIL_HIGH).toBeGreaterThanOrEqual(2)
    expect(needed / TRAIL_LOW).toBeLessThanOrEqual(4)
  })

  it('asks for more XP at every successive level', () => {
    for (let level = 1; level < 12; level += 1) {
      expect(xpForLevelUp(level + 1), `level ${level + 1} should cost more`).toBeGreaterThan(xpForLevelUp(level))
    }
  })

  it('caps the requirement so high levels stay reachable', () => {
    expect(xpForLevelUp(40)).toBeLessThanOrEqual(LEVEL_REQUIREMENT_CAP)
  })

  it('keeps level, progress, and thresholds consistent', () => {
    for (const xp of [0, 1, 349, 350, 351, 752, 5875, 99999]) {
      const level = levelFromXp(xp)
      expect(totalXpForLevel(level), `level start for ${xp}`).toBeLessThanOrEqual(xp)
      expect(xpIntoLevel(xp)).toBe(xp - totalXpForLevel(level))
      expect(levelProgress(xp)).toBeGreaterThanOrEqual(0)
      expect(levelProgress(xp)).toBeLessThanOrEqual(1)
      if (level < MAX_LEVEL) {
        expect(xpIntoLevel(xp) + xpToNextLevel(xp)).toBe(xpForLevelUp(level))
      }
    }
  })

  it('lands exactly on a new level at its threshold', () => {
    for (let level = 2; level <= 10; level += 1) {
      expect(levelFromXp(totalXpForLevel(level))).toBe(level)
      expect(levelFromXp(totalXpForLevel(level) - 1)).toBe(level - 1)
    }
  })

  it('never exceeds the maximum level', () => {
    expect(levelFromXp(Number.MAX_SAFE_INTEGER)).toBe(MAX_LEVEL)
    expect(xpToNextLevel(Number.MAX_SAFE_INTEGER)).toBe(0)
    expect(levelProgress(Number.MAX_SAFE_INTEGER)).toBe(1)
  })

  it('pays a firefly bonus for each level crossed', () => {
    const before = totalXpForLevel(1)
    const after = { ...DEFAULT_PROGRESS, xp: totalXpForLevel(2), fireflies: 5 }
    const { progress, levelUps } = settleLevelUps(before, after)
    expect(levelUps).toHaveLength(1)
    expect(levelUps[0].level).toBe(2)
    expect(progress.fireflies).toBe(5 + levelUpBonus(2))
  })

  it('pays every level when a single answer crosses two', () => {
    const after = { ...DEFAULT_PROGRESS, xp: totalXpForLevel(4), fireflies: 0 }
    const { progress, levelUps } = settleLevelUps(totalXpForLevel(1), after)
    expect(levelUps.map((entry) => entry.level)).toEqual([2, 3, 4])
    expect(progress.fireflies).toBe(levelUpBonus(2) + levelUpBonus(3) + levelUpBonus(4))
  })

  it('pays nothing when no level was crossed', () => {
    const after = { ...DEFAULT_PROGRESS, xp: 40, fireflies: 7 }
    const { progress, levelUps } = settleLevelUps(10, after)
    expect(levelUps).toEqual([])
    expect(progress.fireflies).toBe(7)
  })

  it('gives a bigger bonus at higher levels, then holds steady', () => {
    expect(levelUpBonus(3)).toBeGreaterThan(levelUpBonus(2))
    expect(levelUpBonus(40)).toBe(levelUpBonus(30))
  })
})

describe('xp curve migration', () => {
  it('keeps the level a player already had', () => {
    for (const oldLevel of [1, 2, 3, 5, 9]) {
      const oldXp = (oldLevel - 1) * 120
      expect(levelFromXp(migrateXp(oldXp)), `old level ${oldLevel}`).toBe(oldLevel)
    }
  })

  it('keeps roughly the same progress through the level', () => {
    // Half way through old level 3.
    const migrated = migrateXp(2 * 120 + 60)
    expect(levelFromXp(migrated)).toBe(3)
    expect(levelProgress(migrated)).toBeCloseTo(0.5, 1)
  })

  it('runs once and leaves already-converted profiles alone', () => {
    const once = normalizeProgress({ xp: 240 })
    expect(once.xpCurve).toBe(XP_CURVE_VERSION)
    const twice = normalizeProgress(once)
    expect(twice.xp).toBe(once.xp)
  })

  it('leaves a brand new profile at zero', () => {
    expect(normalizeProgress({}).xp).toBe(0)
    expect(newProgress().xp).toBe(0)
  })
})

describe('pattern modes', () => {
  // A curriculum word: hand-aligned graphemes, a focus, family options.
  const bright = {
    word: 'bright', sentence: 'The bright sun lit the room.', graphemes: ['b', 'r', 'igh', 't'], focus: 2,
    distractors: ['brite', 'bryte'], options: ['igh', 'i_e', 'ie'], chunks: ['b', 'r', 'ight'], patternId: 'long-i-igh',
  }
  const hopping = { ...bright, word: 'hopping', graphemes: ['h', 'o', 'pp', 'i', 'ng'], focus: 2, options: ['pp', 'p'], base: 'hop', suffix: 'ing' }
  const tier = WORD_TIERS[0].words[0]

  it('keeps the round planner\'s modes and every tier word\'s modes as they were', () => {
    expect(supportedModes(tier).every((mode) => ['listen', 'missing', 'chunks', 'memory', 'type'].includes(mode))).toBe(true)
    expect(PATTERN_MODES.some((mode) => MODES_FOR_PLANNER.includes(mode))).toBe(false)
  })

  it('offers the pattern exercises only to words that carry what they need', () => {
    expect(supportedModes(bright)).toEqual(expect.arrayContaining(['spot', 'gap', 'boxes', 'fix']))
    expect(supportedModes(bright)).not.toContain('build')
    expect(supportedModes(bright)).not.toContain('sort')
    expect(supportedModes(hopping)).toContain('build')
    const sort = { ...bright, bins: [{ patternId: 'a', label: 'a' }, { patternId: 'b', label: 'b' }], cards: [{ word: 'x' }, { word: 'y' }] }
    expect(supportedModes(sort)).toContain('sort')
    expect(supportedModes(sort, { audio: false })).not.toContain('sort')
  })

  it('brings a missed curriculum word back with its sounds in front of the child, not as memory trail', () => {
    expect(easierMode(bright, 'type')).toBe('boxes')
    expect(easierMode(bright, 'memory')).toBe('boxes')
    expect(easierMode(bright, 'fix')).toBe('boxes')
    expect(easierMode(bright, 'boxes')).toBe('gap')
    expect(easierMode(bright, 'gap')).toBe('spot')
    expect(easierMode(bright, 'spot')).toBe('listen')
    expect(easierMode(bright, 'sort')).toBe('listen')
    expect(easierMode(bright, 'listen')).not.toBe('type')
    expect(makeRetry({ ...bright, mode: 'type' })).toMatchObject({ mode: 'boxes', retry: true })
    expect(makeRetry({ ...bright, mode: 'type' }, { audio: false }).mode).not.toBe('type')
  })

  it('builds a suffix word again rather than boxing it', () => {
    expect(easierMode(hopping, 'type')).toBe('build')
    expect(easierMode(hopping, 'build')).toBe('gap')
  })

  it('falls back to the gap when a word has too few sounds for boxes', () => {
    const tiny = { ...bright, word: 'I', graphemes: ['i'], focus: 0, options: ['i', 'y'] }
    expect(easierMode(tiny, 'type')).toBe('gap')
  })

  it('steps a pattern mode down to one the word can do', () => {
    const bare = { word: 'spelling', sentence: 'Spelling takes practice.', distractors: ['speling', 'spellling'] }
    expect(resolveMode(bare, 'boxes')).toBe('listen')
    expect(resolveMode(bright, 'sort')).toBe('spot')
    expect(resolveMode({ ...bright, graphemes: ['b', 'r', 'igh', 't'], options: [] }, 'gap')).toBe('missing')
  })
})

describe('days', () => {
  it('rolls over at local midnight, not UTC midnight', () => {
    expect(dayOf(localTime(10, 0, 1))).toBe(DAY_ONE + 9)
    expect(dayOf(localTime(10, 16, 50))).toBe(DAY_ONE + 9)
    expect(dayOf(localTime(10, 17, 10))).toBe(DAY_ONE + 9)
    expect(dayOf(localTime(10, 23, 59))).toBe(DAY_ONE + 9)
    expect(dayOf(localTime(11))).toBe(DAY_ONE + 10)
  })

  it('numbers a local date the way the old UTC day numbers did, so saved days keep their meaning', () => {
    expect(dayOf(localTime(1, 12))).toBe(Math.floor(Date.UTC(2026, 0, 1, 12) / DAY_MS))
  })

  it('starts each day at local midnight, even across a clock change', () => {
    expect(startOfDay(DAY_ONE + 9)).toBe(localTime(10))
    // Every day in the year, so whichever dates this zone changes its clocks
    // on are covered.
    for (let day = DAY_ONE; day < DAY_ONE + 366; day += 1) {
      const start = startOfDay(day)
      expect(new Date(start).getHours()).toBe(0)
      expect(dayOf(start)).toBe(day)
      expect(dayOf(start - 1)).toBe(day - 1)
    }
  })
})

describe('review schedule on the word record', () => {
  it('steps through the intervals, waits when typed early, and resets on a miss', () => {
    // A miss on record: every step is taken.
    const missed = { lastWrong: localTime(9, 9) }
    let stat = { ...missed, ...scheduleReview(missed, true, localTime(10, 9)) }
    expect(stat).toMatchObject({ reviewStep: 1, reviewDue: localTime(11), reviewRetired: 0 })
    expect(scheduleReview(stat, true, localTime(10, 9) + 5000)).toEqual(scheduleReview(missed, true, localTime(10, 9)))
    stat = { ...stat, ...scheduleReview(stat, true, localTime(11) + 5000) }
    expect(stat).toMatchObject({ reviewStep: 2, reviewDue: localTime(11 + REVIEW_INTERVALS[1]), reviewRetired: 0 })
    expect(scheduleReview(stat, false, localTime(12, 9))).toEqual({ reviewStep: 0, reviewDue: localTime(13), reviewRetired: 0 })
  })

  it('walks a word with a miss on record through every interval, then retires it', () => {
    let stat = { lastWrong: localTime(1, 9) }
    let now = localTime(2, 9)
    const dues = []
    for (let index = 0; index <= REVIEW_INTERVALS.length; index += 1) {
      stat = { ...stat, ...scheduleReview(stat, true, now) }
      dues.push(stat.reviewDue)
      // Answered on the morning it comes due.
      now = stat.reviewDue + 9 * 3_600_000
    }
    let date = 2
    expect(dues).toEqual([...REVIEW_INTERVALS.map((interval) => localTime((date += interval))), 0])
    expect(isRetired(stat)).toBe(true)
    expect(stat.reviewStep).toBe(REVIEW_INTERVALS.length)
  })

  it('moves a never-missed word two steps at a time after its first check: 1 day, 7, 30, retired', () => {
    let stat = {}
    stat = { ...stat, ...scheduleReview(stat, true, localTime(1, 9)) }
    expect(stat).toMatchObject({ reviewStep: 1, reviewDue: localTime(2) })
    stat = { ...stat, ...scheduleReview(stat, true, localTime(2, 9)) }
    expect(stat).toMatchObject({ reviewStep: 1 + FAST_LANE_STEPS, reviewDue: localTime(2 + REVIEW_INTERVALS[FAST_LANE_STEPS]) })
    expect(REVIEW_INTERVALS[FAST_LANE_STEPS]).toBe(7)
    stat = { ...stat, ...scheduleReview(stat, true, localTime(9, 9)) }
    expect(stat).toMatchObject({ reviewStep: REVIEW_INTERVALS.length, reviewDue: localTime(39) })
    stat = { ...stat, ...scheduleReview(stat, true, localTime(39, 9)) }
    expect(stat).toMatchObject({ reviewDue: 0, reviewRetired: localTime(39, 9) })
  })

  it('takes a word back to retirement on the short ladder: next day, a week, retired', () => {
    let stat = { reviewStep: REVIEW_INTERVALS.length, reviewDue: 0, reviewRetired: localTime(1), lastWrong: localTime(1) }
    stat = { ...stat, ...scheduleReturn(stat, false, localTime(10, 9)) }
    expect(stat).toMatchObject({ reviewStep: 0, reviewDue: localTime(11), reviewRetired: 0 })
    // Not yet due: nothing moves.
    expect(scheduleReturn(stat, true, localTime(10, 18))).toEqual({ reviewStep: 0, reviewDue: localTime(11), reviewRetired: 0 })
    stat = { ...stat, ...scheduleReturn(stat, true, localTime(11, 9)) }
    expect(stat).toMatchObject({ reviewStep: 1, reviewDue: localTime(11 + RETURN_INTERVALS[1]) })
    // A miss on the way restarts it.
    expect(scheduleReturn(stat, false, localTime(18, 9))).toEqual({ reviewStep: 0, reviewDue: localTime(19), reviewRetired: 0 })
    stat = { ...stat, ...scheduleReturn(stat, true, localTime(18, 9)) }
    expect(stat).toMatchObject({ reviewDue: 0, reviewRetired: localTime(18, 9) })
    expect(scheduleReturn(stat, true, localTime(30, 9))).toMatchObject({ reviewDue: 0, reviewRetired: localTime(18, 9) })
  })

  it('keeps a retired word retired when spelled again, and restarts it on a miss', () => {
    const retired = { reviewStep: REVIEW_INTERVALS.length, reviewDue: 0, reviewRetired: localTime(5) }
    expect(scheduleReview(retired, true, localTime(40, 9))).toEqual(retired)
    expect(scheduleReview(retired, false, localTime(40, 9))).toEqual({ reviewStep: 0, reviewDue: localTime(41), reviewRetired: 0 })
    expect(isRetired({ reviewStep: 0, reviewDue: 0 })).toBe(false)
  })

  it('makes a word missed late in the afternoon due tomorrow, not ten minutes later', () => {
    const missed = scheduleReview({}, false, localTime(10, 16, 50))
    expect(missed.reviewDue).toBe(localTime(11))
    expect(missed.reviewDue > localTime(10, 23, 59)).toBe(true)
  })

  it('is carried through every answer, not wiped by the rebuilt stat', () => {
    const scheduled = { ...newProgress(), mastered: { said: { ...awardAnswer(newProgress(), 'said', true, { mode: 'type' }).progress.mastered.said, reviewStep: 3, reviewDue: 123 } } }
    const next = awardAnswer(scheduled, 'said', false, { mode: 'listen' }).progress
    expect(next.mastered.said).toMatchObject({ reviewStep: 3, reviewDue: 123 })
  })

  it('moves with a written test, since spelling on paper is independent', () => {
    const ticked = markWritten(newProgress(), 'said', true, { now: localTime(10, 9) })
    expect(ticked.mastered.said).toMatchObject({ reviewStep: 1, reviewDue: localTime(11) })
    const crossed = markWritten(ticked, 'said', false, { now: localTime(12, 9) })
    expect(crossed.mastered.said).toMatchObject({ reviewStep: 0, reviewDue: localTime(13) })
  })

  it('survives the ordinary loader', () => {
    const saved = JSON.stringify({ mastered: { said: { right: 1, tries: 1, reviewStep: 2, reviewDue: 99 } } })
    expect(loadProgress({ getItem: () => saved }).mastered.said).toMatchObject({ reviewStep: 2, reviewDue: 99 })
  })
})
