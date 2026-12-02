import { useEffect, useMemo, useRef, useState } from 'react'
import { shuffle } from './game.js'
import { graphemeSpans, isSplit, joinGraphemes, swapGrapheme } from './graphemes.js'
import { familyById } from './curriculum/index.js'
import { speak } from './speech.js'
import { SpellingInput } from './modes.jsx'
import './exercises.css'

// ── Pure helpers ─────────────────────────────────────────────────────────────

// How a grapheme reads on a tile. A split digraph is stored as 'a_e', but an
// underscore looks like a typo on a button, so it is shown as a dash: a–e.
export function displayGrapheme(grapheme) {
  return isSplit(grapheme) ? grapheme.replace('_', '–') : grapheme
}

// Spoken form for aria-labels: "a dash e" reads better than "a en dash e".
function speakGrapheme(grapheme) {
  return isSplit(grapheme) ? grapheme.replace('_', ' dash ') : grapheme.split('').join(' ')
}

// Letter positions the focus grapheme owns in the spelled word. A split
// digraph owns two separated letters (cake → [1, 3]).
export function focusIndices(item) {
  const span = graphemeSpans(item.graphemes)[item.focus]
  return span ? span.indices : []
}

// Same set of positions, regardless of the order they were tapped in.
export function sameIndices(a, b) {
  if (a.length !== b.length) return false
  const sorted = [...b].sort((x, y) => x - y)
  return [...a].sort((x, y) => x - y).every((value, at) => value === sorted[at])
}

// Tiles for sound boxes: every grapheme of the word, plus up to two decoys
// from the wrong options. Decoys that equal a grapheme already in the word are
// dropped, because two identical tiles make a decoy that is secretly correct.
// Each tile carries its own id so repeated graphemes (t…t) stay distinct.
export function buildTiles(item, random = Math.random) {
  const real = item.graphemes.map((text, at) => ({ id: `g${at}`, text }))
  const taken = new Set(item.graphemes)
  const decoys = []
  for (const text of shuffle((item.options || []).slice(1), random)) {
    if (decoys.length >= 2) break
    if (taken.has(text)) continue
    taken.add(text)
    decoys.push({ id: `d${decoys.length}`, text })
  }
  return shuffle([...real, ...decoys], random)
}

// Slots hold a tile id or null. A tapped tile fills the first empty slot.
export function placeTile(slots, tileId) {
  if (slots.includes(tileId)) return slots
  const at = slots.indexOf(null)
  if (at === -1) return slots
  return slots.map((slot, index) => (index === at ? tileId : slot))
}

// Tapping a filled box hands its tile back.
export function returnTile(slots, at) {
  return slots.map((slot, index) => (index === at ? null : slot))
}

export function placedGraphemes(slots, tiles) {
  const byId = new Map(tiles.map((tile) => [tile.id, tile.text]))
  return slots.map((id) => (id === null ? null : byId.get(id)))
}

// What the whole word would read if this option went in the gap, or null when
// it cannot be spelled (a split digraph with nothing to wrap).
export function previewSpelling(item, option) {
  const swapped = swapGrapheme(item.graphemes, item.focus, option)
  return swapped ? joinGraphemes(swapped) : null
}

// Gap options, shuffled, minus any that cannot be previewed as a word.
export function gapOptions(item, random = Math.random) {
  return shuffle([...new Set(item.options || [])], random).filter((option) => previewSpelling(item, option) !== null)
}

// After a miss in the pattern detective: which letters were the answer, by
// name, so the marked tiles are said in words as well as colour and ticks.
export function spotAnswer(item, family) {
  const letters = focusIndices(item).map((at) => item.word[at])
  if (!letters.length) return ''
  const named = letters.length === 1 ? `The letter ${letters[0]}` : `The letters ${letters.slice(0, -1).join(', ')} and ${letters.at(-1)}`
  const verb = letters.length === 1 ? 'is' : 'are'
  if (item.kind === 'tricky') return `${named} ${verb} the tricky part of ${item.word}.`
  if (item.kind === 'suffix') return `${named} ${verb} where ${item.word} changes when the ending goes on.`
  const sound = String(family?.sound || '').split(', as in')[0]
  return sound ? `${named} spell${letters.length === 1 ? 's' : ''} ${sound} in ${item.word}.` : `${named} ${verb} the pattern in ${item.word}.`
}

// What each mis-sorted card was put with and where it belongs, in the order
// they were sorted. `mistakes` holds { word, chose, belongs } bin labels.
export function sortMistakeLines(mistakes) {
  return (mistakes || []).map((entry) => `${entry.word} goes with ${entry.belongs}, not ${entry.chose}`)
}

export function spotPrompt(item, family) {
  if (item.kind === 'tricky') return 'Tap the tricky part'
  if (item.kind === 'suffix') return 'Tap the letters that make the ending change'
  const sound = family?.sound
  return sound ? `Tap the letters that spell ${sound}` : 'Tap the letters that make the pattern'
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// The sentence cut around its first whole-word occurrence of `word`, so the
// middle can be swapped for a misspelling or a blank. Null if it is absent.
export function splitSentence(sentence, word) {
  const match = new RegExp(`(^|[^A-Za-z])(${escapeRegExp(word)})(?![A-Za-z])`, 'i').exec(sentence || '')
  if (!match) return null
  const start = match.index + match[1].length
  return { before: sentence.slice(0, start), match: match[2], after: sentence.slice(start + match[2].length) }
}

export function sortSummary(total, mistakes) {
  return `${total - mistakes}/${total}`
}

// The word's letters, each flagged if it belongs to the focus grapheme.
export function letterFlags(graphemes, focus) {
  const word = joinGraphemes(graphemes)
  const owned = new Set(graphemeSpans(graphemes)[focus]?.indices || [])
  return Array.from(word, (letter, at) => ({ letter, focus: owned.has(at) }))
}

// ── Small shared pieces ──────────────────────────────────────────────────────

function Mark({ state }) {
  if (state !== 'is-correct' && state !== 'is-wrong') return null
  return <i className="option-mark" aria-hidden="true">{state === 'is-correct' ? '✓' : '✕'}</i>
}

function verdict(feedback) {
  return feedback ? (feedback.isCorrect ? 'is-correct' : 'is-wrong') : ''
}

// A word letter by letter with the focus grapheme picked out. Highlight is
// bold + underline + tint, never colour alone.
export function GraphemeWord({ graphemes, focus, className = '' }) {
  const letters = useMemo(() => letterFlags(graphemes, focus), [graphemes, focus])
  return (
    <span className={`gw ${className}`} aria-label={joinGraphemes(graphemes)}>
      {letters.map((entry, at) => (
        <span className={entry.focus ? 'gw-letter is-focus' : 'gw-letter'} aria-hidden="true" key={at}>{entry.letter}</span>
      ))}
    </span>
  )
}

function CheckButton({ disabled, onClick, children = 'Check' }) {
  return (
    <button className="check-button ex-check" type="button" disabled={disabled} onClick={onClick}>
      {children}
    </button>
  )
}

// ── 1. Sound boxes ───────────────────────────────────────────────────────────

export function BoxesQuestion({ item, onAnswer, feedback }) {
  const tiles = useMemo(() => buildTiles(item), [item])
  const [slots, setSlots] = useState(() => item.graphemes.map(() => null))
  const disabled = Boolean(feedback)
  const placed = placedGraphemes(slots, tiles)
  const full = !slots.includes(null)
  const nextEmpty = slots.indexOf(null)
  const state = verdict(feedback)

  function check() {
    if (!full || disabled) return
    const spelled = joinGraphemes(placed)
    onAnswer(spelled === item.word, spelled)
  }

  return (
    <>
      <div className={`ex-boxes ${state}`} role="group" aria-label="Sound boxes, one for each sound in the word">
        {item.graphemes.map((grapheme, at) => {
          const label = `box ${at + 1} of ${item.graphemes.length}`
          if (disabled) {
            // After feedback the boxes show the right answer, focus box marked.
            const isFocus = at === item.focus
            return (
              <span
                className={`ex-box is-filled ${isFocus ? 'is-focus' : ''}`}
                role="img"
                aria-label={`${label}: ${speakGrapheme(grapheme)}${isFocus ? ', the pattern' : ''}`}
                key={at}
              >
                {displayGrapheme(grapheme)}
              </span>
            )
          }
          if (placed[at] === null) {
            return (
              <span
                className={`ex-box ${at === nextEmpty ? 'is-next' : ''}`}
                role="img"
                aria-label={`empty ${label}`}
                key={at}
              />
            )
          }
          return (
            <button
              className="ex-box is-filled"
              type="button"
              aria-label={`${label}: ${speakGrapheme(placed[at])}, tap to take it back`}
              onClick={() => setSlots((current) => returnTile(current, at))}
              key={at}
            >
              {displayGrapheme(placed[at])}
            </button>
          )
        })}
      </div>
      {/* After the answer the boxes show the right spelling; the leftover tiles
          only take up the room the feedback needs on a phone. */}
      {disabled ? null : (
        <>
          <div className="ex-tiles" role="group" aria-label="Sound tiles">
            {tiles.map((tile) => {
              const used = slots.includes(tile.id)
              return (
                <button
                  className={`ex-tile ${used ? 'is-used' : ''}`}
                  type="button"
                  key={tile.id}
                  disabled={disabled || used}
                  aria-label={speakGrapheme(tile.text)}
                  onClick={() => setSlots((current) => placeTile(current, tile.id))}
                >
                  {displayGrapheme(tile.text)}
                </button>
              )
            })}
          </div>
          <CheckButton disabled={disabled || !full} onClick={check} />
        </>
      )}
    </>
  )
}

// ── 2. Missing grapheme ──────────────────────────────────────────────────────

export function GapQuestion({ item, onAnswer, feedback }) {
  const options = useMemo(() => gapOptions(item), [item])
  const [picked, setPicked] = useState(null)
  const disabled = Boolean(feedback)
  const preview = picked === null ? null : previewSpelling(item, picked)
  const shown = feedback ? item.graphemes[item.focus] : picked
  const state = verdict(feedback)

  return (
    <>
      <div
        className="ex-gap-word"
        aria-label={`Word with a missing sound: ${item.graphemes.map((grapheme, at) => (at === item.focus ? 'blank' : speakGrapheme(grapheme))).join(', ')}`}
      >
        {item.graphemes.map((grapheme, at) => {
          const isGap = at === item.focus
          return (
            <span className={`ex-gtile ${isGap ? `is-gap ${state}` : ''}`} key={at}>
              {isGap ? (shown ? displayGrapheme(shown) : '?') : displayGrapheme(grapheme)}
            </span>
          )
        })}
      </div>
      <p className="ex-preview" aria-live="polite">
        {feedback ? item.word : preview ? <>That spells <b>{preview}</b></> : 'Pick a spelling to see the word'}
      </p>
      <div className="ex-options" role="group" aria-label="Spellings to choose from">
        {options.map((option) => {
          const optionState = feedback
            ? (option === item.graphemes[item.focus] ? 'is-correct' : option === picked ? 'is-wrong' : 'is-muted')
            : ''
          return (
            <button
              className={`chunk-option ex-option ${picked === option && !feedback ? 'is-picked' : ''} ${optionState}`}
              type="button"
              key={option}
              disabled={disabled}
              aria-pressed={picked === option}
              aria-label={speakGrapheme(option)}
              onClick={() => setPicked(option)}
            >
              {displayGrapheme(option)}
              <Mark state={optionState} />
            </button>
          )
        })}
      </div>
      {disabled ? null : (
        <CheckButton disabled={preview === null} onClick={() => onAnswer(preview === item.word, preview)} />
      )}
    </>
  )
}

// ── 3. Pattern detective ─────────────────────────────────────────────────────

export function SpotQuestion({ item, onAnswer, feedback }) {
  const target = useMemo(() => focusIndices(item), [item])
  const family = familyById(item.familyId)
  const [selected, setSelected] = useState([])
  const disabled = Boolean(feedback)
  const letters = Array.from(item.word)

  function toggle(at) {
    if (disabled) return
    setSelected((current) => (current.includes(at) ? current.filter((value) => value !== at) : [...current, at]))
  }

  function check() {
    const chosen = [...selected].sort((a, b) => a - b)
    onAnswer(sameIndices(chosen, target), chosen.map((at) => letters[at]).join(''))
  }

  return (
    <>
      <p className="ex-prompt">{spotPrompt(item, family)}</p>
      <div className="ex-letters" role="group" aria-label={`Letters of the word: ${letters.join(' ')}`}>
        {letters.map((letter, at) => {
          const on = selected.includes(at)
          const isTarget = target.includes(at)
          let state = ''
          if (feedback) state = isTarget ? 'is-correct' : on ? 'is-wrong' : 'is-muted'
          return (
            <button
              className={`ex-letter ${on && !feedback ? 'is-on' : ''} ${state}`}
              type="button"
              key={at}
              disabled={disabled}
              aria-pressed={on}
              aria-label={`${letter}, letter ${at + 1} of ${letters.length}${feedback && isTarget ? ', part of the pattern' : ''}`}
              onClick={() => toggle(at)}
            >
              {letter}
              <Mark state={state} />
            </button>
          )
        })}
      </div>
      {feedback && !feedback.isCorrect ? <p className="ex-answer-note">{spotAnswer(item, family)}</p> : null}
      {disabled ? null : <CheckButton disabled={!selected.length} onClick={check} />}
    </>
  )
}

// ── 4. Word sort ─────────────────────────────────────────────────────────────

export function SortQuestion({ item, onAnswer, feedback, audio, voiceUri }) {
  const cards = useMemo(() => shuffle(item.cards || []), [item])
  const bins = item.bins || []
  const [at, setAt] = useState(0)
  // placed[patternId] = words already sorted into that bin, in order.
  const [placed, setPlaced] = useState({})
  // Every card that went to the wrong pile: which pile it was put on and the
  // one it belongs with, for the summary once the sort is done.
  const [wrong, setWrong] = useState([])
  const mistakes = wrong.length
  // After a wrong tap on a card that is not the last: where it belonged,
  // held until the child taps Next so nothing is timed.
  const [pending, setPending] = useState(null)
  const [note, setNote] = useState(null)
  const answered = useRef(false)
  const done = at >= cards.length
  const card = done ? null : cards[at]

  // Heard, not seen: the card is spoken when it arrives. Not on every render.
  useEffect(() => {
    if (audio && card) speak(card.word, { voiceUri })
  }, [audio, card, voiceUri])

  function drop(cardWord, binId) {
    setPlaced((current) => ({ ...current, [binId]: [...(current[binId] || []), cardWord] }))
  }

  function choose(bin) {
    if (!card || pending || feedback || answered.current) return
    const right = bin.patternId === card.patternId
    const misses = mistakes + (right ? 0 : 1)
    const last = at === cards.length - 1
    const home = bins.find((entry) => entry.patternId === card.patternId)
    drop(card.word, card.patternId)
    setNote(right
      ? { ok: true, text: `${card.word} goes with ${bin.label}` }
      : { ok: false, text: `${card.word} goes with ${home?.label ?? 'the other pile'}, not ${bin.label}.` })
    if (!right) setWrong((current) => [...current, { word: card.word, chose: bin.label, belongs: home?.label ?? 'the other pile' }])
    if (last) {
      answered.current = true
      setAt(at + 1)
      onAnswer(misses === 0, sortSummary(cards.length, misses))
    } else if (right) {
      setAt(at + 1)
    } else {
      setPending(card)
    }
  }

  function next() {
    setPending(null)
    setAt((current) => current + 1)
  }

  const missedWords = new Set(wrong.map((entry) => entry.word))
  const shownCard = pending || card
  const blank = shownCard ? splitSentence(shownCard.sentence, shownCard.word) : null

  return (
    <>
      <div className="ex-sort-card" aria-live="polite">
        {done ? (
          <>
            <p className="ex-sort-done">All sorted · {sortSummary(cards.length, mistakes)}</p>
            {wrong.length ? (
              <div className="ex-sort-mixups">
                <p>{wrong.length === 1 ? 'This one went to the wrong pile:' : 'These went to the wrong pile:'}</p>
                <ul>
                  {sortMistakeLines(wrong).map((line, index) => <li key={wrong[index].word}><span aria-hidden="true">→ </span>{line}</li>)}
                </ul>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <p className="ex-sort-count">Word {at + 1} of {cards.length}</p>
            {audio ? (
              <>
                {pending ? <p className="ex-sort-word">{pending.word}</p> : null}
                <button className="ex-hear" type="button" disabled={Boolean(pending)} onClick={() => speak(card.word, { voiceUri })}>
                  <span aria-hidden="true">🔊</span> Hear it again
                </button>
              </>
            ) : (
              <p className="ex-sort-sentence">
                {blank ? (
                  <>
                    {blank.before}
                    {pending ? <b>{blank.match}</b> : <span className="ex-blank" aria-label="blank">_____</span>}
                    {blank.after}
                  </>
                ) : (shownCard.sentence)}
              </p>
            )}
          </>
        )}
        {note && !done ? (
          <p className={`ex-sort-note ${note.ok ? 'is-ok' : 'is-oops'}`}>
            <span aria-hidden="true">{note.ok ? '✓' : '→'}</span> {note.text}
          </p>
        ) : null}
        {pending ? (
          <button className="check-button ex-check" type="button" onClick={next}>Next word →</button>
        ) : null}
      </div>
      <div className="ex-bins" role="group" aria-label="Piles">
        {bins.map((bin) => {
          const words = placed[bin.patternId] || []
          return (
            <button
              className="ex-bin"
              type="button"
              key={bin.patternId}
              disabled={done || Boolean(pending) || Boolean(feedback)}
              aria-label={`${bin.label}, ${words.length ? `holds ${words.join(', ')}` : 'empty'}${
                words.some((word) => missedWords.has(word)) ? `. Moved here: ${words.filter((word) => missedWords.has(word)).join(', ')}` : ''}`}
              onClick={() => choose(bin)}
            >
              <b className="ex-bin-label">{bin.label}</b>
              <span className="ex-bin-words">
                {words.map((word) => (
                  <i key={word} className={missedWords.has(word) ? 'is-moved' : ''}>
                    {word}{missedWords.has(word) ? <span className="ex-sr"> (moved here)</span> : null}
                  </i>
                ))}
              </span>
            </button>
          )
        })}
      </div>
    </>
  )
}

// ── 5. Spelling detective ────────────────────────────────────────────────────

export function FixQuestion({ item, onAnswer, feedback }) {
  const wrong = item.distractors?.[0] || item.word
  const parts = useMemo(() => splitSentence(item.sentence, item.word), [item])
  return (
    <>
      <p className="ex-suspect-line">
        {parts ? (
          <>
            {parts.before}
            <mark className="ex-suspect">{wrong}<span className="ex-sr"> (misspelled)</span></mark>
            {parts.after}
          </>
        ) : (
          <mark className="ex-suspect">{wrong}<span className="ex-sr"> (misspelled)</span></mark>
        )}
      </p>
      <p className="ex-hint">One word is spelled wrong. Type it the right way.</p>
      <SpellingInput
        id="fixed-word"
        label="Type the correct spelling"
        placeholder="Fix the word…"
        item={item}
        onAnswer={onAnswer}
        feedback={feedback}
      />
    </>
  )
}

// ── 6. Suffix words ──────────────────────────────────────────────────────────

export function BuildQuestion({ item, onAnswer, feedback }) {
  return (
    <>
      <div className="ex-sum" role="img" aria-label={`${item.base} plus ${item.suffix}`}>
        <span className="ex-gtile" aria-hidden="true">{item.base}</span>
        <span className="ex-plus" aria-hidden="true">+</span>
        <span className="ex-gtile" aria-hidden="true">{item.suffix}</span>
      </div>
      {/* No note here: a word's note often spells the answer ("Hoping, with one
          p"), so Game shows it only in the feedback, after the answer. */}
      <SpellingInput
        id="built-word"
        label="Type the whole word"
        placeholder="Put them together…"
        item={item}
        onAnswer={onAnswer}
        feedback={feedback}
      />
    </>
  )
}

// ── 7. Pattern introduction ──────────────────────────────────────────────────

// The card's heading (PatternIntroStep) already names the sound or the family,
// so the card itself does not repeat it: on a short phone that line pushed
// "Got it" off the screen, and its "as in cake" example sat under ai.
export function PatternIntro({ pattern, words = [], audio, voiceUri, onReady }) {
  const examples = words.slice(0, 3)
  return (
    <div className="ex-intro">
      <p className="ex-intro-label" aria-label={pattern.label}>{displayGrapheme(pattern.label)}</p>
      {pattern.tip ? <p className="ex-intro-tip">{pattern.tip}</p> : null}
      <ul className="ex-intro-words">
        {examples.map((entry) => (
          <li key={entry.word}>
            <GraphemeWord graphemes={entry.graphemes} focus={entry.focus} className="ex-intro-word" />
            {audio ? (
              <button
                className="ex-hear ex-hear-small"
                type="button"
                aria-label={`Hear ${entry.word}`}
                onClick={() => speak(entry.word, { voiceUri })}
              >
                <span aria-hidden="true">🔊</span>
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      <button className="check-button ex-check" type="button" onClick={onReady}>Got it →</button>
    </div>
  )
}

// ── Registry ─────────────────────────────────────────────────────────────────

// Same shape as MODE_REGISTRY. `quiet` marks a mode where the app must not
// read the word aloud itself: for the sort it would give the answer away.
export const EXERCISE_REGISTRY = {
  boxes: { component: BoxesQuestion, eyebrow: 'Sound boxes', title: 'Build the word, one sound per box', icon: '🔲' },
  gap: { component: GapQuestion, eyebrow: 'Missing spelling', title: 'Which spelling is right?', icon: '🧩' },
  spot: { component: SpotQuestion, eyebrow: 'Pattern detective', title: 'Find the pattern', icon: '🔍' },
  sort: { component: SortQuestion, eyebrow: 'Word sort', title: 'Sort each word to its pile', icon: '🗂️', quiet: true },
  fix: { component: FixQuestion, eyebrow: 'Spelling detective', title: 'Fix the misspelled word', icon: '🕵️' },
  build: { component: BuildQuestion, eyebrow: 'Build the word', title: 'Put the pieces together', icon: '➕' },
}
