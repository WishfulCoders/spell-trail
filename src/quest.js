// Words for the tutor's screens: what today's quest covers, what a pattern's
// evidence means, what changed in a session. Pure, so the copy can be tested
// without rendering anything; the components live in Quest.jsx.

import { dayOf } from './game.js'
import { isSplit } from './graphemes.js'
import { PATTERNS, familyById, patternById, wordsForPattern } from './curriculum/index.js'
import { SKILL_STATES } from './tutor.js'

// A split digraph is stored as a_e; on screen it reads a–e, as on the tiles.
export function showGrapheme(text) {
  return String(text || '').split(' ').map((part) => (isSplit(part) ? part.replace('_', '–') : part)).join(' ')
}

// The name a child sees for a pattern: the spelling itself for a grapheme
// pattern (igh, a–e), the convention's own words otherwise.
export function patternName(pattern) {
  if (!pattern) return ''
  return pattern.grapheme ? showGrapheme(pattern.label) : pattern.label
}

// "the long i sound, as in kite" → "the long i sound".
export function soundOf(family) {
  return String(family?.sound || '').split(', as in')[0]
}

// The first word taught for a pattern, for "as in ___".
function exampleOf(pattern) {
  return wordsForPattern(pattern.id, { transfer: false })[0]?.word || ''
}

// Patterns that share a name: ow is the long o in snow and the sound in cow.
const NAMESAKES = (() => {
  const counts = new Map()
  for (const pattern of PATTERNS) counts.set(patternName(pattern), (counts.get(patternName(pattern)) || 0) + 1)
  return new Set(PATTERNS.filter((pattern) => counts.get(patternName(pattern)) > 1).map((pattern) => pattern.id))
})()

// The name for anywhere a pattern is shown without its family beside it: the
// plain name, told apart from a namesake by an example ("ow (as in snow)").
export function patternTitle(patternOrId) {
  const pattern = typeof patternOrId === 'string' ? patternById(patternOrId) : patternOrId
  if (!pattern) return ''
  const name = patternName(pattern)
  const example = NAMESAKES.has(pattern.id) ? exampleOf(pattern) : ''
  return example ? `${name} (as in ${example})` : name
}

// The pattern as a lowercase phrase that reads inside a sentence, for all
// three kinds: "igh for the long i sound", "dropping the e before an ending",
// "tricky words with odd sounds". A grapheme pattern whose sound is named
// after its own spelling ("ow for the ow sound") gets an example, which also
// tells it apart from a namesake.
export function describePattern(patternId) {
  const pattern = patternById(patternId)
  if (!pattern) return ''
  const family = familyById(pattern.familyId)
  if (pattern.kind === 'grapheme' && family?.sound) {
    const name = patternName(pattern)
    const sound = soundOf(family)
    const circular = sound.split(' ').includes(name)
    const example = circular ? exampleOf(pattern) : ''
    return `${name} for ${sound}${example ? `, as in ${example}` : ''}`
  }
  return pattern.phrase || pattern.label.toLowerCase()
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

// What a mission will cover, in one line for the start button's card:
// "3 words to review, then a new pattern: igh for the long i sound". When the
// quest asks fewer review words than are due (the rest wait for the next one)
// it says both numbers, so it agrees with the report's count of what is due.
export function describeMission(mission) {
  const items = mission?.items || []
  if (!items.length) return null
  const review = items.filter((item) => item.review && !item.spotCheck).length
  const checks = items.filter((item) => item.review && item.spotCheck).length
  const due = Math.max(review, Number(mission.dueCount) || 0)
  const focus = mission.focus ? describePattern(mission.focus.patternId) : ''
  const parts = []
  if (review) parts.push(due > review ? `${review} of the ${due} words due for review` : `${plural(review, 'word')} to review`)
  if (checks) parts.push(`a check on ${plural(checks, 'remembered pattern')}`)
  let line = parts.join(' and ')
  if (focus) line = [line, mission.focus.isNew ? `a new pattern: ${focus}` : `more practice on ${focus}`].filter(Boolean).join(', then ')
  if (items.some((item) => item.probe)) line += line ? ', and one new word to try' : 'one new word to try'
  return line ? line[0].toUpperCase() + line.slice(1) : null
}

// Roughly twenty-five seconds an item, which puts an eleven-item mission at
// the five minutes it is designed for.
export function missionMinutes(items) {
  return Math.max(1, Math.round((items?.length || 0) * 0.45))
}

// The pattern's state in words, never colour alone. Transfer is shown as a
// mark of its own (see transferMark), so here it reads the same as retained.
export const STATE_WORDS = {
  new: 'Not started',
  learning: 'Learning',
  practicing: 'Practicing',
  retained: 'Remembered',
  transfer: 'Remembered',
}

// Enough of the evidence to mean something to a child.
export function evidenceLine(evidence) {
  if (!evidence) return ''
  const { state, words, days } = evidence
  if (state === 'new') return evidence.diagnostic === 'passed' ? 'Spelled right in your starting check' : 'Not tried yet'
  if (state === 'learning') return 'Started, not typed on your own yet'
  const spread = days > 1 ? ` on ${days} different days` : ''
  return `Spelled ${plural(words, 'word')} on your own${spread}`
}

// Transfer is its own claim — the pattern carried over to words that were
// never practiced — so it gets its own mark rather than a step on the ladder.
export function transferMark(evidence) {
  const have = evidence?.transfer?.have || 0
  if (!have) return null
  return evidence.transfer.met ? 'Works in new words' : `${plural(have, 'new word')} spelled`
}

// Patterns being worked on now, and the next one the curriculum would open,
// for the short version of the pattern map.
export function patternsInPlay(overview) {
  const all = overview.flatMap((family) => family.patterns.map((pattern) => ({ ...pattern, family })))
  const now = all.filter((pattern) => pattern.state === 'learning' || pattern.state === 'practicing')
  const fresh = all.filter((pattern) => pattern.state === 'new')
  const next = fresh.find((pattern) => pattern.evidence.diagnostic !== 'passed') || fresh[0] || null
  return { now, next }
}

export function groupOverview(overview) {
  const groups = []
  for (const family of overview) {
    let group = groups.find((entry) => entry.name === family.group)
    if (!group) {
      group = { name: family.group, families: [], counts: Object.fromEntries(SKILL_STATES.map((state) => [state, 0])) }
      groups.push(group)
    }
    group.families.push(family)
    for (const pattern of family.patterns) group.counts[pattern.state] += 1
  }
  return groups
}

// "4 patterns · 1 learning · 2 remembered" for a collapsed group.
export function groupSummary(group) {
  const total = group.families.reduce((sum, family) => sum + family.patterns.length, 0)
  const { learning, practicing, retained, transfer } = group.counts
  const parts = [plural(total, 'pattern')]
  if (learning) parts.push(`${learning} learning`)
  if (practicing) parts.push(`${practicing} practicing`)
  if (retained + transfer) parts.push(`${retained + transfer} remembered`)
  return parts.join(' · ')
}

// Two or three words for a pattern's discover card. Never a word the session
// asks, a sort card included: the card comes before the questions, and a word
// spelled out on it would answer its own question before it was asked. Never a
// transfer word either, because those are kept unseen. A pattern always has
// more taught words than a session asks, so the card is never empty.
export function introWords(patternId, items = [], limit = 3) {
  const asked = new Set(items.flatMap((item) => [item.word, ...(item.cards || []).map((card) => card.word)]))
  return wordsForPattern(patternId, { transfer: false }).filter((entry) => !asked.has(entry.word)).slice(0, limit)
}

// A pattern that moved up a step, said in a sentence. Null when nothing moved.
// The pattern goes after a fixed lead, so every kind reads naturally and no
// sentence starts with a lowercase spelling.
export function skillNote(skill) {
  if (!skill) return null
  if (SKILL_STATES.indexOf(skill.after) <= SKILL_STATES.indexOf(skill.before)) return null
  const phrase = describePattern(skill.patternId)
  if (!phrase) return null
  return {
    learning: `You have started on ${phrase}.`,
    practicing: `First word spelled on your own: ${phrase}!`,
    retained: `Remembered across days: ${phrase}.`,
    transfer: `Works in new words too: ${phrase}!`,
  }[skill.after] || null
}

// The first line of the feedback after an answer. A miss is not graded or
// scolded: when the analysis says every sound was there, that is said; when
// it was not, plainly that it was not quite and here is the word.
export function feedbackLead({ mode, isCorrect, unknown = false, analysis = null } = {}) {
  if (mode === 'sort') return isCorrect ? 'All sorted!' : 'Sorted. The mixed-up words are listed above, with where they go.'
  if (isCorrect) return 'You found it!'
  if (unknown) return 'Good asking — here it is.'
  if (analysis?.soundsRight) return 'That sounds right, but this word is spelled another way.'
  return 'Not quite. Here it is.'
}

// What a pattern button says to a screen reader, as sentences: the pattern
// with its sound (so ow and ow are told apart), its state and its evidence.
export function patternButtonLabel(pattern, tag = '') {
  const parts = [`${tag ? `${tag}: ` : ''}Practice ${describePattern(pattern.id) || patternName(pattern)}`]
  parts.push(STATE_WORDS[pattern.state] || '')
  parts.push(evidenceLine(pattern.evidence))
  parts.push(transferMark(pattern.evidence) || '')
  return parts.filter(Boolean).map((part) => `${part}.`).join(' ')
}

// The remembered patterns, by name, in curriculum order: retained ones and
// those that also work in new words (`carries`).
export function rememberedPatterns(overview) {
  return (overview || [])
    .flatMap((family) => family.patterns)
    .filter((pattern) => pattern.state === 'retained' || pattern.state === 'transfer')
    .map((pattern) => ({ id: pattern.id, name: patternTitle(pattern.id), carries: pattern.state === 'transfer' }))
}

export function whenText(days) {
  if (days <= 1) return 'tomorrow'
  return `in ${days} days`
}

// "Comes back in 3 days", only when this answer actually moved the date.
export function comesBack(nextDue, previousDue, now) {
  if (!nextDue || nextDue === previousDue || nextDue <= now) return null
  return `Comes back ${whenText(dayOf(nextDue) - dayOf(now))}`
}

// Keeps the first `before` and the latest `after` for each pattern a session touched.
export function trackSkill(moves, skill) {
  if (!skill?.patternId) return moves
  const earlier = moves[skill.patternId]
  return { ...moves, [skill.patternId]: { patternId: skill.patternId, from: earlier ? earlier.from : skill.before, to: skill.after } }
}

// From { word: due } for the words a session scheduled: how many, and when the
// first of them come back. Null when nothing is scheduled.
export function scheduleSummary(schedule, now) {
  const dues = Object.values(schedule || {}).filter((due) => due > now)
  if (!dues.length) return null
  const firstDay = Math.min(...dues.map(dayOf))
  return {
    count: dues.length,
    nextCount: dues.filter((due) => dayOf(due) === firstDay).length,
    days: Math.max(1, firstDay - dayOf(now)),
  }
}

// Patterns that came out right in the starting-point check, in the order they
// were asked. A pattern counts only if every word asked of it was spelled right.
export function solidPatterns(results) {
  const byPattern = new Map()
  for (const entry of results || []) {
    if (!entry.patternId) continue
    byPattern.set(entry.patternId, (byPattern.get(entry.patternId) ?? true) && entry.isCorrect)
  }
  return [...byPattern.entries()].filter(([, solid]) => solid).map(([patternId]) => patternId)
}
