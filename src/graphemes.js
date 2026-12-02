// A grapheme is the letter or letter group that spells one sound: bright is
// b | r | igh | t. Pattern words carry this alignment by hand (see
// src/curriculum/index.js) and everything that teaches a pattern — sound
// boxes, the missing-grapheme gap, the error feedback — reads it from here.
//
// A split digraph is written 'a_e'. Its vowel sits where the grapheme is and
// its e lands straight after the *next* grapheme, so ['c', 'a_e', 'k'] spells
// cake. That keeps one sound in one slot, which is the whole point of a sound
// box, at the cost of the letters not being a plain join.

export function isSplit(grapheme) {
  return /^[a-z]+_e$/.test(grapheme)
}

// A split digraph needs a following grapheme to wrap, and that grapheme cannot
// itself be split.
export function wellFormed(graphemes) {
  if (!Array.isArray(graphemes) || !graphemes.length) return false
  return graphemes.every((grapheme, index) => {
    if (typeof grapheme !== 'string' || !grapheme) return false
    if (!isSplit(grapheme)) return /^[a-z'-]+$/.test(grapheme)
    const next = graphemes[index + 1]
    return Boolean(next) && !isSplit(next)
  })
}

export function joinGraphemes(graphemes) {
  let out = ''
  let owed = false
  for (const grapheme of graphemes) {
    if (isSplit(grapheme)) {
      if (owed) out += 'e'
      out += grapheme.slice(0, -2)
      owed = true
    } else {
      out += grapheme
      if (owed) {
        out += 'e'
        owed = false
      }
    }
  }
  return owed ? `${out}e` : out
}

// Which letters of the spelled word each grapheme owns, as character indices.
// A split digraph owns two runs: cake → a_e owns [1, 3].
export function graphemeSpans(graphemes) {
  const spans = []
  let position = 0
  let owed = null
  const settle = () => {
    if (!owed) return
    owed.indices.push(position)
    position += 1
    owed = null
  }
  for (const grapheme of graphemes) {
    if (isSplit(grapheme)) {
      settle()
      const lead = grapheme.slice(0, -2)
      const span = { grapheme, indices: Array.from(lead, (_, offset) => position + offset) }
      position += lead.length
      spans.push(span)
      owed = span
    } else {
      spans.push({ grapheme, indices: Array.from(grapheme, (_, offset) => position + offset) })
      position += grapheme.length
      settle()
    }
  }
  settle()
  return spans
}

// The same word with one grapheme spelled another way — how a plausible
// misspelling is made (bright → brite) and how the gap exercise previews a
// choice. Returns null when the swap cannot be spelled, such as a split
// digraph with nothing after it to wrap.
export function swapGrapheme(graphemes, index, replacement) {
  const swapped = graphemes.map((grapheme, at) => (at === index ? replacement : grapheme))
  return wellFormed(swapped) ? swapped : null
}

// Pieces that rejoin by plain concatenation, for the older modes that expect
// `chunks`: a split digraph merges with the grapheme it wraps (c | ake).
export function chunksFor(graphemes) {
  const chunks = []
  for (let index = 0; index < graphemes.length; index += 1) {
    const grapheme = graphemes[index]
    if (isSplit(grapheme) && graphemes[index + 1] && !isSplit(graphemes[index + 1])) {
      chunks.push(`${grapheme.slice(0, -2)}${graphemes[index + 1]}e`)
      index += 1
    } else {
      chunks.push(isSplit(grapheme) ? `${grapheme.slice(0, -2)}e` : grapheme)
    }
  }
  return chunks
}
