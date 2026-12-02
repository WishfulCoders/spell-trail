import { describe, expect, it } from 'vitest'
import { dayOf, newProgress, startOfDay } from './game.js'
import { PATTERNS, PATTERN_WORDS } from './curriculum/index.js'
import { buildMission, normalizeTutor, patternOverview, recordAnswer } from './tutor.js'
import {
  comesBack, describeMission, describePattern, evidenceLine, feedbackLead, groupOverview, groupSummary, introWords, missionMinutes,
  patternButtonLabel, patternName, patternTitle, patternsInPlay, rememberedPatterns, scheduleSummary, showGrapheme, skillNote, solidPatterns, trackSkill, transferMark,
} from './quest.js'

const DAY = 86_400_000
// Eight in the morning local time: days roll over at the player's midnight.
const T0 = new Date(2024, 9, 4, 8).getTime()
const fresh = () => normalizeTutor(newProgress())
const seeded = (seed = 1) => {
  let state = seed
  return () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648)
}

describe('pattern names', () => {
  it('shows a split digraph with a dash, and names conventions in words', () => {
    expect(showGrapheme('a_e')).toBe('a–e')
    expect(showGrapheme('c in ic')).toBe('c in ic')
    expect(patternName({ grapheme: 'igh', label: 'igh' })).toBe('igh')
    expect(describePattern('long-i-igh')).toBe('igh for the long i sound')
    expect(describePattern('long-a-a_e')).toBe('a–e for the long a sound')
    expect(describePattern('adding-endings-double')).toBe('doubling the last letter before an ending')
    expect(describePattern('no-such-pattern')).toBe('')
  })

  it('reads as a phrase for every kind of pattern, and tells namesakes apart', () => {
    expect(describePattern('adding-endings-drop-e')).toBe('dropping the e before an ending')
    expect(describePattern('tricky-words-sounds')).toBe('tricky words with odd sounds')
    expect(describePattern('long-o-ow')).toBe('ow for the long o sound')
    expect(describePattern('ow-sound-ow')).toBe('ow for the ow sound, as in cow')
    expect(patternTitle('long-o-ow')).toBe('ow (as in snow)')
    expect(patternTitle('ow-sound-ow')).toBe('ow (as in cow)')
    expect(patternTitle('long-i-igh')).toBe('igh')
    expect(patternTitle('adding-endings-drop-e')).toBe('Drop the e')
    // Every pattern has a phrase of its own and a title of its own, and no
    // phrase falls back to a capitalised label.
    const phrases = PATTERNS.map((pattern) => describePattern(pattern.id))
    const titles = PATTERNS.map((pattern) => patternTitle(pattern))
    expect(new Set(phrases).size).toBe(PATTERNS.length)
    expect(new Set(titles).size).toBe(PATTERNS.length)
    phrases.forEach((phrase) => expect(phrase).toBe(phrase.toLowerCase()))
  })
})

describe('describing a mission', () => {
  it('says what a fresh quest covers and how long it takes', () => {
    const mission = buildMission(fresh(), { now: T0, random: seeded() })
    expect(describeMission(mission)).toBe('A new pattern: ai for the long a sound')
    expect(missionMinutes(mission.items)).toBe(5)
  })

  it('leads with the review words, and says nothing for an empty mission', () => {
    const mission = {
      items: [{ word: 'a', review: true }, { word: 'b', review: true }, { word: 'c' }, { word: 'd', transfer: true, probe: true }],
      focus: { patternId: 'long-i-igh', isNew: false },
    }
    expect(describeMission(mission)).toBe('2 words to review, then more practice on igh for the long i sound, and one new word to try')
    expect(describeMission({ items: [{ word: 'a', review: true }], focus: null })).toBe('1 word to review')
    expect(describeMission({ items: [], focus: null })).toBeNull()
  })
})

describe('describing a mission, honestly', () => {
  it('says both numbers when the quest reviews fewer words than are due', () => {
    const items = [1, 2, 3].map((n) => ({ word: `w${n}`, review: true }))
    expect(describeMission({ items, focus: null, dueCount: 5 })).toBe('3 of the 5 words due for review')
    expect(describeMission({ items, focus: null, dueCount: 3 })).toBe('3 words to review')
    const checks = [...items, { word: 'c', review: true, spotCheck: true }]
    expect(describeMission({ items: checks, focus: { patternId: 'adding-endings-drop-e', isNew: true }, dueCount: 3 }))
      .toBe('3 words to review and a check on 1 remembered pattern, then a new pattern: dropping the e before an ending')
  })

  it('calls only the probe a new word to try, not a transfer word back for review', () => {
    // A transfer word already asked comes back as review, still carrying
    // `transfer: true` from the curriculum. It is not new any more.
    const again = { items: [{ word: 'flight', review: true, transfer: true }], focus: null, dueCount: 1 }
    expect(describeMission(again)).toBe('1 word to review')
  })
})

describe('what the screens say about patterns', () => {
  it('writes a natural sentence for every kind of pattern', () => {
    const moved = (patternId, after) => skillNote({ patternId, before: 'new', after })
    expect(moved('adding-endings-drop-e', 'practicing')).toBe('First word spelled on your own: dropping the e before an ending!')
    expect(moved('tricky-words-silent', 'learning')).toBe('You have started on tricky words with silent letters.')
    expect(moved('long-a-ai', 'retained')).toBe('Remembered across days: ai for the long a sound.')
    for (const pattern of PATTERNS) {
      for (const after of ['learning', 'practicing', 'retained', 'transfer']) {
        const line = moved(pattern.id, after)
        expect(line[0], line).toBe(line[0].toUpperCase())
        expect(line, line).not.toMatch(/[A-Z][a-z]* the [a-z]+ \(|\(adding/)
      }
    }
  })

  it('leads the feedback with what happened, without grading', () => {
    expect(feedbackLead({ mode: 'type', isCorrect: true })).toBe('You found it!')
    expect(feedbackLead({ mode: 'type', isCorrect: false, unknown: true })).toBe('Good asking — here it is.')
    expect(feedbackLead({ mode: 'type', isCorrect: false, analysis: { soundsRight: true } })).toMatch(/^That sounds right/)
    expect(feedbackLead({ mode: 'type', isCorrect: false, analysis: { soundsRight: false } })).toBe('Not quite. Here it is.')
    expect(feedbackLead({ mode: 'listen', isCorrect: false })).toBe('Not quite. Here it is.')
    expect(feedbackLead({ mode: 'sort', isCorrect: false })).toMatch(/mixed-up/)
    expect(feedbackLead({ mode: 'type', isCorrect: false })).not.toMatch(/Good try/)
  })

  it('gives each pattern button a punctuated name that tells namesakes apart', () => {
    const overview = patternOverview(fresh())
    const all = overview.flatMap((family) => family.patterns)
    const snow = all.find((pattern) => pattern.id === 'long-o-ow')
    const cow = all.find((pattern) => pattern.id === 'ow-sound-ow')
    expect(patternButtonLabel(snow)).toBe('Practice ow for the long o sound. Not started. Not tried yet.')
    expect(patternButtonLabel(cow, 'Next up')).toBe('Next up: Practice ow for the ow sound, as in cow. Not started. Not tried yet.')
    expect(new Set(all.map((pattern) => patternButtonLabel(pattern))).size).toBe(all.length)
  })

  it('names the remembered patterns', () => {
    const overview = [{ patterns: [
      { id: 'long-o-ow', state: 'retained' }, { id: 'long-i-igh', state: 'transfer' }, { id: 'long-a-ai', state: 'learning' },
    ] }]
    expect(rememberedPatterns(overview)).toEqual([
      { id: 'long-o-ow', name: 'ow (as in snow)', carries: false },
      { id: 'long-i-igh', name: 'igh', carries: true },
    ])
  })
})

describe('the pattern map', () => {
  it('puts state and evidence into words, with transfer as its own mark', () => {
    expect(evidenceLine({ state: 'new' })).toBe('Not tried yet')
    expect(evidenceLine({ state: 'new', diagnostic: 'passed' })).toMatch(/starting check/)
    expect(evidenceLine({ state: 'learning' })).toMatch(/not typed on your own/)
    expect(evidenceLine({ state: 'practicing', words: 1, days: 1 })).toBe('Spelled 1 word on your own')
    expect(evidenceLine({ state: 'retained', words: 4, days: 3 })).toBe('Spelled 4 words on your own on 3 different days')
    expect(transferMark({ transfer: { have: 0, met: false } })).toBeNull()
    expect(transferMark({ transfer: { have: 1, met: false } })).toBe('1 new word spelled')
    expect(transferMark({ transfer: { have: 2, met: true } })).toBe('Works in new words')
  })

  it('finds what is in play and what comes next, and groups the rest', () => {
    let progress = fresh()
    const bright = PATTERN_WORDS.find((entry) => entry.word === 'bright') || PATTERN_WORDS.find((entry) => entry.patternId === 'long-i-igh')
    progress = recordAnswer(progress, { ...bright, mode: 'boxes' }, true, { now: T0 }).progress
    const overview = patternOverview(progress)
    const { now, next } = patternsInPlay(overview)
    expect(now.map((pattern) => pattern.id)).toEqual([bright.patternId])
    expect(next.state).toBe('new')
    expect(next.id).not.toBe(bright.patternId)
    const groups = groupOverview(overview)
    expect(groups.map((group) => group.name)[0]).toBe('Long vowels')
    expect(groups.reduce((sum, group) => sum + group.families.length, 0)).toBe(overview.length)
    expect(groupSummary(groups[0])).toMatch(/^\d+ patterns · 1 learning$/)
  })
})

describe('the discover card', () => {
  it('shows taught words of the pattern, the ones the session will not ask first', () => {
    const items = [{ word: 'bright' }, { word: 'x', cards: [{ word: 'night' }] }]
    const words = introWords('long-i-igh', items)
    expect(words).toHaveLength(3)
    expect(words.every((entry) => entry.patternId === 'long-i-igh' && !entry.transfer)).toBe(true)
    expect(words.some((entry) => ['bright', 'night'].includes(entry.word))).toBe(false)
  })

  it('does not teach a met word the tip spells out, and keeps notes off the sort', () => {
    // The drop-e tip names making and hoping. Met before (in a tier trail, say),
    // they would be spelled on the discover card ahead of their own questions.
    let progress = fresh()
    for (const spelling of ['making', 'hoping']) {
      progress = recordAnswer(progress, { ...PATTERN_WORDS.find((entry) => entry.word === spelling), mode: 'listen' }, true, { now: T0 - DAY }).progress
    }
    for (let seed = 1; seed <= 5; seed += 1) {
      const { items } = buildMission(progress, { now: T0, random: seeded(seed), patternId: 'adding-endings-drop-e' })
      expect(items[0].intro).toBe(true)
      expect(items.some((item) => ['making', 'hoping'].includes(item.word))).toBe(false)
    }
    for (let seed = 1; seed <= 5; seed += 1) {
      const { items } = buildMission(fresh(), { now: T0, random: seeded(seed), patternId: 'adding-endings-double' })
      items.filter((item) => item.mode === 'sort').forEach((item) => expect(item.note).toBeUndefined())
    }
  })

  it('never shows a word the session asks, and always has a word to show', () => {
    for (const pattern of PATTERNS) {
      const { items } = buildMission(fresh(), { now: T0, random: seeded(3), patternId: pattern.id })
      const asked = new Set(items.flatMap((item) => [item.word, ...(item.cards || []).map((card) => card.word)]))
      const words = introWords(pattern.id, items)
      expect(words.length, pattern.id).toBeGreaterThan(0)
      words.forEach((entry) => expect(asked.has(entry.word), `${pattern.id}: ${entry.word}`).toBe(false))
    }
  })
})

describe('what a session changed', () => {
  it('only announces a pattern that moved up', () => {
    expect(skillNote({ patternId: 'long-i-igh', before: 'learning', after: 'practicing' })).toBe('First word spelled on your own: igh for the long i sound!')
    expect(skillNote({ patternId: 'long-i-igh', before: 'practicing', after: 'practicing' })).toBeNull()
    expect(skillNote(null)).toBeNull()
  })

  it('keeps where each pattern started and where it ended', () => {
    let moves = trackSkill({}, { patternId: 'p', before: 'new', after: 'learning' })
    moves = trackSkill(moves, { patternId: 'p', before: 'learning', after: 'practicing' })
    expect(moves.p).toEqual({ patternId: 'p', from: 'new', to: 'practicing' })
    expect(trackSkill(moves, null)).toBe(moves)
  })

  it('says when a word comes back only if the answer moved it', () => {
    expect(comesBack(T0 + DAY, 0, T0)).toBe('Comes back tomorrow')
    expect(comesBack(startOfDay(dayOf(T0) + 3), 0, T0)).toBe('Comes back in 3 days')
    expect(comesBack(T0 + DAY, T0 + DAY, T0)).toBeNull()
    expect(comesBack(0, 0, T0)).toBeNull()
  })

  it('counts the words scheduled and when the first come back', () => {
    const today = dayOf(T0)
    const schedule = { a: startOfDay(today + 1), b: startOfDay(today + 1), c: startOfDay(today + 3), d: 0 }
    expect(scheduleSummary(schedule, T0)).toEqual({ count: 3, nextCount: 2, days: 1 })
    expect(scheduleSummary({}, T0)).toBeNull()
  })

  it('calls a pattern solid only if every word asked of it was right', () => {
    const results = [
      { patternId: 'a', isCorrect: true }, { patternId: 'b', isCorrect: true }, { patternId: 'b', isCorrect: false },
      { patternId: 'c', isCorrect: false }, { isCorrect: true },
    ]
    expect(solidPatterns(results)).toEqual(['a'])
  })
})
