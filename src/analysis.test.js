import { describe, expect, it } from 'vitest'
import { ERROR_TAGS, analyzeAttempt, detectPatterns, segmentWord } from './analysis.js'
import { PATTERN_WORDS } from './curriculum/index.js'
import { joinGraphemes } from './graphemes.js'
import { WORD_TIERS } from './words.js'
import { buildWordEntry } from './wordgen.js'
import { noticeWord } from './bookwords.js'

// Entries are built inline rather than looked up: the curriculum data is still
// being written, and these tests are about the analyzer, not the word list.
const bright = { word: 'bright', graphemes: ['b', 'r', 'igh', 't'], focus: 2 }
const night = { word: 'night', graphemes: ['n', 'igh', 't'], focus: 1, homophones: ['knight'] }

function expectShape(result) {
  expect(Array.isArray(result.tags)).toBe(true)
  result.tags.forEach((tag) => expect(ERROR_TAGS).toContain(tag))
  expect(typeof result.soundsRight).toBe('boolean')
  expect(typeof result.message).toBe('string')
}

function expectKindWording(message) {
  expect(message).not.toMatch(/!/)
  expect(message).not.toMatch(/\b(always|never|wrong|trouble|bad)\b/i)
  expect(message.split(/(?<=\.)\s+/).length).toBeLessThanOrEqual(2)
}

describe('segmentWord', () => {
  it('splits common graphemes', () => {
    expect(segmentWord('bright')).toEqual(['b', 'r', 'igh', 't'])
    expect(segmentWord('knife')).toEqual(['kn', 'i_e', 'f'])
    expect(segmentWord('sign')).toEqual(['s', 'i', 'gn'])
    expect(segmentWord('running')).toEqual(['r', 'u', 'nn', 'i', 'ng'])
    expect(segmentWord('little')).toEqual(['l', 'i', 'tt', 'le'])
    expect(segmentWord('cakes')).toEqual(['c', 'a_e', 'k', 's'])
    expect(segmentWord('type')).toEqual(['t', 'y_e', 'p'])
    expect(segmentWord('care')).toEqual(['c', 'are'])
    expect(segmentWord('very')).toEqual(['v', 'e', 'r', 'y'])
    expect(segmentWord('lamb')).toEqual(['l', 'a', 'mb'])
  })

  it('keeps apostrophes and hyphens as their own graphemes', () => {
    expect(segmentWord("don't")).toEqual(['d', 'o', 'n', "'", 't'])
    expect(segmentWord('well-known')).toEqual(['w', 'e', 'll', '-', 'kn', 'ow', 'n'])
  })

  it('rejoins every tier word and every curriculum word', () => {
    const words = [
      ...WORD_TIERS.flatMap((tier) => tier.words.map((entry) => entry.word)),
      ...PATTERN_WORDS.map((entry) => entry.word),
    ]
    expect(words.length).toBeGreaterThan(300)
    for (const word of words) expect(joinGraphemes(segmentWord(word))).toBe(word)
  })

  it('never throws and always rejoins odd input', () => {
    for (const odd of ['', 'a', 'e', 'y', 'eye', 'queue', 'rhythm', "o'clock", 'x-ray', 'Bright', 'ab_e', '  ', '123', 'é']) {
      expect(joinGraphemes(segmentWord(odd))).toBe(odd)
    }
    expect(segmentWord(undefined)).toEqual([])
  })
})

describe('analyzeAttempt: spellings that still sound right', () => {
  it('credits every sound in brite and names igh', () => {
    const result = analyzeAttempt(bright, 'brite')
    expect(result.tags).toContain('alternative_grapheme')
    expect(result.soundsRight).toBe(true)
    expect(result.confusion).toEqual({ expected: 'igh', wrote: 'i_e', index: 2 })
    expect(result.message).toMatch(/You got every sound in bright\./)
    expect(result.message).toMatch(/\bigh\b/)
    expectKindWording(result.message)
  })

  it('uses the family sound text when the entry names a family', () => {
    const result = analyzeAttempt({ ...bright, familyId: 'long-i' }, 'brite')
    expect(result.confusion).toEqual({ expected: 'igh', wrote: 'i_e', index: 2 })
    expect(result.message).toMatch(/igh/)
  })

  it('works on a bare word it has to segment itself', () => {
    const result = analyzeAttempt({ word: 'bright' }, 'brite')
    expect(result.tags).toEqual(['alternative_grapheme'])
    expect(result.message).toBe('You got every sound in bright. This word spells its long i with igh.')
  })

  it('reads nite as another spelling of night', () => {
    const result = analyzeAttempt(night, 'nite')
    expect(result.tags).toContain('alternative_grapheme')
    expect(result.soundsRight).toBe(true)
  })

  it('handles other common sound swaps', () => {
    expect(analyzeAttempt({ word: 'phone' }, 'fone').confusion).toEqual({ expected: 'ph', wrote: 'f', index: 0 })
    expect(analyzeAttempt({ word: 'cat' }, 'kat').tags).toEqual(['alternative_grapheme'])
    expect(analyzeAttempt({ word: 'city' }, 'sity').tags).toEqual(['alternative_grapheme'])
    expect(analyzeAttempt({ word: 'boat' }, 'bote').tags).toEqual(['alternative_grapheme'])
    expect(analyzeAttempt({ word: 'cake' }, 'caik').tags).toEqual(['alternative_grapheme'])
    expect(analyzeAttempt({ word: 'nation' }, 'nashun').soundsRight).toBe(true)
  })

  it('does not credit a swap that changes the sound', () => {
    // i alone before t reads as the short i in bit, not the long i in bright.
    const brit = analyzeAttempt(bright, 'brit')
    expect(brit.soundsRight).toBe(false)
    expect(brit.tags).not.toContain('alternative_grapheme')
    // dropping the gn of sign shortens its i: sin is not sign.
    expect(analyzeAttempt({ word: 'sign' }, 'sin').soundsRight).toBe(false)
  })

  it('tags a real spelling in the wrong place as positional', () => {
    const result = analyzeAttempt({ word: 'play', graphemes: ['p', 'l', 'ay'], focus: 2 }, 'plai')
    expect(result.tags).toContain('positional')
    expect(result.soundsRight).toBe(true)
    expect(result.confusion).toEqual({ expected: 'ay', wrote: 'ai', index: 2 })
    expect(result.message).toMatch(/end of a word/)
    expect(result.message).toMatch(/\bay\b/)
    expectKindWording(result.message)
    expect(analyzeAttempt({ word: 'back' }, 'bak').tags).toContain('positional')
    expect(analyzeAttempt({ word: 'rain' }, 'rayn').tags).toContain('positional')
    expect(analyzeAttempt({ word: 'bridge' }, 'brij').tags).toContain('positional')
  })

  it('names a silent letter left out', () => {
    const sine = analyzeAttempt({ word: 'sign' }, 'sine')
    expect(sine.tags).toContain('silent_letter')
    expect(sine.soundsRight).toBe(true)
    expect(sine.confusion).toEqual({ expected: 'gn', wrote: 'n', index: 2 })
    expect(sine.message).toBe('You got every sound in sign. Its n sound is spelled gn, with a silent g.')

    const nife = analyzeAttempt({ word: 'knife' }, 'nife')
    expect(nife.tags).toEqual(['silent_letter'])
    expect(nife.message).toMatch(/silent k/)

    expect(analyzeAttempt({ word: 'house' }, 'hous').tags).toEqual(['silent_letter'])
  })

  it('names a swapped vowel in an unstressed syllable', () => {
    expect(analyzeAttempt({ word: 'separate' }, 'seperate').tags).toEqual(['unstressed_vowel'])
    expect(analyzeAttempt({ word: 'definite' }, 'definate').tags).toEqual(['unstressed_vowel'])
    expect(analyzeAttempt({ word: 'doctor' }, 'docter').tags).toEqual(['unstressed_vowel'])
  })

  it('does not treat a stressed vowel as unstressed', () => {
    expect(analyzeAttempt({ word: 'begin' }, 'began').tags).not.toContain('unstressed_vowel')
    expect(analyzeAttempt({ word: 'bright' }, 'brught').tags).toEqual(['uncertain'])
  })
})

describe('analyzeAttempt: homophones', () => {
  it('says knight is a real word with a different meaning', () => {
    const result = analyzeAttempt(night, 'knight')
    expect(result.tags).toEqual(['homophone'])
    expect(result.soundsRight).toBe(true)
    expect(result.message).toMatch(/real word/)
    expect(result.message).toMatch(/different meaning/)
    expect(result.message).toMatch(/\bnight\b/)
    expectKindWording(result.message)
  })

  it('only calls it a homophone when the entry lists it', () => {
    expect(analyzeAttempt({ word: 'night' }, 'knight').tags).not.toContain('homophone')
  })
})

describe('analyzeAttempt: suffix joins', () => {
  it('names the doubling in runing', () => {
    const result = analyzeAttempt({ word: 'running', graphemes: ['r', 'u', 'nn', 'ing'], focus: 2, base: 'run', suffix: 'ing' }, 'runing')
    expect(result.tags).toEqual(['suffix_convention'])
    expect(result.confusion).toEqual({ expected: 'nn', wrote: 'n', index: 2 })
    expect(result.message).toBe('You got run and ing. Here the n doubles before ing: running.')
    expectKindWording(result.message)
  })

  it('detects the base and suffix when the entry does not give them', () => {
    expect(analyzeAttempt({ word: 'running' }, 'runing').tags).toEqual(['suffix_convention'])
    expect(analyzeAttempt({ word: 'hoping' }, 'hopeing').message).toMatch(/e at the end of hope drops/)
    expect(analyzeAttempt({ word: 'hoping' }, 'hopping').message).toMatch(/p stays single/)
    expect(analyzeAttempt({ word: 'hoping', base: 'hope', suffix: 'ing' }, 'hopping').message)
      .toBe('Close. Here the e at the end of hope drops and the p stays single before ing: hoping.')
    expect(analyzeAttempt({ word: 'happiness' }, 'happyness').message).toMatch(/y at the end of happy changes to i/)
    expect(analyzeAttempt({ word: 'lovely' }, 'lovly').tags).toEqual(['suffix_convention'])
  })

  it('does not read a plain word as base plus ending', () => {
    expect(analyzeAttempt({ word: 'water' }, 'watter').tags).not.toContain('suffix_convention')
    expect(analyzeAttempt({ word: 'spelling' }, 'speling').tags).not.toContain('suffix_convention')
  })
})

describe('analyzeAttempt: letter slips', () => {
  it('reads defanit as an unstressed vowel', () => {
    const result = analyzeAttempt({ word: 'definite' }, 'defanit')
    expect(result.tags).toContain('unstressed_vowel')
    expect(result.soundsRight).toBe(false)
    expect(result.confusion).toEqual({ expected: 'i', wrote: 'a', index: 3 })
  })

  it('does not credit bigt with the sounds of bright', () => {
    const result = analyzeAttempt(bright, 'bigt')
    expect(result.tags).not.toContain('alternative_grapheme')
    expect(result.soundsRight).toBe(false)
    expect(result.tags.some((tag) => tag === 'omitted' || tag === 'uncertain')).toBe(true)
    expect(result.message).not.toMatch(/every sound/)
  })

  it('reads brihgt as two letters swapped', () => {
    const result = analyzeAttempt(bright, 'brihgt')
    expect(result.tags).toEqual(['reordered'])
    expect(result.soundsRight).toBe(false)
    expect(result.message).toBe('Nearly. Two letters swapped places: bright has gh, not hg.')
  })

  it('names one missing or extra letter', () => {
    const brigt = analyzeAttempt(bright, 'brigt')
    expect(brigt.tags).toEqual(['omitted'])
    expect(brigt.message).toBe('Close. The h in igh is missing: bright.')
    const brightt = analyzeAttempt(bright, 'brightt')
    expect(brightt.tags).toEqual(['added'])
    expect(brightt.message).toMatch(/only one t/)
  })

  it('gives up honestly on a very different attempt', () => {
    const result = analyzeAttempt({ ...bright, familyId: 'long-i' }, 'xqzzp')
    expect(result.tags).toEqual(['uncertain'])
    expect(result.soundsRight).toBe(false)
    expect(result.message).toMatch(/^This one is spelled bright\./)
    expect(result.message).toMatch(/Look at the igh/)
  })
})

describe('analyzeAttempt: edges', () => {
  it('returns no tags for a correct attempt', () => {
    expect(analyzeAttempt(bright, 'bright')).toEqual({ tags: [], soundsRight: true, confusion: null, message: '' })
  })

  it('never throws, and never leaves a wrong attempt without a message', () => {
    const entries = [bright, night, { word: "don't" }, { word: 'a' }, { word: 'well-known' }, { word: '' }, {}, null, undefined, 'night',
      { word: 'cake', graphemes: ['c', 'a_e'], focus: 9 }, { word: 'cake', graphemes: 'cake', alts: 'x', homophones: 'y' }]
    const attempts = ['', 'b', 'x', "dont", "don't", 'a', 'bright', 'nite', "it's", '-', 'zzzzzzzzzzzzzzzzzzzz', undefined, null, 42]
    for (const entry of entries) {
      for (const attempt of attempts) {
        const result = analyzeAttempt(entry, attempt)
        expectShape(result)
        if (result.tags.length) expect(result.message.length).toBeGreaterThan(0)
      }
    }
  })

  it('names the apostrophe rather than printing it', () => {
    const result = analyzeAttempt({ word: "don't" }, 'dont')
    expect(result.tags).toEqual(['omitted'])
    expect(result.message).toMatch(/apostrophe/)
  })

  it('treats an empty attempt as uncertain', () => {
    const result = analyzeAttempt(bright, '')
    expect(result.tags).toEqual(['uncertain'])
    expect(result.message).toMatch(/bright/)
  })

  it('stays quick on a long word', () => {
    const started = Date.now()
    analyzeAttempt({ word: 'extraordinarily' }, 'extrordinarilly')
    analyzeAttempt({ word: 'unbelievably' }, 'unbeleevabley')
    expect(Date.now() - started).toBeLessThan(500)
  })
})

describe('detectPatterns', () => {
  it('returns well-formed matches for any word', () => {
    for (const word of ['bright', 'happy', 'my', 'kite', "don't", '', 'rhythm']) {
      const found = detectPatterns(word)
      expect(Array.isArray(found)).toBe(true)
      for (const match of found) {
        expect(typeof match.patternId).toBe('string')
        expect(typeof match.familyId).toBe('string')
        expect(Number.isInteger(match.index)).toBe(true)
        expect(segmentWord(word)[match.index]).toBeDefined()
      }
    }
  })

  it('finds a taught grapheme only where it says the taught sound', () => {
    // Depends only on the long-i family existing, which the seed carries.
    const light = detectPatterns('light')
    expect(light).toContainEqual({ patternId: 'long-i-igh', familyId: 'long-i', index: 1, confident: true })
    expect(detectPatterns('happy').filter((match) => match.familyId === 'long-i')).toEqual([])
  })

  it('finds a positioned pattern only in its position', () => {
    const ids = (word) => detectPatterns(word).map((match) => match.patternId)
    // The k that starts kite is not the k at the end of milk.
    expect(ids('kite')).not.toContain('k-end-k')
    expect(ids('milk')).toContain('k-end-k')
    expect(ids('milks')).toContain('k-end-k')
    expect(ids('cat')).not.toContain('k-end-c')
    expect(ids('music')).toContain('k-end-c')
    expect(ids('chin')).not.toContain('ch-end-ch')
    expect(ids('lunch')).toContain('ch-end-ch')
    expect(ids('catches')).toContain('ch-end-tch')
    expect(ids('knot')).toContain('silent-k-kn')
    expect(ids('more')).toContain('or-sound-ore')
    // An authored word whose silent k starts a word part still counts.
    expect(ids('unknown')).toContain('silent-k-kn')
    // Every curriculum word is still found in its own pattern.
    for (const entry of PATTERN_WORDS.filter((word) => word.kind === 'grapheme')) {
      expect(detectPatterns(entry.word), entry.word).toContainEqual({ patternId: entry.patternId, familyId: entry.familyId, index: entry.focus, confident: true })
    }
  })
})

// Regressions from review: each case below once told a child or a parent
// something false.
describe('suffix detection only trusts a known base', () => {
  it('does not invent a base out of the letters before an ending', () => {
    const cases = [['need', 'ned'], ['speed', 'sped'], ['red', 'reed'], ['bled', 'bleed'], ['forest', 'forrest'],
      ['honest', 'honnest'], ['interest', 'interrest'], ['only', 'onnly']]
    for (const [word, attempt] of cases) {
      const result = analyzeAttempt({ word }, attempt)
      expect(result.tags, `${word} <- ${attempt}`).not.toContain('suffix_convention')
      expect(result.message, `${word} <- ${attempt}`).not.toMatch(/stays|drops|doubles|You got \w+ and/)
    }
  })

  it('still names the join when the base is a known word', () => {
    expect(analyzeAttempt({ word: 'wanted' }, 'wantted').tags).toEqual(['suffix_convention'])
    expect(analyzeAttempt({ word: 'running' }, 'runing').message).toMatch(/You got run and ing/)
  })
})

describe('detectPatterns is conservative outside the curriculum', () => {
  const exceptions = ['have', 'give', 'live', 'love', 'done', 'gone', 'one', 'move', 'none', 'whose', 'lose', 'above',
    'great', 'break', 'bread', 'head', 'blood', 'flood', 'says', 'touch', 'young', 'sew']

  it('claims nothing confident about common exception words', () => {
    for (const word of exceptions) {
      expect(detectPatterns(word).filter((match) => match.confident), word).toEqual([])
    }
  })

  it('marks a grapheme with more than one reading as not confident', () => {
    // ea is long e in beach and short e in feather: worth showing, not filing.
    const beach = detectPatterns('beach').filter((match) => match.familyId === 'long-e')
    beach.forEach((match) => expect(match.confident).toBe(false))
    // A split digraph in a longer word is often not long at all.
    detectPatterns('village').filter((match) => match.familyId === 'long-a')
      .forEach((match) => expect(match.confident).toBe(false))
  })

  it('stays confident about an unambiguous pattern', () => {
    expect(detectPatterns('flightless')).toContainEqual({ patternId: 'long-i-igh', familyId: 'long-i', index: 2, confident: true })
  })

  it('never stores or announces a pattern it is not sure of', () => {
    for (const word of exceptions) {
      expect(buildWordEntry(word).patternId, word).toBeUndefined()
      expect(noticeWord(word).notes, word).toEqual([])
    }
    expect(buildWordEntry('flightless').patternId).toBe('long-i-igh')
    expect(noticeWord('flightless').notes.map((note) => note.patternId)).toContain('long-i-igh')
  })
})

describe('slip messages say only what is true', () => {
  it('says the silent e in words, never a_e', () => {
    expect(analyzeAttempt({ word: 'take' }, 'tak').message).toBe('Close. The silent e at the end is missing: take.')
    expect(analyzeAttempt({ word: 'have' }, 'hav').message).toBe('Close. The silent e at the end is missing: have.')
    expect(analyzeAttempt({ word: 'takes' }, 'taks').message).toBe('Close. The silent e after the k is missing: takes.')
  })

  it('shows a split digraph as a–e wherever it names one', () => {
    expect(analyzeAttempt({ word: 'cake' }, 'caik').message).toMatch(/a–e/)
    const focused = analyzeAttempt({ word: 'cake', graphemes: ['c', 'a_e', 'k'], focus: 1 }, 'xqz')
    expect(focused.message).toBe('This one is spelled cake. Look at the a–e.')
  })

  it('does not call a letter missing when the child wrote it', () => {
    for (const [word, attempt] of [['grateful', 'greatful'], ['great', 'grate']]) {
      const result = analyzeAttempt({ word }, attempt)
      expect(result.message).not.toMatch(/missing/)
      expect(result.tags).toEqual(['uncertain'])
      expect(result.message).toBe(`This one is spelled ${word}.`)
    }
  })

  // Generated slips across every word the app knows: no message shows the
  // internal notation, and every "missing", "silent" or "extra" claim holds.
  it('keeps every claim true across a sweep of generated slips', () => {
    const count = (text, letter) => [...text].filter((ch) => ch === letter).length
    const NAMES = { apostrophe: "'", hyphen: '-' }
    const words = [...new Set([
      ...WORD_TIERS.flatMap((tier) => tier.words.map((entry) => entry.word)),
      ...PATTERN_WORDS.map((entry) => entry.word),
    ])].filter((_, at) => at % 3 === 0)
    const vowelSwap = { a: 'e', e: 'i', i: 'a', o: 'u', u: 'o' }
    let checked = 0
    words.forEach((word, n) => {
      const at = n % word.length
      const vowelAt = [...word].findIndex((ch, i) => i >= at % 2 && vowelSwap[ch])
      const doubleAt = [...word].findIndex((ch, i) => word[i + 1] === ch && word[i + 2] !== ch)
      const attempts = [
        word.slice(0, at) + word.slice(at + 1),
        word.slice(0, at) + word[at] + word.slice(at),
        at + 1 < word.length ? word.slice(0, at) + word[at + 1] + word[at] + word.slice(at + 2) : null,
        vowelAt >= 0 ? word.slice(0, vowelAt) + vowelSwap[word[vowelAt]] + word.slice(vowelAt + 1) : null,
        // Triple a doubled letter: hopping <- hoppping.
        doubleAt >= 0 ? word.slice(0, doubleAt) + word[doubleAt] + word.slice(doubleAt) : null,
      ]
      for (const attempt of attempts) {
        if (!attempt || attempt === word) continue
        checked += 1
        const { message, tags } = analyzeAttempt({ word }, attempt)
        const where = `${word} <- ${attempt}: ${message}`
        expect(message, where).not.toMatch(/_/)
        expect(message.length, where).toBeGreaterThan(0)
        tags.forEach((tag) => expect(ERROR_TAGS).toContain(tag))
        const missing = message.match(/^Close\. (.+) (?:is|are) missing:/)
        if (missing) {
          const letters = missing[1].split(/, | and /).map((part) => {
            const name = part.match(/^the (?:silent )?(\S+)/i)[1]
            return NAMES[name] || name
          })
          for (const letter of new Set(letters)) {
            const claimed = letters.filter((item) => item === letter).length
            expect(count(word, letter) - count(attempt, letter), where).toBeGreaterThanOrEqual(claimed)
          }
        }
        const silent = message.match(/There is a silent (\S+) in/)
        if (silent) expect(count(attempt, silent[1]), where).toBeLessThan(count(word, silent[1]))
        if (/ends with a silent e/.test(message)) expect(count(attempt, 'e'), where).toBeLessThan(count(word, 'e'))
        const single = message.match(/There is only one (\S+) there/)
        if (single) {
          const letter = NAMES[single[1]] || single[1]
          expect(count(attempt, letter), where).toBeGreaterThan(count(word, letter))
          // "Only one" is false where a doubled letter got a third.
          expect(attempt.includes(letter.repeat(3)), where).toBe(false)
        }
        const double = message.match(/There are two (\S+)s there, not three/)
        if (double) {
          const letter = NAMES[double[1]] || double[1]
          expect(word.includes(letter.repeat(2)) && !word.includes(letter.repeat(3)), where).toBe(true)
          expect(attempt.includes(letter.repeat(3)), where).toBe(true)
        }
        const none = message.match(/There is no (\S+) in/)
        if (none) expect(word.includes(NAMES[none[1]] || none[1]), where).toBe(false)
      }
    })
    expect(checked).toBeGreaterThan(300)
  })

  // Tripling a doubled letter (hoppping) must never be called "only one".
  // Every word with a double, not a sample: the class of slip is the point.
  it('says a doubled letter has two, not one, when a third is added', () => {
    const words = [...new Set([
      ...WORD_TIERS.flatMap((tier) => tier.words.map((entry) => entry.word)),
      ...PATTERN_WORDS.map((entry) => entry.word),
    ])]
    let checked = 0
    for (const word of words) {
      const at = [...word].findIndex((ch, i) => /[a-z]/.test(ch) && word[i + 1] === ch && word[i + 2] !== ch)
      if (at < 0) continue
      const attempt = word.slice(0, at) + word[at] + word.slice(at)
      const entry = PATTERN_WORDS.find((item) => item.word === word) || { word }
      for (const source of [entry, { word }]) {
        checked += 1
        const { message } = analyzeAttempt(source, attempt)
        const where = `${word} <- ${attempt}: ${message}`
        expect(message, where).not.toMatch(/only one/)
      }
    }
    expect(checked).toBeGreaterThan(40)
    expect(analyzeAttempt(PATTERN_WORDS.find((entry) => entry.word === 'hopping'), 'hoppping').message)
      .toBe('Close. There are two ps there, not three: hopping.')
    expect(analyzeAttempt({ word: 'swimming' }, 'swimmming').message).toBe('Close. There are two ms there, not three: swimming.')
    expect(analyzeAttempt({ word: 'mighty' }, 'mightty').message).toBe('Close. There is only one t there: mighty.')
  })
})
