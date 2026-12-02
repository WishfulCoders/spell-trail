// Words for the grown-up progress report. Pure, so the copy and the
// suggestions can be tested without rendering anything; the page itself is
// Report.jsx. The report is a record of practice, not an assessment, so nothing
// here blends the evidence into one score, and no wording says what a child
// "struggles with".

import { dayOf } from './game.js'
import { ERROR_TAGS } from './analysis.js'
import { describePattern, patternsInPlay, showGrapheme } from './quest.js'
import { MISSION_REVIEW } from './tutor.js'

export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

// Below this many answers a count says too little to compare.
export const MIN_ANSWERS = 3

// A short phrase a parent would use, for each kind of slip the analyser tags.
export const SLIP_PHRASES = {
  alternative_grapheme: 'Used a different spelling for the right sound',
  positional: 'Used a spelling that belongs somewhere else in a word',
  silent_letter: 'Missed or added a silent letter',
  suffix_convention: 'Slipped when adding an ending',
  unstressed_vowel: 'Used the wrong vowel in a quiet syllable',
  homophone: 'Wrote a word that sounds the same',
  omitted: 'Left a letter out',
  added: 'Added an extra letter',
  reordered: 'Put letters in a different order',
  uncertain: 'A different slip from the usual ones',
}

// The most telling tag first; "uncertain" only when it is all there is.
export function describeSlip(tags) {
  const known = (tags || []).filter((tag) => ERROR_TAGS.includes(tag))
  const told = known.filter((tag) => tag !== 'uncertain')
  const pick = told.length ? told[0] : known[0]
  return SLIP_PHRASES[pick] || SLIP_PHRASES.uncertain
}

// "14 of 19 answers right" next to how many different words they were and
// whether it is enough to read anything into. A tally counts answers: one word
// typed on three days is three answers, so calling them words would overstate.
export function describeTally(tally) {
  const total = tally?.total || 0
  const counts = total ? `${tally.correct} of ${plural(total, 'answer')} right` : null
  const distinct = Number(tally?.words) || 0
  const words = total && distinct ? (distinct === 1 ? 'all of the same word' : `${distinct} different words`) : null
  return { counts, words, enough: total >= MIN_ANSWERS, total }
}

function times(count) {
  return count === 1 ? 'once' : count === 2 ? 'twice' : `${count} times`
}

// "Writes i–e where igh is wanted, 4 times", with the pattern it belongs to.
export function describeConfusion(confusion) {
  const wanted = confusion.expected ? showGrapheme(confusion.expected) : null
  const wrote = confusion.wrote ? showGrapheme(confusion.wrote) : null
  let line
  if (wanted && wrote) line = `Writes ${wrote} where ${wanted} is wanted`
  else if (wanted) line = `Leaves out ${wanted}`
  else if (wrote) line = `Writes ${wrote} in place of the usual spelling`
  else line = 'Left this part out'
  return {
    line: `${line}, ${times(confusion.count)}`,
    pattern: describePattern(confusion.patternId),
    patternId: confusion.patternId,
  }
}

export function whenAgo(at, now) {
  const days = dayOf(now) - dayOf(at)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

// `entry` is one of reportSummary's recentMisspellings, which only ever holds
// spellings the child wrote: an "I don't know" is not a misspelling.
export function describeMisspelling(entry, now) {
  return {
    word: entry.word,
    typed: String(entry.answer || '') || null,
    when: whenAgo(entry.at, now),
    slip: describeSlip(entry.tags),
  }
}

// Remembered covers both retained and transfer, as on the pattern map;
// `carriesOver` is how many of those also work in words not practiced.
export function stageCounts(patterns) {
  const count = patterns || {}
  return [
    { id: 'new', label: 'Not started', count: count.new || 0 },
    { id: 'learning', label: 'Learning', count: count.learning || 0 },
    { id: 'practicing', label: 'Practicing', count: count.practicing || 0 },
    { id: 'retained', label: 'Remembered', count: (count.retained || 0) + (count.transfer || 0) },
  ]
}

// True once there is anything at all to show.
export function hasHistory(summary, overview) {
  if (!summary) return false
  const seen = summary.typed.last7.total + summary.typed.previous7.total + summary.delayed.total
    + summary.transfer.total + summary.diagnostic.total
  const started = overview.some((family) => family.patterns.some((pattern) => pattern.state !== 'new'))
  return seen > 0 || started || summary.confusions.length > 0 || summary.recentMisspellings.length > 0 || summary.dueCount > 0
}

export const MAX_SUGGESTIONS = 3

// Two or three things worth doing next, always the same ones for the same
// data: due words first, then the patterns the mix-ups point at, then the
// pattern already in progress that has needed the most help, then the next
// one the curriculum opens. Nothing at all when there is no history.
export function suggestNext(summary, overview) {
  if (!hasHistory(summary, overview)) return []
  const out = []
  const used = new Set()
  if (summary.dueCount > 0) {
    out.push({
      kind: 'quest',
      text: `${plural(summary.dueCount, 'word')} ${summary.dueCount === 1 ? 'is' : 'are'} ready to review. ${
        summary.dueCount > MISSION_REVIEW
          ? `Quests bring them back a few at a time, starting with today's.`
          : `Today's quest brings ${summary.dueCount === 1 ? 'it' : 'them'} back.`}`,
    })
  }
  for (const confusion of summary.confusions) {
    if (out.length >= MAX_SUGGESTIONS || confusion.count < 2 || used.has(confusion.patternId)) continue
    used.add(confusion.patternId)
    out.push({
      kind: 'pattern',
      patternId: confusion.patternId,
      text: `Practice ${describePattern(confusion.patternId)}. ${describeConfusion(confusion).line}.`,
    })
  }
  const inProgress = overview
    .flatMap((family) => family.patterns)
    .filter((pattern) => ['learning', 'practicing'].includes(pattern.state) && !used.has(pattern.id))
    .sort((left, right) => right.evidence.misses - left.evidence.misses
      || right.evidence.lastSeen - left.evidence.lastSeen || left.id.localeCompare(right.id))
  for (const pattern of inProgress) {
    if (out.length >= MAX_SUGGESTIONS) break
    used.add(pattern.id)
    out.push({ kind: 'pattern', patternId: pattern.id, text: `Keep going with ${describePattern(pattern.id)}, which is still in progress.` })
  }
  if (out.length < MAX_SUGGESTIONS && !out.some((entry) => entry.kind === 'pattern')) {
    const { next } = patternsInPlay(overview)
    if (next && !used.has(next.id)) {
      out.push({ kind: 'pattern', patternId: next.id, text: `Try the next pattern, ${describePattern(next.id)}.` })
    }
  }
  return out.slice(0, MAX_SUGGESTIONS)
}
