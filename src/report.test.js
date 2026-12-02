import { describe, expect, it } from 'vitest'
import { ERROR_TAGS } from './analysis.js'
import { addBookWord, noticeWord } from './bookwords.js'
import { MAX_PACK_WORDS, buildPackWords, buildWordEntry } from './wordgen.js'
import { patternWord } from './curriculum/index.js'
import { freshProgress } from './profiles.js'
import { patternOverview, reportSummary } from './tutor.js'
import {
  SLIP_PHRASES, describeConfusion, describeMisspelling, describeSlip, describeTally, hasHistory, stageCounts, suggestNext, whenAgo,
} from './report.js'

const NOW = new Date(2026, 10, 20, 12).getTime()
const DAY = 86400000
const tally = (correct, total) => ({ correct, total, rate: total ? correct / total : null })

function summaryWith(changes = {}) {
  return {
    typed: { last7: tally(0, 0), previous7: tally(0, 0) },
    delayed: tally(0, 0),
    transfer: tally(0, 0),
    diagnostic: tally(0, 0),
    confusions: [],
    recentMisspellings: [],
    patterns: { new: 52, learning: 0, practicing: 0, retained: 0, transfer: 0 },
    dueCount: 0,
    ...changes,
  }
}

describe('slip wording', () => {
  it('has a plain phrase for every error tag, with no jargon', () => {
    for (const tag of ERROR_TAGS) expect(SLIP_PHRASES[tag]).toBeTruthy()
    const text = Object.values(SLIP_PHRASES).join(' ').toLowerCase()
    expect(text).not.toMatch(/grapheme|phoneme|deficit|disorder|struggl/)
  })

  it('prefers a specific tag over "uncertain" and survives unknown tags', () => {
    expect(describeSlip(['uncertain', 'omitted'])).toBe(SLIP_PHRASES.omitted)
    expect(describeSlip(['uncertain'])).toBe(SLIP_PHRASES.uncertain)
    expect(describeSlip(['nonsense'])).toBe(SLIP_PHRASES.uncertain)
    expect(describeSlip(undefined)).toBe(SLIP_PHRASES.uncertain)
  })
})

describe('counts', () => {
  it('counts answers as answers, and says how many different words they were', () => {
    // Twelve words, some reviewed more than once: 26 answers, not 26 words.
    const attempts = Array.from({ length: 26 }, (_, at) => ({
      word: `w${at % 12}`, mode: 'type', correct: at % 13 !== 0, at: NOW - DAY * 2, level: 'independent', kind: 'review',
    }))
    const summary = reportSummary({ ...freshProgress(), attempts }, { now: NOW })
    expect(summary.typed.last7).toMatchObject({ total: 26, words: 12, correct: 24 })
    const read = describeTally(summary.typed.last7)
    expect(read.counts).toBe('24 of 26 answers right')
    expect(read.words).toBe('12 different words')
    expect(read.counts).not.toMatch(/words/)
    expect(describeTally({ correct: 2, total: 3, words: 1 }).words).toBe('all of the same word')
  })

  it('says how many due words the quest takes at once', () => {
    const few = suggestNext(summaryWith({ dueCount: 2 }), patternOverview(freshProgress()))
    expect(few[0].text).toBe("2 words are ready to review. Today's quest brings them back.")
    const many = suggestNext(summaryWith({ dueCount: 5 }), patternOverview(freshProgress()))
    expect(many[0].text).toMatch(/^5 words are ready to review\. Quests bring them back a few at a time/)
  })

  it('shows plain counts and says when there is too little', () => {
    expect(describeTally(tally(14, 18))).toMatchObject({ counts: '14 of 18 answers right', enough: true })
    expect(describeTally(tally(1, 2))).toMatchObject({ counts: '1 of 2 answers right', enough: false })
    expect(describeTally(tally(1, 1))).toMatchObject({ counts: '1 of 1 answer right' })
    expect(describeTally(tally(0, 0))).toMatchObject({ counts: null, enough: false })
  })

  it('describes a mix-up in words with its pattern', () => {
    const read = describeConfusion({ patternId: 'long-i-igh', expected: 'igh', wrote: 'i_e', count: 4 })
    expect(read.line).toBe('Writes i–e where igh is wanted, 4 times')
    expect(read.pattern).toMatch(/igh/)
    expect(describeConfusion({ patternId: 'long-i-igh', expected: 'igh', wrote: 'i_e', count: 1 }).line).toMatch(/once$/)
  })

  it('describes a misspelling', () => {
    const read = describeMisspelling({ word: 'bright', answer: 'brite', tags: ['alternative_grapheme'], at: NOW - DAY }, NOW)
    expect(read).toMatchObject({ word: 'bright', typed: 'brite', when: 'yesterday', slip: SLIP_PHRASES.alternative_grapheme })
    expect(describeMisspelling({ word: 'bright', answer: '', tags: [], at: NOW }, NOW).typed).toBeNull()
    expect(whenAgo(NOW - 3 * DAY, NOW)).toBe('3 days ago')
  })

  it('folds transfer into remembered for the stage counts', () => {
    const stages = stageCounts({ new: 40, learning: 2, practicing: 3, retained: 4, transfer: 3 })
    expect(stages.map((stage) => stage.count)).toEqual([40, 2, 3, 7])
  })
})

describe('what to try next', () => {
  const overview = patternOverview(freshProgress())

  it('suggests nothing when there is no history', () => {
    const summary = reportSummary(freshProgress(), { now: NOW })
    expect(hasHistory(summary, overview)).toBe(false)
    expect(suggestNext(summary, overview)).toEqual([])
  })

  it('puts due words first, then the pattern a repeated mix-up points at', () => {
    const summary = summaryWith({
      dueCount: 3,
      typed: { last7: tally(2, 5), previous7: tally(0, 0) },
      confusions: [
        { patternId: 'long-i-igh', expected: 'igh', wrote: 'i_e', count: 4 },
        { patternId: 'long-a-ay', expected: 'ay', wrote: 'ai', count: 1 },
      ],
    })
    const next = suggestNext(summary, overview)
    expect(next[0].kind).toBe('quest')
    expect(next[0].text).toMatch(/3 words are ready/)
    expect(next[1]).toMatchObject({ kind: 'pattern', patternId: 'long-i-igh' })
    // a single slip is not a pattern worth sending anyone to
    expect(next.some((item) => item.patternId === 'long-a-ay')).toBe(false)
    expect(next.length).toBeLessThanOrEqual(3)
    expect(suggestNext(summary, overview)).toEqual(next)
  })

  it('offers the next pattern when there is history but no mix-up', () => {
    const next = suggestNext(summaryWith({ typed: { last7: tally(4, 4), previous7: tally(0, 0) } }), overview)
    expect(next).toHaveLength(1)
    expect(next[0].kind).toBe('pattern')
  })
})

describe('book words', () => {
  it('creates the list on first use and adds to it after', () => {
    const first = addBookWord([], 'delight')
    expect(first.status).toBe('added')
    expect(first.packs).toHaveLength(1)
    expect(first.packs[0].name).toBe('Book words')
    const second = addBookWord(first.packs, 'lantern: The lantern glowed.')
    expect(second.packs).toHaveLength(1)
    expect(second.packs[0].words.map((entry) => entry.word)).toEqual(['delight', 'lantern'])
    expect(second.packs[0].words[1].sentence).toBe('The lantern glowed.')
  })

  it('refuses duplicates, a full list, several words and blanks without changing anything', () => {
    const { packs } = addBookWord([], 'delight')
    expect(addBookWord(packs, 'Delight')).toMatchObject({ status: 'duplicate' })
    expect(addBookWord(packs, 'delight').packs).toBeUndefined()
    expect(addBookWord(packs, 'one, two').status).toBe('many')
    expect(addBookWord(packs, '  ').status).toBe('empty')
    expect(addBookWord(packs, '123').status).toBe('invalid')
    expect(addBookWord(packs, 'a'.repeat(30)).status).toBe('long')
    const full = [{ ...packs[0], words: Array.from({ length: MAX_PACK_WORDS }, (_, at) => ({ word: `w${at}` })) }]
    expect(addBookWord(full, 'lantern').status).toBe('full')
  })

  it('accepts one plausible word and says what is wrong with anything else', () => {
    const { packs } = addBookWord([], 'delight')
    const refused = {
      '': 'empty', '   ': 'empty', 'two words': 'many', 'a': 'short', 'rain!!': 'invalid', 'r2d2': 'invalid',
      "'tis": 'invalid', 'well-': 'invalid', 'xqzvk': 'novowel', 'pfft': 'novowel',
    }
    for (const [text, status] of Object.entries(refused)) {
      const outcome = addBookWord(packs, text)
      expect(outcome.status, text).toBe(status)
      expect(outcome.packs, text).toBeUndefined()
    }
    // Inside a word, an apostrophe (curly from a phone, too) or a hyphen is fine,
    // as is a y standing in for the vowel, and the word: sentence form.
    expect(addBookWord(packs, 'don’t').word).toBe("don't")
    expect(addBookWord(packs, 'well-known').status).toBe('added')
    expect(addBookWord(packs, 'rhythm').status).toBe('added')
    expect(addBookWord(packs, 'ox').status).toBe('added')
    const sentence = addBookWord(packs, 'lantern: The lantern glowed in the dark.')
    expect(sentence.status).toBe('added')
    expect(sentence.entry.sentence).toBe('The lantern glowed in the dark.')
    expect(addBookWord(packs, 'two words: A sentence.').status).toBe('many')
  })

  it('says what it noticed in the word, highlighting the right letters', () => {
    const notice = noticeWord('delight')
    expect(notice.graphemes.join('')).toBe('delight')
    const igh = notice.notes.find((note) => note.patternId === 'long-i-igh')
    expect(igh.text).toBe('delight has igh, one of the spellings of the long i sound')
    expect(notice.graphemes[igh.index]).toBe('igh')
    expect(noticeWord('').notes).toEqual([])
  })

  it('knows when a word is already in the pattern trail', () => {
    expect(noticeWord('delight').curriculum).toBe(true)
    expect(noticeWord('flightless').curriculum).toBe(false)
  })
})

describe('tagging typed-in words', () => {
  it('tags a word with its pattern but never attaches exercise data', () => {
    const entry = buildWordEntry('delight')
    expect(entry.patternId).toBeTruthy()
    expect(entry.familyId).toBeTruthy()
    for (const key of ['graphemes', 'focus', 'options']) expect(entry).not.toHaveProperty(key)
  })

  it('takes a curriculum word\'s tag from the curriculum', () => {
    const authored = patternWord('bright')
    const entry = buildWordEntry('bright')
    expect(entry.patternId).toBe(authored.patternId)
    expect(entry.familyId).toBe(authored.familyId)
  })

  it('leaves a word with no pattern untagged, and old saved words need no tag', () => {
    const entry = buildWordEntry('xyz')
    expect(entry.patternId).toBeUndefined()
    expect(buildPackWords(['xyz'])[0].chunks.join('')).toBe('xyz')
  })
})
