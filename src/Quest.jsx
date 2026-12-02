// The tutor's screens: today's quest on the home screen, the one-time
// starting-point check, the pattern map, the discover card inside a trail, and
// the end screens for a quest and for the check. The words they use come from
// quest.js; the trail itself is still App.jsx's Game.

import { useMemo, useState } from 'react'
import { SESSION_BONUS } from './game.js'
import { familyById, patternById } from './curriculum/index.js'
import { patternOverview } from './tutor.js'
import { PatternIntro } from './exercises.jsx'
import {
  STATE_WORDS, describeMission, describePattern, evidenceLine, groupOverview, groupSummary, introWords, missionMinutes,
  patternButtonLabel, patternName, patternTitle, patternsInPlay, scheduleSummary, solidPatterns, soundOf, transferMark, whenText,
} from './quest.js'
import './quest.css'

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

/* ----------------------------------------------------------- home screen -- */

// The primary action in the welcome card. A quest with nothing in it is never
// started: the card says so kindly and points at the trails instead.
export function TodayQuest({ mission, onStart }) {
  const line = describeMission(mission)
  if (!line) {
    return (
      <>
        <p>
          Nothing is waiting for you today. The patterns you have started are resting until their
          next review, so pick any trail below or tap a pattern to practice it.
        </p>
        <a className="primary-button" href="#trails">
          <span>Choose a trail</span>
          <b>Every word stays open</b>
          <i aria-hidden="true">↓</i>
        </a>
      </>
    )
  }
  const minutes = missionMinutes(mission.items)
  return (
    <>
      <p className="quest-line"><b>Today&apos;s quest:</b> {line}.</p>
      <div className="quest-actions">
        <button className="primary-button" type="button" onClick={onStart}>
          <span>Start today&apos;s quest</span>
          <b>About {plural(minutes, 'minute')} · no timer</b>
          <i aria-hidden="true">→</i>
        </button>
        <a className="quest-alt" href="#trails">Or choose a trail yourself ↓</a>
      </div>
    </>
  )
}

// Offered once, never required. Skipping is for good, and says what it means.
export function DiagnosticOffer({ count, onStart, onSkip }) {
  return (
    <section className="quest-offer" aria-labelledby="starting-point">
      <span className="offer-icon" aria-hidden="true">🧭</span>
      <div>
        <span className="soft-label">Optional · just once</span>
        <h2 id="starting-point">Find your starting point</h2>
        <p>
          Listen to about {count} words and type them, so your quests can skip what you already know.
          It is not a test and there is no score. &ldquo;I don&apos;t know&rdquo; is always a fine answer.
        </p>
        <div className="offer-actions">
          <button className="check-button" type="button" onClick={onStart}>Find my starting point</button>
          <button className="tiny-button" type="button" onClick={onSkip}>Skip it and start from the beginning</button>
        </div>
      </div>
    </section>
  )
}

const STATE_ICONS = { new: '○', learning: '◔', practicing: '◑', retained: '●', transfer: '●' }

// `tag` marks a pattern shown outside its family ("Working on", "Next up"),
// which is also when it needs its family's sound spelled out.
// The visible text is laid out in pieces; the accessible name is the same
// information as punctuated sentences (patternButtonLabel), so it does not
// run together as "Practice ai○ Not startedNot tried yet". Shown away from its
// family (`tag`), a pattern goes by its title, which tells ow from ow.
function PatternButton({ pattern, family, tag, onPractice }) {
  const mark = transferMark(pattern.evidence)
  return (
    <button
      className={`pattern-chip state-${pattern.state}`}
      type="button"
      aria-label={patternButtonLabel(pattern, tag)}
      onClick={() => onPractice(pattern.id)}
    >
      {tag ? <span className="pattern-tag">{tag}</span> : null}
      <span className="pattern-top">
        <b className="pattern-name">{tag ? patternTitle(pattern.id) : patternName(pattern)}</b>
        <span className="pattern-state"><i aria-hidden="true">{STATE_ICONS[pattern.state]}</i> {STATE_WORDS[pattern.state]}</span>
      </span>
      {tag ? <small className="pattern-sound">{family.kind === 'grapheme' ? soundOf(family) : family.label}</small> : null}
      <small className="pattern-evidence">{evidenceLine(pattern.evidence)}</small>
      {mark ? <span className="pattern-transfer"><i aria-hidden="true">✦</i> {mark}</span> : null}
    </button>
  )
}

// What is being worked on and what comes next are always in view; the whole
// curriculum is one tap away, grouped and collapsed, so 52 patterns stay
// scannable on a phone.
export function PatternMap({ progress, onPractice }) {
  const overview = useMemo(() => patternOverview(progress), [progress])
  const { now, next } = patternsInPlay(overview)
  const groups = groupOverview(overview)
  const total = overview.reduce((sum, family) => sum + family.patterns.length, 0)
  const [open, setOpen] = useState(false)
  return (
    <section className="tier-section pattern-map" aria-labelledby="pattern-map">
      <div className="section-heading">
        <div><span className="soft-label">SPELLING PATTERNS</span><h2 id="pattern-map">Your pattern map</h2></div>
        <p>Which letters spell which sound. Tap a pattern to practice just that one.</p>
      </div>
      <div className="pattern-grid">
        {now.map((pattern) => (
          <PatternButton key={pattern.id} pattern={pattern} family={pattern.family} tag="Working on" onPractice={onPractice} />
        ))}
        {next ? <PatternButton pattern={next} family={next.family} tag="Next up" onPractice={onPractice} /> : null}
      </div>
      <button
        className="quiet-button pattern-toggle"
        type="button"
        aria-expanded={open}
        aria-controls="all-patterns"
        onClick={() => setOpen((current) => !current)}
      >
        {open ? 'Hide the full map' : `See all ${total} patterns`}
      </button>
      <div id="all-patterns" className="pattern-groups" hidden={!open}>
        {groups.map((group) => (
          <details className="pattern-group" key={group.name}>
            <summary>
              <b>{group.name}</b>
              <small>{groupSummary(group)}</small>
            </summary>
            {group.families.map((family) => (
              <div className="pattern-family" key={family.id}>
                <h3>{family.label} <small>{family.kind === 'grapheme' ? soundOf(family) : family.sound}</small></h3>
                <div className="pattern-grid">
                  {family.patterns.map((pattern) => (
                    <PatternButton key={pattern.id} pattern={pattern} family={family} onPractice={onPractice} />
                  ))}
                </div>
              </div>
            ))}
          </details>
        ))}
      </div>
    </section>
  )
}

/* ------------------------------------------------------------ in a trail -- */

// The discover card for a pattern, shown before the first question about it.
export function PatternIntroStep({ item, items, audio, voiceUri, onReady }) {
  const pattern = patternById(item.patternId)
  const family = familyById(pattern?.familyId)
  const words = useMemo(() => introWords(item.patternId, items), [item.patternId, items])
  if (!pattern) return null
  return (
    <>
      <div className="question-heading">
        <span className="mode-icon" aria-hidden="true">💡</span>
        <div>
          <span className="soft-label">New pattern</span>
          <h1>{pattern.kind === 'grapheme' ? `A way to spell ${soundOf(family)}` : family?.label}</h1>
        </div>
      </div>
      <div className="intro-area">
        <PatternIntro pattern={pattern} words={words} audio={audio} voiceUri={voiceUri} onReady={onReady} />
      </div>
    </>
  )
}

/* ----------------------------------------------------------- end screens -- */

function SessionStats({ summary, progress }) {
  return (
    <div className="complete-stats">
      <div><span aria-hidden="true">⚡</span><b>+{summary.earnedXp + SESSION_BONUS}</b><small>XP earned</small></div>
      <div><span aria-hidden="true">✨</span><b>{progress.fireflies}</b><small>fireflies total</small></div>
      <div><span aria-hidden="true">📝</span><b>{summary.score}</b><small>questions answered</small></div>
    </div>
  )
}

function NewBadge({ badges }) {
  if (!badges.length) return null
  const [badge] = badges
  return (
    <div className="new-badge">
      <span aria-hidden="true">{badge.icon}</span>
      <div><small>NEW BADGE</small><b>{badge.label}</b><p>{badge.detail}</p></div>
    </div>
  )
}

function scheduleLine(summary) {
  const schedule = scheduleSummary(summary.schedule, summary.endedAt)
  if (!schedule) return null
  const { count, nextCount, days } = schedule
  const first = nextCount === count
    ? `${count === 1 ? 'It comes' : 'They come'} back ${whenText(days)}`
    : `The first ${nextCount} come back ${whenText(days)}`
  return `${plural(count, 'word')} from this quest ${count === 1 ? 'is' : 'are'} on your review schedule. ${first}.`
}

// Specific gains, in words: which pattern moved and from where to where, and
// what is scheduled. Effort is the headline, never speed or a score.
export function QuestComplete({ summary, progress, newBadges, nextMission, onKeepGoing, onHome }) {
  const moves = summary.skills || []
  const focusId = summary.focus?.patternId
  const shown = [
    ...moves.filter((move) => move.from !== move.to),
    ...moves.filter((move) => move.from === move.to && move.patternId === focusId),
  ]
  const schedule = scheduleLine(summary)
  const more = nextMission?.items?.length ? nextMission : null
  return (
    <main id="main-content" tabIndex="-1" className="complete-shell">
      <section className="complete-card">
        <div className="celebration" aria-hidden="true"><span>✦</span><span>✧</span><div>🧭</div><span>✧</span><span>✦</span></div>
        <span className="soft-label">QUEST COMPLETE</span>
        <h1>Steady work — quest done!</h1>
        <p>
          You worked through {plural(summary.score, 'question')}
          {summary.practiced ? `, plus ${plural(summary.practiced, 'second look')}` : ''}. Every try helps a
          spelling stick.
        </p>
        {shown.length || schedule ? (
          <ul className="quest-gains">
            {shown.map((move) => (
              <li key={move.patternId}>
                <i aria-hidden="true">✦</i>
                <span>
                  <b>{describePattern(move.patternId)}</b>
                  {move.from === move.to
                    ? ` · still ${STATE_WORDS[move.to].toLowerCase()}, and every try builds it`
                    : ` · ${STATE_WORDS[move.from]} → ${STATE_WORDS[move.to]}`}
                </span>
              </li>
            ))}
            {schedule ? <li><i aria-hidden="true">📅</i><span>{schedule}</span></li> : null}
          </ul>
        ) : null}
        <SessionStats summary={summary} progress={progress} />
        <NewBadge badges={newBadges} />
        <div className="complete-actions">
          {more ? (
            <button className="primary-button" type="button" onClick={onKeepGoing}>
              <span>Keep going</span>
              <b>Another quest · about {plural(missionMinutes(more.items), 'minute')}</b>
              <i aria-hidden="true">→</i>
            </button>
          ) : null}
          <button className={more ? 'quiet-button' : 'primary-button'} type="button" onClick={onHome}>
            {more ? 'Back to trail map' : <><span>Back to trail map</span><i aria-hidden="true">→</i></>}
          </button>
        </div>
        {more ? null : <p className="quest-rest">That is everything for today. The words you practiced will be back when they are due.</p>}
      </section>
    </main>
  )
}

// A spelling stands on its own in a list (igh, oa, and ow told apart from ow);
// a convention reads better as its phrase (tricky words with odd sounds).
function solidName(patternId) {
  const pattern = patternById(patternId)
  return pattern?.grapheme ? patternTitle(patternId) : describePattern(patternId)
}

// No score, by design: which patterns look solid, and where the quests start.
export function DiagnosticComplete({ summary, nextMission, onStartQuest, onHome }) {
  const solid = solidPatterns(summary.results)
  const start = nextMission?.focus ? describePattern(nextMission.focus.patternId) : null
  const ready = nextMission?.items?.length > 0
  return (
    <main id="main-content" tabIndex="-1" className="complete-shell">
      <section className="complete-card">
        <div className="celebration" aria-hidden="true"><span>✦</span><span>✧</span><div>🧭</div><span>✧</span><span>✦</span></div>
        <span className="soft-label">STARTING POINT FOUND</span>
        <h1>That&apos;s your starting point</h1>
        <p>Your quests will now begin in the right place. There was no score: this was about finding where to start.</p>
        <ul className="quest-gains">
          <li>
            <i aria-hidden="true">✦</i>
            <span>
              {solid.length
                ? <><b>Looking solid already:</b> {solid.map(solidName).join(', ')}. Quests will come back to these later rather than first.</>
                : <>Every pattern is still open, so your quests will start at the beginning and build up from there.</>}
            </span>
          </li>
          {start ? (
            <li><i aria-hidden="true">🧭</i><span><b>Your trail starts with:</b> {start}.</span></li>
          ) : null}
        </ul>
        <div className="complete-actions">
          {ready ? (
            <button className="primary-button" type="button" onClick={onStartQuest}>
              <span>Start today&apos;s quest</span>
              <b>About {plural(missionMinutes(nextMission.items), 'minute')} · no timer</b>
              <i aria-hidden="true">→</i>
            </button>
          ) : null}
          <button className={ready ? 'quiet-button' : 'primary-button'} type="button" onClick={onHome}>
            {ready ? 'Back to trail map' : <><span>Back to trail map</span><i aria-hidden="true">→</i></>}
          </button>
        </div>
      </section>
    </main>
  )
}
