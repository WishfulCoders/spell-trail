import { describe, expect, it } from 'vitest'
import { FAMILIES, PATTERNS, PATTERN_WORDS, POSITIONS, familySpellings, inPosition, positionOf } from './curriculum/index.js'
import { chunksFor, graphemeSpans, joinGraphemes, swapGrapheme, wellFormed } from './graphemes.js'
import { WORD_TIERS } from './words.js'

const TIER_WORDS = new Set(WORD_TIERS.flatMap((tier) => tier.words.map((entry) => entry.word)))
const KINDS = ['grapheme', 'suffix', 'tricky']
const MIN_TEACH = 6
const MIN_TRANSFER = 2

describe('graphemes', () => {
  it('joins plain graphemes and wraps a split digraph round the next one', () => {
    expect(joinGraphemes(['b', 'r', 'igh', 't'])).toBe('bright')
    expect(joinGraphemes(['c', 'a_e', 'k'])).toBe('cake')
    expect(joinGraphemes(['sh', 'i_e', 'n'])).toBe('shine')
    expect(joinGraphemes(['c', 'a_e', 'k', 's'])).toBe('cakes')
  })

  it('reports which letters each grapheme owns', () => {
    expect(graphemeSpans(['c', 'a_e', 'k'])).toEqual([
      { grapheme: 'c', indices: [0] },
      { grapheme: 'a_e', indices: [1, 3] },
      { grapheme: 'k', indices: [2] },
    ])
    expect(graphemeSpans(['b', 'r', 'igh', 't'])[2].indices).toEqual([2, 3, 4])
  })

  it('refuses a split digraph with nothing to wrap', () => {
    expect(wellFormed(['p', 'l', 'a_e'])).toBe(false)
    expect(swapGrapheme(['p', 'l', 'ay'], 2, 'a_e')).toBeNull()
    expect(joinGraphemes(swapGrapheme(['b', 'r', 'igh', 't'], 2, 'i_e'))).toBe('brite')
  })

  it('makes chunks that rejoin by plain concatenation', () => {
    expect(chunksFor(['c', 'a_e', 'k'])).toEqual(['c', 'ake'])
    expect(chunksFor(['b', 'r', 'igh', 't']).join('')).toBe('bright')
  })
})

describe('curriculum', () => {
  it('gives every family, pattern and word a unique identity', () => {
    const familyIds = FAMILIES.map((family) => family.id)
    const patternIds = PATTERNS.map((pattern) => pattern.id)
    const words = PATTERN_WORDS.map((entry) => entry.word)
    expect(new Set(familyIds).size).toBe(familyIds.length)
    expect(new Set(patternIds).size).toBe(patternIds.length)
    const repeated = words.filter((word, index) => words.indexOf(word) !== index)
    expect(repeated).toEqual([])
  })

  it('describes every family and pattern', () => {
    for (const family of FAMILIES) {
      expect(family.id, 'family id').toMatch(/^[a-z][a-z0-9_-]*$/)
      expect(KINDS, family.id).toContain(family.kind)
      for (const field of ['group', 'label', 'sound']) expect(family[field], `${family.id}.${field}`).toBeTruthy()
      expect(family.patterns.length, family.id).toBeGreaterThan(0)
      for (const pattern of family.patterns) {
        expect(pattern.id.startsWith(`${family.id}-`), pattern.id).toBe(true)
        expect(pattern.label, pattern.id).toBeTruthy()
        expect(pattern.tip, pattern.id).toBeTruthy()
        if (family.kind === 'grapheme') expect(pattern.grapheme, pattern.id).toBeTruthy()
      }
    }
  })

  it('has enough words to teach each pattern and enough held back to test transfer', () => {
    for (const pattern of PATTERNS) {
      const teach = pattern.words.filter((entry) => !entry.transfer)
      const transfer = pattern.words.filter((entry) => entry.transfer)
      expect(teach.length, `${pattern.id} teach words`).toBeGreaterThanOrEqual(MIN_TEACH)
      expect(transfer.length, `${pattern.id} transfer words`).toBeGreaterThanOrEqual(MIN_TRANSFER)
    }
  })

  it('aligns every word to graphemes that spell it', () => {
    for (const entry of PATTERN_WORDS) {
      expect(entry.word, entry.word).toMatch(/^[a-z]+$/)
      expect(wellFormed(entry.graphemes), `${entry.word} graphemes`).toBe(true)
      expect(joinGraphemes(entry.graphemes), entry.word).toBe(entry.word)
      expect(entry.chunks.join(''), `${entry.word} chunks`).toBe(entry.word)
      expect(Number.isInteger(entry.focus) && entry.focus >= 0 && entry.focus < entry.graphemes.length, `${entry.word} focus`).toBe(true)
    }
  })

  it('points a grapheme word at the spelling its pattern teaches', () => {
    for (const entry of PATTERN_WORDS.filter((word) => word.kind === 'grapheme')) {
      const pattern = PATTERNS.find((candidate) => candidate.id === entry.patternId)
      expect(entry.graphemes[entry.focus], `${entry.word} focus`).toBe(pattern.grapheme)
    }
  })

  it('carries a sentence that uses the word', () => {
    for (const entry of PATTERN_WORDS) {
      expect(new RegExp(`\\b${entry.word}\\b`, 'i').test(entry.sentence), `${entry.word}: ${entry.sentence}`).toBe(true)
    }
  })

  it('offers two misspellings that are not words themselves', () => {
    const real = new Set([...PATTERN_WORDS.map((entry) => entry.word), ...TIER_WORDS])
    for (const entry of PATTERN_WORDS) {
      expect(entry.distractors, entry.word).toHaveLength(2)
      expect(new Set(entry.distractors).size, `${entry.word} distractors repeat`).toBe(2)
      for (const decoy of entry.distractors) {
        expect(decoy, `${entry.word} decoy`).toMatch(/^[a-z]+$/)
        expect(decoy, `${entry.word} decoy`).not.toBe(entry.word)
        expect(real.has(decoy), `${entry.word} decoy "${decoy}" is a real word`).toBe(false)
        expect((entry.homophones || []).includes(decoy), `${entry.word} decoy "${decoy}" is a homophone`).toBe(false)
      }
    }
  })

  it('always has another spelling to offer for the focus slot', () => {
    for (const entry of PATTERN_WORDS) {
      expect(entry.options[0], entry.word).toBe(entry.graphemes[entry.focus])
      expect(entry.options.length, `${entry.word} options`).toBeGreaterThanOrEqual(2)
      for (const alternative of entry.options.slice(1)) {
        const spelled = joinGraphemes(swapGrapheme(entry.graphemes, entry.focus, alternative))
        expect(spelled, `${entry.word} option ${alternative}`).not.toBe(entry.word)
      }
    }
  })

  it('gives suffix and tricky words their own alternatives', () => {
    for (const entry of PATTERN_WORDS.filter((word) => word.kind !== 'grapheme')) {
      expect((entry.alts || []).length, `${entry.word} alts`).toBeGreaterThanOrEqual(2)
    }
    for (const entry of PATTERN_WORDS.filter((word) => word.kind === 'suffix')) {
      expect(entry.base, `${entry.word} base`).toMatch(/^[a-z]+$/)
      expect(entry.suffix, `${entry.word} suffix`).toMatch(/^[a-z]+$/)
    }
  })

  it('keeps every word of a positioned pattern in that position', () => {
    for (const family of FAMILIES) {
      if (family.position !== undefined) expect(POSITIONS, `${family.id} position`).toContain(family.position)
      for (const pattern of family.patterns) {
        if (pattern.position !== undefined) expect(POSITIONS, `${pattern.id} position`).toContain(pattern.position)
        const position = positionOf(pattern, family)
        if (!position) continue
        for (const entry of pattern.words) {
          expect(inPosition(entry.graphemes, entry.focus, position), `${entry.word}: ${entry.graphemes[entry.focus]} at the ${position}`).toBe(true)
        }
      }
    }
  })

  it('positions every family whose sound is defined by where it sits', () => {
    for (const family of FAMILIES) {
      const said = family.sound.match(/at the (start|end) of a word/)
      if (said) expect(family.position, family.id).toBe(said[1])
    }
    const positioned = PATTERNS.filter((pattern) => pattern.position).map((pattern) => pattern.id)
    for (const id of ['k-end-k', 'k-end-ck', 'k-end-c', 'ch-end-ch', 'ch-end-tch', 'j-end-dge', 'j-end-ge', 'final-l-le', 'shun-tion', 'able-ible-ible', 'silent-k-kn', 'silent-w-wr']) {
      expect(positioned, id).toContain(id)
    }
  })

  it('reads a position as the start or end of the word, allowing a prefix or an inflection', () => {
    expect(inPosition(['k', 'i_e', 't'], 0, 'end')).toBe(false)
    expect(inPosition(['m', 'i', 'l', 'k'], 3, 'end')).toBe(true)
    expect(inPosition(['c', 'a', 'tch', 'e', 's'], 2, 'end')).toBe(true)
    expect(inPosition(['t', 'i', 'ck', 'e', 't'], 2, 'end')).toBe(false)
    expect(inPosition(['kn', 'o', 't'], 0, 'start')).toBe(true)
    expect(inPosition(['u', 'n', 'kn', 'ow', 'n'], 2, 'start')).toBe(true)
    expect(inPosition(['a', 'kn', 'o', 't'], 1, 'start')).toBe(false)
    expect(inPosition(['a', 'b'], 0, null)).toBe(true)
  })

  it('lists more than one spelling for every grapheme family', () => {
    for (const family of FAMILIES.filter((candidate) => candidate.kind === 'grapheme')) {
      expect(familySpellings(family).length, family.id).toBeGreaterThanOrEqual(2)
    }
  })
})
