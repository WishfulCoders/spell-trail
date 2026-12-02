// Error analysis: when a child's spelling is wrong, work out what kind of slip
// it was, so the feedback can say something specific and kind instead of just
// "wrong".
//
// It works on grapheme alignments, not raw edit distance: edit distance can say
// where two spellings differ but never why. The core is a table of sounds and
// the graphemes that can spell each. From the word's graphemes it builds the
// spellings that would still sound right — one or two graphemes swapped for
// another spelling of the same sound — and an attempt found among them is a
// choice between real spellings (brite for bright), not a failure to hear the
// word. Anything else falls back to a letter alignment, which can only name
// mechanical slips: a letter left out, added, or two swapped.
//
// Every judgement here is a heuristic about English, so it errs towards saying
// less. A wrong "you got every sound" is worse than a plain "this one is
// spelled …", so ambiguous graphemes are read one way and the rest is missed
// rather than over-credited.

import { graphemeSpans, isSplit, joinGraphemes, wellFormed } from './graphemes.js'
import { PATTERNS, PATTERN_WORDS, familyById, familySpellings, inPosition, patternWord } from './curriculum/index.js'
import { WORD_TIERS } from './words.js'

export const ERROR_TAGS = [
  'alternative_grapheme',
  'positional',
  'silent_letter',
  'suffix_convention',
  'unstressed_vowel',
  'homophone',
  'omitted',
  'added',
  'reordered',
  'uncertain',
]

// ── Letters ──────────────────────────────────────────────────────────────────

const VOWELS = new Set(['a', 'e', 'i', 'o', 'u'])
const isLetter = (ch) => typeof ch === 'string' && ch.length === 1 && ch >= 'a' && ch <= 'z'
const isVowel = (ch) => VOWELS.has(ch)
const isConsonant = (ch) => isLetter(ch) && !isVowel(ch)
const isSingleVowel = (grapheme) => typeof grapheme === 'string' && grapheme.length === 1 && isVowel(grapheme)
const isDouble = (grapheme) => grapheme.length === 2 && grapheme[0] === grapheme[1] && isConsonant(grapheme[0])

// ── Segmenting ───────────────────────────────────────────────────────────────

// Endings a silent-letter grapheme may still sit before: sign → signs, signed.
const ENDINGS = new Set(['', 's', 'ed', 'ing', 'er', 'ers'])
// What may follow the e of a split digraph and leave it a split: cakes, hoped,
// lovely. Longer tails (water, never) are usually a new syllable instead.
const SPLIT_TAILS = new Set(['', 's', 'd', 'ly', 'ful', 'ness', 'less', 'ment'])

const TABLE = new Set([
  'eigh', 'ough', 'augh', 'tion', 'sion', 'ture',
  'tch', 'dge', 'igh', 'que', 'ear', 'eer', 'air', 'eir', 'are', 'ere', 'ire', 'ore', 'ure', 'our', 'oar', 'oor',
  'th', 'sh', 'ch', 'ck', 'ph', 'wh', 'ng', 'kn', 'wr', 'qu', 'gn', 'mb', 'bt', 'mn', 'gh', 'le',
  'ai', 'ay', 'ee', 'ea', 'ie', 'ei', 'ey', 'oa', 'oe', 'oo', 'ou', 'ow', 'oi', 'oy', 'au', 'aw', 'ew', 'ue', 'ui',
  'ar', 'er', 'ir', 'or', 'ur',
])
const R_VOWELS = new Set(['ar', 'er', 'ir', 'or', 'ur'])
const R_E = new Set(['are', 'ere', 'ire', 'ore', 'ure'])

// Where a table grapheme may stand inside a run of letters. kn only starts a
// word and mb only ends one; an r-controlled pair before a vowel is really the
// r starting the next syllable (ve|ry, not v|er|y).
function fits(grapheme, run, at) {
  const before = run.slice(0, at)
  const rest = run.slice(at + grapheme.length)
  const atStart = at === 0
  if (R_VOWELS.has(grapheme)) return !(rest[0] === 'r' || rest[0] === 'y' || isVowel(rest[0]))
  if (R_E.has(grapheme)) return rest === '' || rest === 's' || rest === 'd'
  switch (grapheme) {
    case 'kn': case 'wr': case 'gh': return atStart
    case 'gn': return atStart || ENDINGS.has(rest)
    case 'mb': case 'bt': return ENDINGS.has(rest)
    case 'mn': case 'que': return rest === '' || rest === 's'
    case 'le': return (rest === '' || rest === 's') && isConsonant(before.slice(-1))
    case 'tion': case 'sion': case 'ture': return !atStart
    default: return true
  }
}

function longestMatch(run, at) {
  for (let size = 4; size >= 2; size -= 1) {
    const piece = run.slice(at, at + size)
    if (piece.length === size && TABLE.has(piece) && fits(piece, run, at)) return piece
  }
  const pair = run.slice(at, at + 2)
  if (pair.length === 2 && isDouble(pair) && !'hwyxjq'.includes(pair[0])) return pair
  return run[at]
}

// A vowel, one consonant grapheme, then an e that ends the word (or comes
// before a light ending) is read as a split digraph: c | a_e | k.
function splitAt(run, at) {
  const lead = run[at]
  const leads = isVowel(lead) || (lead === 'y' && at > 0 && isConsonant(run[at - 1]))
  if (!leads) return null
  const wrapped = run.startsWith('th', at + 1) ? 'th' : run[at + 1]
  if (!wrapped) return null
  if (wrapped.length === 1 && (!isConsonant(wrapped) || 'rwxyh'.includes(wrapped))) return null
  const e = at + 1 + wrapped.length
  if (run[e] !== 'e' || !SPLIT_TAILS.has(run.slice(e + 1))) return null
  return { split: `${lead}_e`, wrapped, next: e + 1 }
}

function segmentRun(run) {
  const out = []
  let at = 0
  while (at < run.length) {
    const piece = longestMatch(run, at)
    const split = piece.length === 1 ? splitAt(run, at) : null
    if (split) {
      out.push(split.split, split.wrapped)
      at = split.next
    } else {
      out.push(piece)
      at += piece.length
    }
  }
  return out
}

// Best-effort graphemes for a word with no hand alignment. Anything that is not
// a lowercase letter (an apostrophe, a hyphen, a stray capital) stands alone,
// which is what keeps the result rejoining to the exact input.
export function segmentWord(word) {
  const text = typeof word === 'string' ? word : String(word ?? '')
  const out = []
  let run = ''
  for (const ch of text) {
    if (isLetter(ch)) {
      run += ch
      continue
    }
    if (run) out.push(...segmentRun(run))
    run = ''
    out.push(ch)
  }
  if (run) out.push(...segmentRun(run))
  return joinGraphemes(out) === text ? out : Array.from(text)
}

// ── Sounds ───────────────────────────────────────────────────────────────────

// Each sound with the graphemes that can spell it. Order matters where a
// grapheme spells more than one sound: the first listed is its usual reading.
// `name` finishes "This word spells its ___".
const SOUNDS = {
  long_a: { name: 'long a', spellings: ['a_e', 'ai', 'ay', 'eigh', 'ei', 'ey', 'a'] },
  long_e: { name: 'long e', spellings: ['ee', 'ea', 'e_e', 'ie', 'ei', 'ey', 'y', 'e'] },
  long_i: { name: 'long i', spellings: ['igh', 'i_e', 'ie', 'y', 'y_e', 'i'] },
  long_o: { name: 'long o', spellings: ['o_e', 'oa', 'ow', 'oe', 'o', 'ough'] },
  long_oo: { name: 'oo sound', spellings: ['oo', 'ew', 'ue', 'u_e', 'ou', 'ui', 'u'] },
  long_u: { name: 'long u', spellings: ['u_e', 'ew', 'ue', 'u'] },
  short_oo: { name: 'oo sound', spellings: ['oo', 'u', 'ou'] },
  short_a: { name: 'short a', spellings: ['a'] },
  short_e: { name: 'short e', spellings: ['e', 'ea'] },
  short_i: { name: 'short i', spellings: ['i', 'y'] },
  short_o: { name: 'short o', spellings: ['o', 'a'] },
  short_u: { name: 'short u', spellings: ['u', 'o', 'ou'] },
  ow: { name: 'ow sound', spellings: ['ow', 'ou', 'ough'] },
  oi: { name: 'oi sound', spellings: ['oi', 'oy'] },
  aw: { name: 'aw sound', spellings: ['aw', 'au', 'augh', 'a'] },
  ar: { name: 'ar sound', spellings: ['ar'] },
  er: { name: 'er sound', spellings: ['er', 'ir', 'ur', 'ear', 'or'] },
  or: { name: 'or sound', spellings: ['or', 'ore', 'oar', 'our', 'oor', 'ar'] },
  air: { name: 'air sound', spellings: ['air', 'are', 'ear', 'ere', 'eir'] },
  eer: { name: 'eer sound', spellings: ['eer', 'ear', 'ere', 'ier'] },
  ire: { name: 'ire sound', spellings: ['ire', 'yre'] },
  ure: { name: 'ure sound', spellings: ['ure', 'oor'] },
  b: { name: 'b sound', spellings: ['b', 'bb'] },
  d: { name: 'd sound', spellings: ['d', 'dd'] },
  f: { name: 'f sound', spellings: ['f', 'ff', 'ph', 'gh'] },
  g: { name: 'g sound', spellings: ['g', 'gg', 'gh'] },
  h: { name: 'h sound', spellings: ['h'] },
  j: { name: 'j sound', spellings: ['j', 'g', 'ge', 'dge'] },
  k: { name: 'k sound', spellings: ['c', 'k', 'ck', 'ch', 'que'] },
  l: { name: 'l sound', spellings: ['l', 'll'] },
  m: { name: 'm sound', spellings: ['m', 'mm', 'mb', 'mn'] },
  n: { name: 'n sound', spellings: ['n', 'nn', 'kn', 'gn'] },
  p: { name: 'p sound', spellings: ['p', 'pp'] },
  r: { name: 'r sound', spellings: ['r', 'rr', 'wr'] },
  s: { name: 's sound', spellings: ['s', 'ss', 'c', 'ce', 'se'] },
  t: { name: 't sound', spellings: ['t', 'tt', 'bt'] },
  v: { name: 'v sound', spellings: ['v', 've'] },
  w: { name: 'w sound', spellings: ['w', 'wh'] },
  y_cons: { name: 'y sound', spellings: ['y'] },
  z: { name: 'z sound', spellings: ['z', 'zz', 's', 'se', 'ze'] },
  ch: { name: 'ch sound', spellings: ['ch', 'tch'] },
  sh: { name: 'sh sound', spellings: ['sh'] },
  th: { name: 'th sound', spellings: ['th'] },
  ng: { name: 'ng sound', spellings: ['ng'] },
  ks: { name: 'ks sound', spellings: ['x', 'cks', 'ks'] },
  kw: { name: 'kw sound', spellings: ['qu', 'kw'] },
  shun: { name: 'shun sound', spellings: ['tion', 'sion', 'cian', 'shun'] },
  cher: { name: 'cher sound', spellings: ['ture', 'cher'] },
  ul: { name: 'ending sound', spellings: ['le', 'el', 'al', 'il'] },
  silent_e: { name: null, spellings: [''] },
  schwa: { name: null, spellings: [] },
}

const SOUNDS_BY_GRAPHEME = new Map()
for (const [sound, { spellings }] of Object.entries(SOUNDS)) {
  for (const spelling of spellings) {
    if (!spelling) continue
    if (!SOUNDS_BY_GRAPHEME.has(spelling)) SOUNDS_BY_GRAPHEME.set(spelling, [])
    SOUNDS_BY_GRAPHEME.get(spelling).push(sound)
  }
}

// Graphemes with a letter that makes no sound of its own, and the spelling a
// child who spells by ear would write instead.
const SILENT = {
  kn: { sounded: 'n', silent: 'k' },
  gn: { sounded: 'n', silent: 'g' },
  wr: { sounded: 'r', silent: 'w' },
  mb: { sounded: 'm', silent: 'b' },
  bt: { sounded: 't', silent: 'b' },
  mn: { sounded: 'm', silent: 'n' },
}

function view(graphemes) {
  return { graphemes, spans: graphemeSpans(graphemes), spelled: joinGraphemes(graphemes) }
}

// The letters either side of a grapheme within its run of letters.
function around(target, index) {
  const indices = target.spans[index].indices
  const first = indices[0]
  const last = indices[indices.length - 1]
  const before = target.spelled.slice(0, first).match(/[a-z]*$/)[0]
  const after = target.spelled.slice(last + 1).match(/^[a-z]*/)[0]
  return { before, after, atStart: before === '', atEnd: after === '' }
}

function vowelish(graphemes, index) {
  const grapheme = graphemes[index]
  if (isSplit(grapheme)) return true
  if (grapheme === 'e' && index > 0 && index === graphemes.length - 1) return false
  if (grapheme === 'y') return index > 0
  return /^[aeiou]/.test(grapheme) || grapheme === 'le' || grapheme === 'tion' || grapheme === 'sion' || grapheme === 'ture'
}

function otherVowels(target, index) {
  return target.graphemes.some((_, at) => at !== index && vowelish(target.graphemes, at))
}

// A single vowel letter is short unless something opens it: the end of the
// word (go), another vowel straight after (lion), or the few clusters that
// lengthen it (sign, find, cold).
function singleVowel(letter, before, after, atEnd) {
  if (letter === 'a') {
    if (/^(ll|l[kt])/.test(after)) return ['aw', 'short_a']
    if (/(w|qu)$/.test(before) && !/^(ck|g|x|ng|nk)/.test(after)) return ['short_o', 'short_a']
  }
  if (atEnd) return { a: ['schwa'], e: ['long_e'], i: ['long_i', 'long_e'], o: ['long_o', 'long_oo'], u: ['long_oo', 'long_u'] }[letter]
  if (isVowel(after[0])) return { a: ['long_a'], e: ['long_e'], i: ['long_i'], o: ['long_o'], u: ['long_u', 'long_oo'] }[letter]
  if (letter === 'i' && /^(gn|gh|nd|ld)/.test(after)) return ['long_i', 'short_i']
  if (letter === 'o' && /^(ld|lt)/.test(after)) return ['long_o', 'short_o']
  if (letter === 'o' && /^(st|ll)/.test(after)) return ['short_o', 'long_o']
  if (letter === 'u' && /[pbf]$/.test(before) && /^(ll|sh|t$)/.test(after)) return ['short_oo', 'short_u']
  return [`short_${letter}`]
}

// The sounds a grapheme makes where it stands, its usual reading first.
function soundsOf(target, index) {
  const grapheme = target.graphemes[index]
  const { before, after, atStart, atEnd } = around(target, index)
  const next = after[0] || ''
  const soft = /^[eiy]/.test(after)
  switch (grapheme) {
    case 'c': return soft ? ['s'] : ['k']
    case 'cc': return soft ? ['ks'] : ['k']
    case 'g':
      if (/^e[sd]?$/.test(after)) return ['j']
      return soft ? ['g', 'j'] : ['g']
    case 'ch': return before.endsWith('s') || /^[rl]/.test(after) ? ['k'] : ['ch']
    case 'gh': return atStart ? ['g'] : ['f']
    case 's': return isVowel(before.slice(-1)) && (atEnd || isVowel(next)) ? ['s', 'z'] : ['s']
    case 'y':
      if (atStart) return ['y_cons']
      if (atEnd) return otherVowels(target, index) ? ['long_e'] : ['long_i']
      return ['short_i']
    case 'e':
      if (atEnd && otherVowels(target, index)) return ['silent_e']
      return singleVowel('e', before, after, atEnd)
    case 'a': case 'i': case 'o': case 'u':
      return singleVowel(grapheme, before, after, atEnd)
    case 'ow': return ['long_o', 'ow']
    case 'ea': return /^(d|th|lth|sure|ther|vy|ant|lous)/.test(after) ? ['short_e', 'long_e'] : ['long_e']
    case 'oo':
      if (next === 'k') return ['short_oo']
      return next === 'd' || next === 't' ? ['long_oo', 'short_oo'] : ['long_oo']
    case 'ou':
      if (atEnd) return ['long_oo']
      if (/^ld/.test(after)) return ['short_oo']
      return /^(ch|ng|ble|ple|ntry|sin)/.test(after) ? ['short_u', 'ow'] : ['ow']
    case 'ough':
      if (atEnd) return ['long_o', 'long_oo', 'ow']
      return next === 't' ? ['aw'] : ['long_o']
    case 'ie':
      if (atEnd) return ['long_i']
      return /^nd/.test(after) ? ['short_e'] : ['long_e']
    case 'ei': return ['long_e', 'long_a']
    case 'ey':
      if (!atEnd) return ['long_a']
      return otherVowels(target, index) ? ['long_e'] : ['long_a', 'long_e']
    case 'ear': return isConsonant(next) ? ['er'] : ['eer', 'air']
    case 'ere': return ['eer', 'air']
    case 'ar': return /(w|qu)$/.test(before) ? ['or'] : ['ar']
    case 'or': return before.endsWith('w') ? ['er', 'or'] : ['or']
    default: return SOUNDS_BY_GRAPHEME.get(grapheme) || []
  }
}

// Whether a spelling can stand in this slot at all. A failure here means the
// swap would not read as the word, so it is never credited as sounding right.
function allowed(grapheme, target, index) {
  const { before, after, atStart, atEnd } = around(target, index)
  const prev = target.graphemes[index - 1]
  if (isDouble(grapheme)) return isSingleVowel(prev)
  switch (grapheme) {
    case 'kn': case 'wr': return atStart
    case 'gn': return atStart || ENDINGS.has(after)
    case 'mb': case 'bt': case 'mn': return ENDINGS.has(after)
    case 'que': return atEnd
    case 'le': return atEnd && isConsonant(before.slice(-1))
    case 'el': case 'al': case 'il': return atEnd && before.length > 1
    case 'ce': case 'se': case 'ze': case 'ge': case 've': return atEnd && !isSingleVowel(prev)
    case 'gh': return /(ou|au)$/.test(prev || '')
    case 'tion': case 'sion': case 'cian': case 'shun': case 'ture': case 'cher': return !atStart
    default: return true
  }
}

// A real spelling of the sound that English tends not to use in this spot.
// Returns where, in words a child can follow, or null.
function misplaced(expected, wrote, target, index) {
  const { after, atStart, atEnd } = around(target, index)
  const prev = target.graphemes[index - 1]
  if (['ai', 'oi', 'au'].includes(wrote) && atEnd) return 'at the end of a word'
  if (['ay', 'oy'].includes(wrote) && isConsonant(after[0])) return 'before a consonant'
  if (['ck', 'tch', 'dge'].includes(wrote)) {
    if (atStart) return 'at the start of a word'
    if (!isSingleVowel(prev)) return /[aeiouy]/.test(prev || '') ? 'after a long vowel sound' : 'straight after a consonant'
  }
  if ((wrote === 'k' || wrote === 'c') && expected === 'ck' && atEnd) return 'straight after a short vowel at the end of a word'
  if ((wrote === 'j' || wrote === 'v') && atEnd) return 'at the end of a word'
  return null
}

// Vowels said quickly enough that any vowel letter sounds about right: a short
// vowel past the first syllable. A two-syllable word with a prefix (begin,
// forget) usually stresses the end instead, so its last vowel is left alone.
const PREFIXED = /^(be|de|re|for|un|con|com|pro|ex|in|im|up|mis|dis)/

function unstressed(target, index) {
  const { graphemes } = target
  const grapheme = graphemes[index]
  const single = isSingleVowel(grapheme)
  const split = /^[aeiou]_e$/.test(grapheme)
  if (!single && !split && !R_VOWELS.has(grapheme)) return false
  const vowels = graphemes.map((_, at) => at).filter((at) => vowelish(graphemes, at))
  const place = vowels.indexOf(index)
  if (place < 1) return false
  if (single && !/^(short_|schwa)/.test(soundsOf(target, index)[0] || '')) return false
  if (split && vowels.length < 3) return false
  if (place < vowels.length - 1) return true
  return !(vowels.length === 2 && PREFIXED.test(target.spelled))
}

function unstressedSpellings(grapheme) {
  if (isSingleVowel(grapheme)) return ['a', 'e', 'i', 'o', 'u']
  if (isSplit(grapheme)) return ['a_e', 'e_e', 'i_e', 'o_e', 'u_e']
  return ['er', 'ar', 'or', 'ur', 'ir']
}

// ── Curriculum links ─────────────────────────────────────────────────────────

const FAMILY_SOUND = new Map()

// Which sound in the table a curriculum family teaches: by its label first
// ("Long i"), else the sound most of its spellings share.
function familySound(family) {
  if (!family) return null
  if (FAMILY_SOUND.has(family.id)) return FAMILY_SOUND.get(family.id)
  const text = `${family.label || ''} | ${family.sound || ''}`.toLowerCase()
  const named = Object.entries(SOUNDS)
    .filter(([, sound]) => sound.name)
    .sort(([, a], [, b]) => b.name.length - a.name.length)
    .find(([, sound]) => new RegExp(`\\b${sound.name}\\b`).test(text))
  let found = named ? named[0] : null
  if (!found) {
    const counts = new Map()
    for (const spelling of familySpellings(family)) {
      for (const sound of SOUNDS_BY_GRAPHEME.get(spelling) || []) counts.set(sound, (counts.get(sound) || 0) + 1)
    }
    const [best] = [...counts].sort((a, b) => b[1] - a[1])
    found = best && best[1] >= 2 ? best[0] : null
  }
  FAMILY_SOUND.set(family.id, found)
  return found
}

function ownGraphemes(entry, word) {
  const { graphemes } = entry
  return Array.isArray(graphemes) && wellFormed(graphemes) && joinGraphemes(graphemes) === word ? graphemes : null
}

// Common words whose spelling looks like a pattern they do not follow: the o_e
// of love is not a long o, the ea of head is not a long e. Saying nothing about
// them is better than telling a parent "have has a–e, a spelling of long a".
const EXCEPTIONS = new Set([
  'have', 'give', 'live', 'love', 'glove', 'dove', 'shove', 'above', 'come', 'some', 'done', 'gone', 'one',
  'none', 'once', 'move', 'prove', 'lose', 'whose', 'were', 'there', 'where', 'are', 'eye', 'sure',
  'great', 'break', 'steak', 'bread', 'head', 'dead', 'read', 'lead', 'tear', 'wear', 'bear', 'pear', 'heart',
  'blood', 'flood', 'door', 'floor', 'poor', 'your', 'four', 'pour', 'hour', 'our', 'flour', 'says', 'said',
  'again', 'against', 'sew', 'touch', 'young', 'double', 'trouble', 'country', 'cousin', 'couple', 'enough',
  'tough', 'rough', 'though', 'through', 'thought', 'bought', 'cough', 'does', 'shoe', 'canoe', 'women',
  'busy', 'build', 'built', 'been', 'any', 'many', 'friend', 'height', 'their', 'pint',
  'wind', 'two', 'who', 'to', 'do', 'what', 'was', 'want', 'wash', 'water', 'father', 'island', 'listen',
  'often', 'answer', 'sword', 'ocean', 'machine', 'police', 'chef', 'school', 'stomach', 'ache', 'choir',
  'chorus', 'character', 'shoulder', 'soul', 'could',
  'would', 'should', 'bury', 'pretty', 'sugar', 'only', 'other', 'mother', 'brother', 'nothing', 'month',
  'son', 'won', 'ton', 'front', 'wonder', 'worry', 'oven', 'cover', 'lovely', 'honey', 'money', 'monkey',
])

// Graphemes with more than one common reading. A match on one of them is
// reported but marked not confident: right often enough to mention when a
// caller wants to, never enough to file a word's progress under.
const AMBIGUOUS = new Set([
  'ea', 'oo', 'ou', 'ow', 'ie', 'ei', 'ey', 'y', 'ough', 'augh', 'ear', 'ere', 'our', 'ew', 'oe', 'ui', 'ue',
  'g', 'ch', 'a', 'e', 'i', 'o', 'u',
])

// A split digraph read off a longer word is often not long at all (village,
// chocolate, promise): only a one-vowel word makes the reading safe.
function confidentAt(target, index, sound) {
  const grapheme = target.graphemes[index]
  if (AMBIGUOUS.has(grapheme)) return false
  if (sound && soundsOf(target, index)[0] !== sound) return false
  const vowels = target.graphemes.filter((_, at) => vowelish(target.graphemes, at)).length
  if (isSplit(grapheme) && vowels > 1) return false
  return true
}

// Which curriculum patterns a word contains, so a book word a parent adds can
// be linked to what the child is learning. Each match says whether it is
// `confident`: only a confident match should be announced or stored as the
// word's pattern. A curriculum word's own pattern always is, since its
// graphemes were aligned by hand; any other word is read conservatively.
export function detectPatterns(word) {
  const text = clean(word)
  if (!text) return []
  const entry = patternWord(text)
  const own = entry ? ownGraphemes(entry, text) : null
  if (!own && EXCEPTIONS.has(text)) return []
  const target = view(own || segmentWord(text))
  const found = []
  target.graphemes.forEach((grapheme, index) => {
    for (const pattern of PATTERNS) {
      if (pattern.kind !== 'grapheme' || pattern.grapheme !== grapheme) continue
      // A pattern defined by where it sits only counts there: the k in kite
      // is not the k that ends milk.
      if (!inPosition(target.graphemes, index, pattern.position)) continue
      const authored = Boolean(own) && index === entry.focus && pattern.id === entry.patternId
      // The same letters can spell different sounds (y in my and happy), so a
      // match only counts when the word can say the sound the family teaches.
      const sound = familySound(familyById(pattern.familyId))
      const heard = soundsOf(target, index)
      if (!authored && sound && heard.length && !heard.includes(sound)) continue
      const confident = authored || confidentAt(target, index, sound)
      found.push({ match: { patternId: pattern.id, familyId: pattern.familyId, index, confident }, rank: authored ? 2 : Number(confident) })
    }
  })
  // The authored pattern leads, then the confident ones, so a caller taking
  // the first confident match files a curriculum word where its author put it.
  return found.sort((a, b) => b.rank - a.rank).map(({ match }) => match)
}

// ── Spellings that still sound right ─────────────────────────────────────────

const MAX_PAIRS = 20000
const KIND_RANK = { silent: 0, family: 1, trusted: 1, alternative: 1, unstressed: 2 }

function silentKind(expected, wrote) {
  if (wrote === '') return true
  return SILENT[expected]?.sounded === wrote || SILENT[wrote]?.sounded === expected
}

function swapOptions(target, sounds, focus, entry, family) {
  return target.graphemes.map((grapheme, index) => {
    const found = new Map()
    const add = (wrote, kind) => {
      if (typeof wrote !== 'string' || wrote === grapheme || found.has(wrote)) return
      found.set(wrote, silentKind(grapheme, wrote) ? 'silent' : kind)
    }
    if (index === focus) {
      // Hand-authored alternatives are trusted as-is, except a suffix word's,
      // which are wrong joins rather than other spellings of a sound.
      if (Array.isArray(entry.alts) && entry.kind !== 'suffix') entry.alts.forEach((alt) => add(alt, 'trusted'))
      if (family?.kind === 'grapheme') familySpellings(family).forEach((alt) => add(alt, 'family'))
    }
    if (unstressed(target, index)) unstressedSpellings(grapheme).forEach((alt) => add(alt, 'unstressed'))
    SOUNDS[sounds[index]]?.spellings.forEach((alt) => add(alt, 'alternative'))
    if (SILENT[grapheme]) add(SILENT[grapheme].sounded, 'silent')
    return [...found].map(([wrote, kind]) => ({ index, expected: grapheme, wrote, kind }))
  })
}

function spellable(graphemes) {
  return graphemes.length > 0 && graphemes.every((grapheme, index) => (
    !isSplit(grapheme) || (Boolean(graphemes[index + 1]) && !isSplit(graphemes[index + 1]))
  ))
}

// The variant made by these swaps, if it spells the attempt and still reads as
// the word: every swapped grapheme says the sound it replaced, and no
// neighbour changes its sound because its surroundings changed (sign → sin).
function tryVariant(target, sounds, swaps, attempt) {
  const raw = target.graphemes.slice()
  for (const swap of swaps) raw[swap.index] = swap.wrote
  const keep = []
  raw.forEach((grapheme, index) => { if (grapheme !== '') keep.push(index) })
  const compact = keep.map((index) => raw[index])
  if (!spellable(compact) || joinGraphemes(compact) !== attempt) return null
  const variant = view(compact)
  const placed = swaps.filter((swap) => swap.wrote === '').map((swap) => ({ ...swap, where: null }))
  for (let at = 0; at < compact.length; at += 1) {
    const index = keep[at]
    const swap = swaps.find((candidate) => candidate.index === index)
    const sound = sounds[index]
    const heard = soundsOf(variant, at)
    if (!swap) {
      if (sound && heard.length && !heard.includes(sound)) return null
      continue
    }
    if (swap.kind !== 'trusted' && swap.kind !== 'unstressed') {
      if (!allowed(swap.wrote, variant, at)) return null
      if (heard.length ? !(sound && heard.includes(sound)) : swap.kind !== 'family') return null
    }
    const where = swap.kind === 'unstressed' ? null : misplaced(swap.expected, swap.wrote, variant, at)
    placed.push({ ...swap, where })
  }
  return placed.sort((a, b) => a.index - b.index)
}

function rank(swap) {
  return swap.where ? 0.5 : KIND_RANK[swap.kind] ?? 1
}

function better(route, prior, focus) {
  if (route.length !== prior.length) return route.length < prior.length
  const hits = (swaps) => swaps.some((swap) => swap.index === focus)
  if (hits(route) !== hits(prior)) return hits(route)
  const total = (swaps) => swaps.reduce((sum, swap) => sum + rank(swap), 0)
  return total(route) < total(prior)
}

// The cheapest set of one or two swaps that turns the word into the attempt
// while keeping every sound, or null.
function soundAlike(target, sounds, focus, entry, family, attempt) {
  const options = swapOptions(target, sounds, focus, entry, family).flat()
    .sort((a, b) => Number(b.index === focus) - Number(a.index === focus))
  let best = null
  const consider = (swaps) => {
    const route = tryVariant(target, sounds, swaps, attempt)
    if (route && (!best || better(route, best, focus))) best = route
  }
  options.forEach((swap) => consider([swap]))
  if (best) return best
  let budget = MAX_PAIRS
  for (let a = 0; a < options.length && budget > 0; a += 1) {
    for (let b = a + 1; b < options.length && budget > 0; b += 1) {
      if (options[a].index === options[b].index) continue
      budget -= 1
      consider([options[a], options[b]])
    }
  }
  return best
}

// The swap worth talking about: the one at the pattern being taught, else a
// silent letter or a misplaced spelling, which carry the most useful lesson.
function leadSwap(route, focus) {
  return route.find((swap) => swap.index === focus)
    || route.slice().sort((a, b) => rank(a) - rank(b))[0]
}

// ── Suffix joins ─────────────────────────────────────────────────────────────

// Only suffixes that rarely end a plain word. er, y and s are left out because
// water, very and bus would be read as a base plus an ending.
const DETECTED_SUFFIXES = ['ness', 'less', 'ment', 'ful', 'ing', 'est', 'ed', 'ly']

// The words the app knows offline: every tier word, every curriculum word and
// every curriculum base. A guessed base must be one of them, because a plain
// join reproduces any word at all (ne + ed = need, for + est = forest), so
// letters alone can never prove a word is a base with an ending on.
const KNOWN_WORDS = new Set([
  ...WORD_TIERS.flatMap((tier) => tier.words.map((entry) => entry.word)),
  ...PATTERN_WORDS.map((entry) => entry.word),
  ...PATTERN_WORDS.map((entry) => entry.base).filter(Boolean),
].map((word) => String(word).toLowerCase()))

function joins(base, suffix) {
  const last = base.slice(-1)
  const forms = [{ spelled: base + suffix, rule: 'plain' }]
  if (isConsonant(last) && !'wxy'.includes(last)) forms.push({ spelled: base + last + suffix, rule: 'double' })
  if (last === 'e' && base.length > 1) forms.push({ spelled: base.slice(0, -1) + suffix, rule: 'drop-e' })
  // hope + ing written as hopping: the e dropped and the consonant doubled, as
  // if the base were hop.
  const before = base.slice(-2, -1)
  if (last === 'e' && isConsonant(before) && !'wxy'.includes(before)) forms.push({ spelled: base.slice(0, -1) + before + suffix, rule: 'drop-e-double' })
  if (last === 'y' && base.length > 1) forms.push({ spelled: `${base.slice(0, -1)}i${suffix}`, rule: 'y-to-i' })
  return forms
}

function baseGuesses(stem) {
  const last = stem.slice(-1)
  const guesses = [stem]
  // spell + ing keeps its ll, so a doubled l, s, f or z is never undoubled.
  if (stem.length > 2 && last === stem.slice(-2, -1) && isConsonant(last) && !'lsfz'.includes(last)) guesses.push(stem.slice(0, -1))
  if (isConsonant(last) && last !== stem.slice(-2, -1)) guesses.push(`${stem}e`)
  if (last === 'i') guesses.push(`${stem.slice(0, -1)}y`)
  return guesses.filter((guess) => guess.length >= 3 && KNOWN_WORDS.has(guess))
}

function suffixSlip(entry, word, attempt) {
  const pairs = []
  const authored = entry.base ? entry : patternWord(word) || {}
  const base = clean(authored.base)
  const suffix = clean(authored.suffix).replace(/^-+/, '')
  if (base && suffix) {
    pairs.push({ base, suffix, known: true })
  } else {
    for (const ending of DETECTED_SUFFIXES) {
      if (!word.endsWith(ending) || word.length <= ending.length) continue
      for (const guess of baseGuesses(word.slice(0, -ending.length))) pairs.push({ base: guess, suffix: ending, known: false })
    }
  }
  for (const pair of pairs) {
    const forms = joins(pair.base, pair.suffix)
    const wrong = forms.find((form) => form.spelled === attempt)
    const right = forms.find((form) => form.spelled === word)
    // A guessed base only counts when it explains the right spelling too.
    if (!wrong || (!right && !pair.known)) continue
    return { ...pair, right: right ? right.rule : null, wrote: wrong.rule }
  }
  return null
}

function joinLine({ base, suffix, right, wrote }, word) {
  const last = base.slice(-1)
  if (right === 'double' && wrote === 'plain') return `Here the ${last} doubles before ${suffix}: ${word}.`
  if (right === 'plain' && wrote === 'double') return `Here the ${last} stays single before ${suffix}: ${word}.`
  if (right === 'drop-e' && wrote === 'plain') return `Here the e at the end of ${base} drops before ${suffix}: ${word}.`
  if (right === 'plain' && wrote === 'drop-e') return `Here the e at the end of ${base} stays before ${suffix}: ${word}.`
  if (right === 'y-to-i' && wrote === 'plain') return `Here the y at the end of ${base} changes to i before ${suffix}: ${word}.`
  if (right === 'drop-e' && wrote === 'drop-e-double') return `Here the e at the end of ${base} drops and the ${base.slice(-2, -1)} stays single before ${suffix}: ${word}.`
  if (right === 'plain' && wrote === 'y-to-i') return `Here the y at the end of ${base} stays before ${suffix}: ${word}.`
  return `Here the ending joins on as ${word}.`
}

// ── Letter slips ─────────────────────────────────────────────────────────────

// Optimal string alignment: insert, delete, substitute, or swap two adjacent
// letters, each costing one. Only used to place a slip, never to explain it.
function align(target, typed) {
  const rows = target.length + 1
  const cols = typed.length + 1
  const cost = Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)))
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const same = target[i - 1] === typed[j - 1]
      cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && target[i - 1] === typed[j - 2] && target[i - 2] === typed[j - 1] && target[i - 1] !== target[i - 2]) {
        cost[i][j] = Math.min(cost[i][j], cost[i - 2][j - 2] + 1)
      }
    }
  }
  const ops = []
  let i = target.length
  let j = typed.length
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && target[i - 1] === typed[j - 1] && cost[i][j] === cost[i - 1][j - 1]) {
      ops.push({ type: 'match', t: i - 1, a: j - 1 })
      i -= 1
      j -= 1
    } else if (i > 1 && j > 1 && target[i - 1] === typed[j - 2] && target[i - 2] === typed[j - 1]
      && target[i - 1] !== target[i - 2] && cost[i][j] === cost[i - 2][j - 2] + 1) {
      ops.push({ type: 'swap', t: i - 2, a: j - 2 })
      i -= 2
      j -= 2
    } else if (i > 0 && j > 0 && cost[i][j] === cost[i - 1][j - 1] + 1) {
      ops.push({ type: 'sub', t: i - 1, a: j - 1 })
      i -= 1
      j -= 1
    } else if (i > 0 && cost[i][j] === cost[i - 1][j] + 1) {
      ops.push({ type: 'del', t: i - 1, a: j })
      i -= 1
    } else {
      ops.push({ type: 'ins', t: i, a: j - 1 })
      j -= 1
    }
  }
  return { distance: cost[target.length][typed.length], ops: ops.reverse() }
}

function owners(target) {
  const owner = []
  target.spans.forEach((span, index) => span.indices.forEach((at) => { owner[at] = index }))
  return owner
}

// What the child wrote in place of one grapheme, read off the alignment. A
// split digraph is written back as i_e when both its parts were typed.
function writtenFor(index, ops, target, typed, owner) {
  const span = target.spans[index].indices
  const tailAt = isSplit(target.graphemes[index]) ? span[span.length - 1] : -1
  let lead = ''
  let tail = ''
  const place = (t, ch) => {
    if (owner[t] !== index) return
    if (t === tailAt) tail += ch
    else lead += ch
  }
  for (const op of ops) {
    if (op.type === 'match' || op.type === 'sub') place(op.t, typed[op.a])
    if (op.type === 'swap') {
      place(op.t, typed[op.a])
      place(op.t + 1, typed[op.a + 1])
    }
    if (op.type === 'ins' && insertedOwner(op, target, typed, owner) === index) lead += typed[op.a]
  }
  return tail === 'e' && lead ? `${lead}_e` : lead + tail
}

// An inserted letter belongs with the grapheme it repeats (hopping → the pp),
// else with the one before it.
function insertedOwner(op, target, typed, owner) {
  if (op.t < target.spelled.length && typed[op.a] === target.spelled[op.t]) return owner[op.t]
  return owner[Math.max(0, op.t - 1)]
}

function confusionFrom(ops, target, typed, owner) {
  const first = ops.find((op) => op.type !== 'match')
  if (!first) return null
  const index = first.type === 'ins' ? insertedOwner(first, target, typed, owner) : owner[first.t]
  if (index === undefined) return null
  return { expected: target.graphemes[index], wrote: writtenFor(index, ops, target, typed, owner), index }
}

function silentFinalE(target, index) {
  return target.graphemes[index] === 'e' && soundsOf(target, index)[0] === 'silent_e'
}

function letterSlips(target, typed) {
  const word = target.spelled
  const { distance, ops } = align(word, typed)
  const owner = owners(target)
  const confusion = confusionFrom(ops, target, typed, owner)
  const unsure = { tags: ['uncertain'], confusion, details: {} }
  // Past a couple of edits the "slip" is a different attempt at the word, and
  // naming its parts would be inventing a story.
  if (distance > (word.length >= 8 ? 3 : 2) || typed.length * 2 < word.length) return unsure
  const tags = new Set()
  const details = { missing: [], extra: [], swapped: null, silent: null, vowel: null }
  for (const op of ops) {
    if (op.type === 'match') continue
    if (op.type === 'swap') {
      tags.add('reordered')
      details.swapped ||= { expected: word.slice(op.t, op.t + 2), wrote: typed.slice(op.a, op.a + 2) }
    } else if (op.type === 'del') {
      const index = owner[op.t]
      const grapheme = target.graphemes[index]
      if (SILENT[grapheme]?.silent === word[op.t] || silentFinalE(target, index)) {
        tags.add('silent_letter')
        details.silent ||= grapheme
      } else {
        tags.add('omitted')
        details.missing.push({ letter: word[op.t], grapheme, at: op.t })
      }
    } else if (op.type === 'ins') {
      tags.add('added')
      details.extra.push({ letter: typed[op.a], at: op.t })
    } else {
      const index = owner[op.t]
      if (!(isVowel(word[op.t]) && isVowel(typed[op.a]) && unstressed(target, index))) return unsure
      tags.add('unstressed_vowel')
      details.vowel ||= target.graphemes[index]
    }
  }
  if (!tags.size) return unsure
  return { tags: ERROR_TAGS.filter((tag) => tags.has(tag)), confusion, details }
}

// ── Messages ─────────────────────────────────────────────────────────────────

const MARK_NAMES = { "'": 'apostrophe', '-': 'hyphen' }

function letterName(ch) {
  return MARK_NAMES[ch] || ch
}

// How a grapheme is shown to a child. The data keeps the a_e notation; the
// screen shows a–e, mirroring displayGrapheme in exercises.jsx (not imported:
// this module stays free of React).
function shown(grapheme) {
  return isSplit(grapheme) ? grapheme.replace('_', '–') : grapheme
}

function count(text, ch) {
  let found = 0
  for (const letter of text) if (letter === ch) found += 1
  return found
}

function listOf(items) {
  if (items.length < 2) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

// The vowel letter a child should look at, without the split-digraph notation
// that would make "here it is i_e" read as a different lesson.
function vowelPart(grapheme) {
  return isSplit(grapheme) ? grapheme.slice(0, -2) : grapheme
}

// A family's `sound` ends with an example ("the long i sound, as in kite").
// Said about a different word that tail reads as a non sequitur, so feedback
// names the sound and leaves the example to the pattern's own card.
function soundOnly(family) {
  return family.sound.replace(/,? as in .*$/, '')
}

function spellingLine(swap, info) {
  const { family, focus, sounds } = info
  if (swap.index === focus && family?.kind === 'grapheme' && family.sound) return `This word spells ${soundOnly(family)} with ${shown(swap.expected)}.`
  // A hand-authored alternative is trusted to sound right, but the sound table
  // only knows a grapheme's usual reading — and a tricky word is tricky because
  // its spelling does not have that reading (the ai in said is not a long a).
  // So name the letters and leave the sound to the word's own note.
  if (swap.kind === 'trusted') return `This word uses ${shown(swap.expected)} where you wrote ${shown(swap.wrote)}.`
  // Naming the sound would say "spells its t sound with t", which teaches
  // nothing: the difference is only how many letters.
  if (isDouble(swap.wrote) && swap.wrote[0] === swap.expected) return `This word has just one ${swap.expected} there.`
  if (isDouble(swap.expected) && swap.expected[0] === swap.wrote) return `This word has a double ${swap.wrote} there: ${swap.expected}.`
  const name = SOUNDS[sounds[swap.index]]?.name
  if (name) return `This word spells its ${name} with ${shown(swap.expected)}.`
  return `This word uses ${shown(swap.expected)} where you wrote ${shown(swap.wrote)}.`
}

function silentLine(swap) {
  if (swap.wrote === '') return 'It ends with a silent e.'
  const hidden = SILENT[swap.expected]
  if (hidden) return `Its ${hidden.sounded} sound is spelled ${swap.expected}, with a silent ${hidden.silent}.`
  const extra = SILENT[swap.wrote]
  return `Its ${extra.sounded} sound is spelled ${swap.expected} here, with no silent ${extra.silent}.`
}

function soundAlikeMessage(swap, info) {
  const credit = `You got every sound in ${info.word}.`
  if (swap.kind === 'silent') return `${credit} ${silentLine(swap)}`
  if (swap.where) return `${credit} The spelling ${shown(swap.wrote)} is rarely used ${swap.where}, so this word uses ${shown(swap.expected)}.`
  if (swap.kind === 'unstressed') return `${credit} That vowel is said quickly, so it is easy to mix up: here it is ${vowelPart(swap.expected)}.`
  return `${credit} ${spellingLine(swap, info)}`
}

function focusLine(info) {
  const { graphemes, focus, family } = info
  if (focus < 0) return ''
  const grapheme = graphemes[focus]
  if (family?.kind === 'grapheme' && family.sound) return ` Look at the ${shown(grapheme)}: it spells ${soundOnly(family)}.`
  return ` Look at the ${shown(grapheme)}.`
}

function uncertainMessage(info) {
  return `This one is spelled ${info.word}.${focusLine(info)}`
}

// The missing e of a split digraph, said in words: "the e in a–e" asks a child
// to decode notation, and the e is the part they can see is gone.
function missingLine(gap, word) {
  if (isSplit(gap.grapheme) && gap.letter === 'e') {
    return gap.at === word.length - 1 ? 'the silent e at the end' : `the silent e after the ${word[gap.at - 1]}`
  }
  const within = gap.grapheme.length > 1 && !isSplit(gap.grapheme) ? ` in ${gap.grapheme}` : ''
  return `the ${letterName(gap.letter)}${within}`
}

// Every claim is checked against what was typed before it is made. The
// alignment can tell a moved letter as one missing here and one extra there
// (greatful for grateful), and "the e is missing" would then be false. Returns
// null when the claim does not hold, and the caller says only the spelling.
function slipMessage(tags, details, info, typed) {
  const { word } = info
  if (tags[0] === 'uncertain') return uncertainMessage(info)
  const lead = ['silent_letter', 'unstressed_vowel', 'reordered', 'omitted', 'added'].find((tag) => tags.includes(tag))
  if (lead === 'silent_letter') {
    const hidden = SILENT[details.silent]
    const letter = hidden ? hidden.silent : 'e'
    if (count(typed, letter) >= count(word, letter)) return null
    if (hidden) return `There is a silent ${hidden.silent} in ${word}: its ${hidden.sounded} sound is spelled ${details.silent}.`
    return `This word ends with a silent e: ${word}.`
  }
  if (lead === 'unstressed_vowel') {
    const vowel = vowelPart(details.vowel)
    if (!word.includes(vowel)) return null
    return `That vowel is said quickly in ${word}, so it is hard to pick out. Here it is ${vowel}: ${word}.`
  }
  if (lead === 'reordered') {
    const { expected, wrote } = details.swapped
    if (!word.includes(expected) || !typed.includes(wrote)) return null
    return `Nearly. Two letters swapped places: ${word} has ${expected}, not ${wrote}.`
  }
  if (lead === 'omitted') {
    const short = (letter) => count(word, letter) - count(typed, letter)
    const claimed = (letter) => details.missing.filter((gap) => gap.letter === letter).length
    if (details.missing.some((gap) => short(gap.letter) < claimed(gap.letter))) return null
    if (details.missing.length === 1) return `Close. ${capital(missingLine(details.missing[0], word))} is missing: ${word}.`
    return `Close. ${capital(listOf(details.missing.map((gap) => missingLine(gap, word))))} are missing: ${word}.`
  }
  if (lead === 'added') {
    if (details.extra.length > 1) return typed.length > word.length ? `Close. That has a few letters too many: ${word}.` : null
    const [{ letter, at }] = details.extra
    if (count(typed, letter) <= count(word, letter)) return null
    // How many of this letter the word itself has in a row where the extra one
    // went in: "only one p" is true of mightty, but hoppping has a double p
    // that got a third, and telling that child there is one p is false.
    const run = runAt(word, letter, at)
    if (run === 1) return `Close. There is only one ${letterName(letter)} there: ${word}.`
    if (run === 2) return `Close. There are two ${letterName(letter)}s there, not three: ${word}.`
    if (run > 2) return null
    if (!word.includes(letter)) return `Close. There is no ${letterName(letter)} in ${word}.`
    return `Close. That has one letter too many: ${word}.`
  }
  return uncertainMessage(info)
}

// The length of the run of `letter` in `word` that touches the gap before
// index `at` (the letter just before it, or the one at it). 0 when neither is
// that letter.
function runAt(word, letter, at) {
  let start = at
  while (start > 0 && word[start - 1] === letter) start -= 1
  let end = at
  while (end < word.length && word[end] === letter) end += 1
  return end - start
}

function capital(text) {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

// ── Analysis ─────────────────────────────────────────────────────────────────

function clean(value) {
  return String(value ?? '').trim().toLowerCase()
}

function result(tags, soundsRight, confusion, message) {
  return { tags, soundsRight, confusion, message }
}

function confusionOf(swap) {
  return swap ? { expected: swap.expected, wrote: swap.wrote, index: swap.index } : null
}

function analyze(source, word, typed) {
  const own = ownGraphemes(source, word)
  const target = view(own || segmentWord(word))
  // A focus index only means something against the entry's own graphemes.
  const focus = own && Number.isInteger(source.focus) && source.focus >= 0 && source.focus < own.length ? source.focus : -1
  const family = source.familyId ? familyById(source.familyId) : null
  const sounds = target.graphemes.map((_, index) => (
    (index === focus && familySound(family)) || soundsOf(target, index)[0] || null
  ))
  const info = { word, graphemes: target.graphemes, focus, family, sounds }

  if (!typed) return result(['uncertain'], false, null, uncertainMessage(info))

  const homophones = Array.isArray(source.homophones) ? source.homophones.map(clean) : []
  if (homophones.includes(typed)) {
    const route = soundAlike(target, sounds, focus, source, family, typed)
    const confusion = route ? confusionOf(leadSwap(route, focus)) : confusionFrom(align(word, typed).ops, target, typed, owners(target))
    return result(['homophone'], true, confusion, `You wrote ${typed}, a real word with a different meaning. This one is spelled ${word}.`)
  }

  const joined = suffixSlip(source, word, typed)
  if (joined) {
    const plain = joined.wrote === 'plain'
    const confusion = confusionFrom(align(word, typed).ops, target, typed, owners(target))
    const credit = plain ? `You got ${joined.base} and ${joined.suffix}.` : 'Close.'
    return result(['suffix_convention'], plain, confusion, `${credit} ${joinLine(joined, word)}`)
  }

  const route = soundAlike(target, sounds, focus, source, family, typed)
  if (route) {
    const tags = new Set()
    for (const swap of route) {
      if (swap.kind === 'silent') tags.add('silent_letter')
      else if (swap.kind === 'unstressed') tags.add('unstressed_vowel')
      else tags.add('alternative_grapheme')
      if (swap.where) tags.add('positional')
    }
    const lead = leadSwap(route, focus)
    return result(ERROR_TAGS.filter((tag) => tags.has(tag)), true, confusionOf(lead), soundAlikeMessage(lead, info))
  }

  const slip = letterSlips(target, typed)
  const message = slipMessage(slip.tags, slip.details, info, typed)
  if (!message) return result(['uncertain'], false, slip.confusion, uncertainMessage(info))
  return result(slip.tags, false, slip.confusion, message)
}

// Why a wrong spelling was wrong, in tags a caller can act on and one or two
// sentences a child can read. `entry` is a curriculum word or any { word }.
export function analyzeAttempt(entry, attempt) {
  const source = typeof entry === 'string' ? { word: entry } : (entry && typeof entry === 'object' ? entry : {})
  const word = clean(source.word)
  const typed = clean(attempt)
  if (typed === word) return result([], true, null, '')
  if (!word) return result(['uncertain'], false, null, 'That one does not match this word.')
  try {
    return analyze(source, word, typed)
  } catch {
    // Feedback must never break a trail: odd curriculum data falls back to
    // pointing at the right spelling.
    return result(['uncertain'], false, null, `This one is spelled ${word}.`)
  }
}
