// "Book words": a word noticed while reading, added in one step to a list of
// its own. It is an ordinary list (same parser, same builder, same cap), so
// everything a list can do — trail, edit, print, written test — works on it.

import { MAX_PACK_WORDS, MAX_WORD_LENGTH, buildPackWords, cleanWord, parseEntries } from './wordgen.js'
import { createPack } from './profiles.js'
import { detectPatterns, segmentWord } from './analysis.js'
import { patternById, familyById, patternWord } from './curriculum/index.js'
import { joinGraphemes } from './graphemes.js'
import { patternName, soundOf } from './quest.js'

export const BOOK_LIST_NAME = 'Book words'

export const isBookPack = (pack) => pack?.name?.trim().toLowerCase() === BOOK_LIST_NAME.toLowerCase()

// Whether what was typed is one plausible word, before anything is cleaned
// away: cleaning would quietly turn "two words" into "twowords" or "rain!!"
// into "rain". Null when it is fine, else the status to report.
//   empty    nothing typed
//   many     more than one word (a space inside)
//   invalid  anything but letters, with an apostrophe or hyphen only inside
//   short    a single letter
//   long     more than MAX_WORD_LENGTH letters
//   novowel  no vowel and no y, so not a word to practice
export function checkBookWord(raw) {
  // Phones type a curly apostrophe; the list form keeps a straight one.
  const word = String(raw ?? '').trim().replace(/[\u2018\u2019]/g, "'")
  if (!word) return 'empty'
  if (/\s/.test(word)) return 'many'
  if (!/^[a-z]+(?:['-][a-z]+)*$/i.test(word)) return 'invalid'
  if (word.replace(/['-]/g, '').length < 2) return 'short'
  if (word.length > MAX_WORD_LENGTH) return 'long'
  if (!/[aeiouy]/i.test(word)) return 'novowel'
  return null
}

// Returns { status, word, entry, packs, packId }. `packs` is the new list of
// packs when something was added, otherwise undefined and nothing changes.
// status: added | duplicate | full | empty | many | invalid | short | long | novowel
// The optional `word: sentence` form still works: only the part before the
// colon has to be one word.
export function addBookWord(packs, text) {
  const entries = parseEntries(String(text ?? '').replace(/[\u2018\u2019]/g, "'"))
  if (!entries.length) return { status: 'empty' }
  if (entries.length > 1) return { status: 'many' }
  const problem = checkBookWord(entries[0].word)
  if (problem) return { status: problem, word: entries[0].word.trim() }
  const word = cleanWord(entries[0].word)
  const [entry] = buildPackWords(entries)
  if (!entry) return { status: word ? 'invalid' : 'empty', word }
  const existing = packs.find(isBookPack)
  if (existing?.words.some((item) => item.word === entry.word)) return { status: 'duplicate', word: entry.word, entry, packId: existing.id }
  if (existing && existing.words.length >= MAX_PACK_WORDS) return { status: 'full', word: entry.word }
  if (existing) {
    return {
      status: 'added', word: entry.word, entry, packId: existing.id,
      packs: packs.map((pack) => (pack === existing ? { ...pack, words: [...pack.words, entry] } : pack)),
    }
  }
  const pack = createPack(BOOK_LIST_NAME, [entry])
  return { status: 'added', word: entry.word, entry, packId: pack.id, packs: [...packs, pack] }
}

const MAX_NOTES = 3

// What the app noticed in a word, said plainly: "delight has igh, one of the
// spellings of the long i sound". `index` is the grapheme to highlight in
// `graphemes`. A curriculum word is shown with its hand-aligned graphemes, the
// ones detectPatterns itself reads; any other word with the best-effort split.
export function noticeWord(raw) {
  const word = cleanWord(raw)
  if (!word) return { word, graphemes: [], notes: [], curriculum: false }
  const authored = patternWord(word)
  const own = authored && joinGraphemes(authored.graphemes) === word ? authored.graphemes : null
  const seen = new Set()
  const notes = []
  for (const found of detectPatterns(word)) {
    // Only what the analyser is sure of is said to a parent; a word whose
    // spelling merely looks like a pattern is still added, just not described.
    if (!found.confident || seen.has(found.patternId)) continue
    const pattern = patternById(found.patternId)
    if (!pattern) continue
    seen.add(found.patternId)
    const family = familyById(found.familyId)
    const text = pattern.kind === 'grapheme' && family?.sound
      ? `${word} has ${patternName(pattern)}, one of the spellings of ${soundOf(family)}`
      : `${word} uses a spelling rule: ${pattern.label.toLowerCase()}`
    notes.push({ patternId: found.patternId, index: found.index, text })
    if (notes.length >= MAX_NOTES) break
  }
  return { word, graphemes: own || segmentWord(word), notes, curriculum: Boolean(authored) }
}
