// The pattern curriculum: spelling patterns grouped into families of spellings
// that compete for the same job, each with hand-checked words.
//
// ── Shape ────────────────────────────────────────────────────────────────────
//
// family  { id, group, label, sound, kind, also?, position?, patterns }
//   id        kebab-case, unique                       'long-i'
//   group     heading on the pattern map               'Long vowels'
//   label     short name                               'Long i'
//   sound     child-facing, finishes "…spells ___"     'the long i sound, as in kite'
//   kind      'grapheme'  every pattern is one spelling of the family's sound
//             'suffix'    every pattern is a convention for adding an ending
//             'tricky'    every pattern is a set of words with an unexpected part
//   also      other real spellings of the same sound that are not taught as
//             patterns here; they only widen the pool of plausible wrong choices
//   position  'start' | 'end', only for a family defined by where in a word it
//             applies (k at the end, silent k at the start). Every pattern in
//             the family inherits it. See `inPosition` for what counts.
//
// pattern { id, label, tip, grapheme?, phrase?, position?, words }
//   id        kebab-case, unique, starts with the family id   'long-i-igh'
//   grapheme  required when kind is 'grapheme'                'igh'
//   label     what the child sees on the map                  'igh'
//   phrase    required when kind is 'suffix' or 'tricky': the pattern as a
//             lowercase phrase that reads inside a sentence ("You have started
//             on ___", "a new pattern: ___")   'dropping the e before an ending'
//             A grapheme pattern's phrase is built from its spelling and sound.
//   tip       one or two short sentences, written as a tendency ("usually",
//             "most often"), never as a rule that always holds
//   position  as on the family, for one spelling of a sound whose other
//             spellings can go anywhere ('ore' ends a word; 'or' need not).
//             Overrides the family's. Set it only where it is clearly true:
//             detectPatterns will not find the pattern anywhere else, so a
//             position that is merely usual hides real matches
//   words     at least 6 to teach and at least 2 marked `transfer: true`; in a
//             positioned pattern every word has its focus in that position
//
// word    { word, sentence, graphemes, focus, distractors, transfer?, homophones?,
//           alts?, note?, base?, suffix? }
//   word         lowercase letters only
//   sentence     contains the word; makes the meaning clear enough to tell it
//                from a homophone
//   graphemes    one entry per sound; joinGraphemes(graphemes) === word. A split
//                digraph is 'a_e' and wraps the next grapheme (see graphemes.js)
//   focus        index into graphemes of the part this pattern is about
//   distractors  exactly two plausible misspellings that are NOT real words
//   transfer     reserved: never taught, only ever asked cold to see whether the
//                pattern carries over to a word the child has not practiced
//   homophones   real words that sound the same (sight → site, cite)
//   alts         what to offer for the focus slot instead of the right part,
//                and it means two different things depending on the kind:
//                  'grapheme' and 'tricky' words: other plausible spellings of
//                  the same sound (said: e, ay). Optional for 'grapheme' words,
//                  where it replaces the family's own spellings when those do
//                  not fit; required (at least 2) for 'tricky' words
//                  'suffix' words: wrong joins, the base and ending put
//                  together the wrong way (running: n, ne for runing, runeing).
//                  They do not spell the sound, so the error analyser does not
//                  treat them as sound-alike spellings. Required (at least 2)
//   note         one short child-facing clue about this word in particular
//   base/suffix  'suffix' words only: hop + ing
//
// ── What callers use ─────────────────────────────────────────────────────────
//
// PATTERN_WORDS is the flat list. Each entry is the authored word plus
// patternId, familyId, kind, `chunks` (so the older trail modes can ask it) and
// `options` — the focus grapheme first, then the plausible alternatives that
// neither spell the word nor land on a real one.

import { chunksFor, graphemeSpans, isSplit, joinGraphemes, swapGrapheme } from '../graphemes.js'
import { FAMILIES as VOWEL_FAMILIES } from './vowels.js'
import { FAMILIES as CONVENTION_FAMILIES } from './conventions.js'

export const FAMILIES = [...VOWEL_FAMILIES, ...CONVENTION_FAMILIES]

export const POSITIONS = ['start', 'end']

// A pattern's own position, else its family's, else null (anywhere).
export function positionOf(pattern, family) {
  return pattern?.position || family?.position || null
}

// What may come before a 'start' pattern or after an 'end' one and still
// leave it there. A prefix starts a new word part (un|known, re|write), and an
// inflection is the same word with an ending on (catch|es, stor|ed, think|ing):
// the convention belongs to the word underneath.
const PREFIXES = ['un', 're']
const INFLECTIONS = ['s', 'es', 'd', 'ed', 'ing', 'er', 'ers']

// Whether the grapheme at `index` sits where `position` says.
export function inPosition(graphemes, index, position) {
  if (!position) return true
  const span = graphemeSpans(graphemes)[index]
  if (!span) return false
  const spelled = joinGraphemes(graphemes)
  const before = spelled.slice(0, span.indices[0])
  const after = spelled.slice(span.indices[span.indices.length - 1] + 1)
  if (position === 'start') return before === '' || PREFIXES.includes(before)
  if (position === 'end') return after === '' || INFLECTIONS.includes(after)
  return false
}

export const PATTERNS = FAMILIES.flatMap((family) => family.patterns.map((pattern) => {
  const position = positionOf(pattern, family)
  return {
    ...pattern,
    familyId: family.id,
    kind: family.kind,
    ...(position ? { position } : {}),
  }
}))

const FAMILY_BY_ID = new Map(FAMILIES.map((family) => [family.id, family]))
const PATTERN_BY_ID = new Map(PATTERNS.map((pattern) => [pattern.id, pattern]))

export function familyById(id) {
  return FAMILY_BY_ID.get(id) || null
}

export function patternById(id) {
  return PATTERN_BY_ID.get(id) || null
}

// Every spelling the family's sound can take, taught or not.
export function familySpellings(family) {
  if (!family) return []
  const taught = family.patterns.map((pattern) => pattern.grapheme).filter(Boolean)
  return [...new Set([...taught, ...(family.also || [])])]
}

const AUTHORED = FAMILIES.flatMap((family) => family.patterns.flatMap((pattern) => pattern.words.map((entry) => entry.word)))
const REAL_WORDS = new Set(AUTHORED)

export const MAX_OPTIONS = 4

// The focus grapheme followed by the alternatives worth offering. An
// alternative is dropped when it cannot be spelled in that slot, when it spells
// the word anyway, or when it lands on a real word — a homophone, or another
// word in the curriculum — because then the "wrong" choice would not be wrong.
export function focusOptions(entry, family) {
  const target = entry.graphemes[entry.focus]
  const pool = entry.alts?.length ? entry.alts : familySpellings(family)
  const blocked = new Set([entry.word, ...(entry.homophones || [])])
  const options = [target]
  for (const alternative of pool) {
    if (options.includes(alternative)) continue
    const swapped = swapGrapheme(entry.graphemes, entry.focus, alternative)
    if (!swapped) continue
    const spelled = joinGraphemes(swapped)
    if (blocked.has(spelled) || REAL_WORDS.has(spelled)) continue
    options.push(alternative)
    if (options.length >= MAX_OPTIONS) break
  }
  return options
}

// The older fill-the-gap mode hides one chunk and offers other chunks for it,
// so its decoys are the same alternatives written out as that chunk would be.
function legacyBlank(entry, chunks, options) {
  const target = entry.graphemes[entry.focus]
  let at = 0
  for (let index = 0; index < entry.focus; index += 1) {
    // A split digraph and the grapheme it wraps share one chunk.
    if (!(index > 0 && isSplit(entry.graphemes[index - 1]))) at += 1
  }
  if (entry.focus > 0 && isSplit(entry.graphemes[entry.focus - 1])) return null
  const wrapped = isSplit(target) ? entry.graphemes[entry.focus + 1] : ''
  const decoys = options.slice(1)
    .filter((alternative) => !isSplit(alternative))
    .map((alternative) => `${alternative}${wrapped}`)
    .filter((decoy) => decoy !== chunks[at])
  return decoys.length >= 2 ? { at, options: decoys.slice(0, 2) } : null
}

function flatten(entry, pattern, family) {
  const chunks = chunksFor(entry.graphemes)
  const options = focusOptions(entry, family)
  const blank = legacyBlank(entry, chunks, options)
  return {
    ...entry,
    patternId: pattern.id,
    familyId: family.id,
    kind: family.kind,
    transfer: Boolean(entry.transfer),
    chunks,
    options,
    ...(blank ? { blank } : {}),
  }
}

export const PATTERN_WORDS = FAMILIES.flatMap((family) => family.patterns.flatMap((pattern) => (
  pattern.words.map((entry) => flatten(entry, pattern, family))
)))

const WORD_BY_SPELLING = new Map(PATTERN_WORDS.map((entry) => [entry.word, entry]))

export function patternWord(word) {
  return WORD_BY_SPELLING.get(word) || null
}

export function wordsForPattern(patternId, { transfer = null } = {}) {
  return PATTERN_WORDS.filter((entry) => entry.patternId === patternId
    && (transfer === null || entry.transfer === transfer))
}
