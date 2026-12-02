import { describe, expect, it } from 'vitest'
import {
  EXERCISE_REGISTRY, buildTiles, displayGrapheme, focusIndices, gapOptions, letterFlags, placeTile,
  placedGraphemes, previewSpelling, returnTile, sameIndices, sortMistakeLines, sortSummary, splitSentence, spotAnswer, spotPrompt,
} from './exercises.jsx'
import { joinGraphemes } from './graphemes.js'

const bright = { word: 'bright', sentence: 'The bright sun lit the room.', graphemes: ['b', 'r', 'igh', 't'], focus: 2, distractors: ['brite', 'bryte'], options: ['igh', 'i_e', 'ie', 'y'], kind: 'grapheme' }
const cake = { word: 'cake', graphemes: ['c', 'a_e', 'k'], focus: 1, options: ['a_e', 'ai', 'ay'] }
const seeded = () => 0.3

describe('displayGrapheme', () => {
  it('shows a split digraph with a dash and leaves others alone', () => {
    expect(displayGrapheme('a_e')).toBe('a–e')
    expect(displayGrapheme('igh')).toBe('igh')
  })
})

describe('focus spans', () => {
  it('finds the letters of a plain grapheme', () => {
    expect(focusIndices(bright)).toEqual([2, 3, 4])
  })
  it('finds both halves of a split digraph', () => {
    expect(focusIndices(cake)).toEqual([1, 3])
  })
  it('compares index sets regardless of tap order', () => {
    expect(sameIndices([3, 1], [1, 3])).toBe(true)
    expect(sameIndices([1], [1, 3])).toBe(false)
    expect(sameIndices([1, 2], [1, 3])).toBe(false)
  })
  it('flags focus letters for highlighting', () => {
    expect(letterFlags(cake.graphemes, 1).map((l) => l.focus)).toEqual([false, true, false, true])
  })
})

describe('sound box tiles', () => {
  const tiles = buildTiles(bright, seeded)
  it('has every grapheme plus at most two decoys', () => {
    expect(tiles).toHaveLength(6)
    expect(tiles.filter((t) => t.id.startsWith('g')).map((t) => t.text).sort()).toEqual(['b', 'igh', 'r', 't'])
    expect(tiles.filter((t) => t.id.startsWith('d'))).toHaveLength(2)
  })
  it('never offers a decoy that duplicates a real grapheme', () => {
    const odd = { ...bright, options: ['igh', 'b', 'y', 'b'] }
    const texts = buildTiles(odd, seeded).filter((t) => t.id.startsWith('d')).map((t) => t.text)
    expect(texts).toEqual(['y'])
  })
  it('keeps repeated graphemes distinct by id', () => {
    const ids = buildTiles({ ...bright, word: 'tt', graphemes: ['t', 't'], options: ['t'] }, seeded).map((t) => t.id)
    expect(new Set(ids).size).toBe(2)
  })
  it('fills and returns slots in order', () => {
    let slots = [null, null, null, null]
    slots = placeTile(slots, 'g1')
    slots = placeTile(slots, 'g0')
    expect(slots).toEqual(['g1', 'g0', null, null])
    expect(placeTile(slots, 'g1')).toBe(slots)
    expect(returnTile(slots, 0)).toEqual([null, 'g0', null, null])
  })
  it('spells the word from placed tiles', () => {
    const real = tiles.filter((t) => t.id.startsWith('g'))
    const slots = bright.graphemes.map((_, at) => `g${at}`)
    expect(joinGraphemes(placedGraphemes(slots, real))).toBe('bright')
  })
  it('does not place into a full row', () => {
    expect(placeTile(['a', 'b'], 'c')).toEqual(['a', 'b'])
  })
})

describe('gap previews', () => {
  it('previews a split digraph choice as the whole word', () => {
    expect(previewSpelling(bright, 'i_e')).toBe('brite')
    expect(previewSpelling(bright, 'igh')).toBe('bright')
  })
  it('offers the options, all previewable', () => {
    expect(gapOptions(bright, seeded).sort()).toEqual(['i_e', 'ie', 'igh', 'y'])
  })
  it('drops a split option that has nothing to wrap', () => {
    expect(gapOptions({ ...bright, graphemes: ['b', 'r', 'igh'], options: ['igh', 'i_e'] }, seeded)).toEqual(['igh'])
  })
})

describe('prompts and sentences', () => {
  it('names the sound, or the tricky part', () => {
    expect(spotPrompt(bright, { sound: 'the long i sound' })).toBe('Tap the letters that spell the long i sound')
    expect(spotPrompt({ kind: 'tricky' }, null)).toBe('Tap the tricky part')
  })
  it('splits a sentence around the whole word only', () => {
    expect(splitSentence('The bright sun.', 'bright')).toEqual({ before: 'The ', match: 'bright', after: ' sun.' })
    expect(splitSentence('Brightly lit.', 'bright')).toBeNull()
    expect(splitSentence('Bright start.', 'bright').match).toBe('Bright')
  })
  it('summarises a sort', () => {
    expect(sortSummary(6, 1)).toBe('5/6')
  })
})

describe('exercise registry', () => {
  it('registers every exercise with the shape MODE_REGISTRY uses', () => {
    for (const mode of ['boxes', 'gap', 'spot', 'sort', 'fix', 'build']) {
      const entry = EXERCISE_REGISTRY[mode]
      expect(entry.component, mode).toBeTypeOf('function')
      expect(entry.eyebrow && entry.title && entry.icon, mode).toBeTruthy()
    }
    expect(EXERCISE_REGISTRY.sort.quiet).toBe(true)
  })
})

describe('saying the answer after a miss', () => {
  it('names the letters of the pattern detective in words', () => {
    const family = { sound: 'the long i sound, as in kite' }
    expect(spotAnswer(bright, family)).toBe('The letters i, g and h spell the long i sound in bright.')
    expect(spotAnswer({ ...cake, kind: 'grapheme' }, { sound: 'the long a sound, as in cake' })).toBe('The letters a and e spell the long a sound in cake.')
    const hopping = { word: 'hopping', graphemes: ['h', 'o', 'pp', 'ing'], focus: 2, kind: 'suffix' }
    expect(spotAnswer(hopping)).toBe('The letters p and p are where hopping changes when the ending goes on.')
    const island = { word: 'island', graphemes: ['is', 'l', 'a', 'n', 'd'], focus: 0, kind: 'tricky' }
    expect(spotAnswer(island)).toBe('The letters i and s are the tricky part of island.')
    const kn = { word: 'kite', graphemes: ['k', 'i_e', 't'], focus: 0, kind: 'grapheme' }
    expect(spotAnswer(kn, { sound: 'the k sound' })).toBe('The letter k spells the k sound in kite.')
  })

  it('lists each mis-sorted word with the pile it belongs to', () => {
    expect(sortMistakeLines([{ word: 'making', chose: 'Double the last letter', belongs: 'Drop the e' }]))
      .toEqual(['making goes with Drop the e, not Double the last letter'])
    expect(sortMistakeLines([])).toEqual([])
  })
})
