// The grown-up progress report, reached from Players & word lists. It only
// reads this player's local progress; nothing is sent anywhere. The print
// rules in report.css strip the app chrome the same way the print sheets do.

import { useMemo } from 'react'
import { patternOverview, reportSummary } from './tutor.js'
import { STATE_WORDS, describePattern, evidenceLine, rememberedPatterns, transferMark } from './quest.js'
import {
  MAX_SUGGESTIONS, describeConfusion, describeMisspelling, describeTally, hasHistory, plural, stageCounts, suggestNext,
} from './report.js'
import './report.css'

const STATE_ICONS = { new: '○', learning: '◔', practicing: '◑', retained: '●', transfer: '●' }
const SHOWN_IN_PROGRESS = 12

// Counts answers, and says so: a word typed on three days is three answers.
// How many different words they were sits underneath.
function Tally({ label, tally, children }) {
  const read = describeTally(tally)
  return (
    <div className="report-stat">
      <dt>{label}</dt>
      <dd>
        {read.counts ? <b>{read.counts}</b> : <b>None yet</b>}
        {read.words ? <small>{read.words}</small> : null}
        {read.counts && !read.enough ? <small>Not enough yet to compare.</small> : null}
        {children}
      </dd>
    </div>
  )
}

export default function Report({ profile, pool, onBack, onPracticePattern, onStartQuest }) {
  const { progress } = profile
  const now = useMemo(() => Date.now(), [progress])
  const summary = useMemo(() => reportSummary(progress, { now, pool }), [progress, now, pool])
  const overview = useMemo(() => patternOverview(progress), [progress])
  const anything = hasHistory(summary, overview)
  const suggestions = useMemo(() => suggestNext(summary, overview), [summary, overview])
  const stages = stageCounts(summary.patterns)
  const carriesOver = summary.patterns.transfer
  const remembered = rememberedPatterns(overview)
  const inProgress = overview
    .flatMap((family) => family.patterns)
    .filter((pattern) => pattern.state === 'learning' || pattern.state === 'practicing')
  const today = new Date(now).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })

  return (
    <main id="main-content" tabIndex="-1" className="rewards-shell family-shell print-shell report-shell">
      <div className="report-controls">
        <button className="back-button" type="button" onClick={onBack}>← Players & word lists</button>
      </div>
      <div className="rewards-heading">
        <span className="soft-label">GROWN-UPS</span>
        <h1>{profile.name}&apos;s progress report</h1>
        <p className="report-date">Spell Trail · {today}</p>
        <p>
          This is a record of the practice done in Spell Trail, not an assessment of {profile.name}.
          It is worked out from this device and never sent anywhere.
        </p>
      </div>
      <div className="report-controls report-actions">
        <button className="check-button" type="button" onClick={() => window.print()}>Print this report</button>
        <span className="field-help">Or choose &ldquo;Save as PDF&rdquo; in the print dialog.</span>
      </div>

      {!anything ? (
        <section className="family-card report-card" aria-labelledby="report-empty">
          <h2 id="report-empty">Nothing to show yet</h2>
          <p>
            Once {profile.name} has played a quest or a trail, this page will fill in with:
          </p>
          <ul className="report-list">
            <li>how many answers were spelled right from hearing the word, this week and last week</li>
            <li>whether words are still right a day or more later, and in words never practiced</li>
            <li>the mix-ups that come up most, and the words that were misspelled</li>
            <li>which spelling patterns have been started, and what to try next</li>
          </ul>
        </section>
      ) : (
        <>
          <section className="family-card report-card" aria-labelledby="report-typed">
            <h2 id="report-typed">Spelling from sound alone</h2>
            <p className="field-help">
              Each answer typed after hearing the word, on the first try. A word typed more than once counts
              each time. Words not yet taught are left out.
            </p>
            <dl className="report-stats">
              <Tally label="Last 7 days" tally={summary.typed.last7} />
              <Tally label="The 7 days before" tally={summary.typed.previous7} />
            </dl>
          </section>

          <section className="family-card report-card" aria-labelledby="report-sticks">
            <h2 id="report-sticks">Does it stick?</h2>
            <dl className="report-stats">
              <Tally label="Reviews after a day or more" tally={summary.delayed}>
                <small>Answers typed when a word came back a day or more after it was last practiced.</small>
              </Tally>
              <Tally label="Words never practiced" tally={summary.transfer}>
                <small>New words that use a pattern already learned, each asked once.</small>
              </Tally>
            </dl>
          </section>

          <section className="family-card report-card" aria-labelledby="report-mixups">
            <h2 id="report-mixups">Mix-ups</h2>
            {summary.confusions.length ? (
              <ul className="report-list">
                {summary.confusions.map((confusion) => {
                  const read = describeConfusion(confusion)
                  return (
                    <li key={`${confusion.patternId}-${confusion.wrote}`}>
                      <b>{read.line}</b>
                      <small>Pattern: {read.pattern}</small>
                    </li>
                  )
                })}
              </ul>
            ) : <p className="empty-note">No repeated mix-ups so far.</p>}
          </section>

          <section className="family-card report-card" aria-labelledby="report-recent">
            <h2 id="report-recent">Recent misspellings</h2>
            {summary.recentMisspellings.length ? (
              <ul className="report-list report-misses">
                {summary.recentMisspellings.map((entry, at) => {
                  const read = describeMisspelling(entry, now)
                  return (
                    <li key={`${entry.word}-${entry.at}-${at}`}>
                      <span className="report-word">
                        <b>{read.word}</b>
                        {read.typed ? <> typed as <span className="report-typed">{read.typed}</span></> : null}
                      </span>
                      <small>{read.slip} · {read.when}</small>
                    </li>
                  )
                })}
              </ul>
            ) : <p className="empty-note">No misspelled words to show.</p>}
          </section>

          <section className="family-card report-card" aria-labelledby="report-patterns">
            <h2 id="report-patterns">Patterns</h2>
            <ul className="report-stages">
              {stages.map((stage) => (
                <li key={stage.id}><i aria-hidden="true">{STATE_ICONS[stage.id]}</i><b>{stage.count}</b> {stage.label}</li>
              ))}
            </ul>
            {remembered.length ? (
              <>
                <h3>Remembered</h3>
                <ul className="report-chips" aria-label="Remembered patterns">
                  {remembered.map((pattern) => (
                    <li key={pattern.id}>
                      {pattern.name}
                      {pattern.carries ? <><i aria-hidden="true"> ✦</i><span className="ex-sr"> (also works in new words)</span></> : null}
                    </li>
                  ))}
                </ul>
                {carriesOver ? (
                  <p className="field-help report-key">
                    <i aria-hidden="true">✦ </i>{plural(carriesOver, 'pattern')} of those also worked in words not practiced.
                  </p>
                ) : null}
              </>
            ) : null}
            {inProgress.length ? (
              <>
                <h3>In progress</h3>
                <ul className="report-list">
                  {inProgress.slice(0, SHOWN_IN_PROGRESS).map((pattern) => {
                    const mark = transferMark(pattern.evidence)
                    return (
                      <li key={pattern.id}>
                        <b>{describePattern(pattern.id)}</b>
                        <small>
                          <i aria-hidden="true">{STATE_ICONS[pattern.state]}</i> {STATE_WORDS[pattern.state]} · {evidenceLine(pattern.evidence)}{mark ? ` · ${mark}` : ''}
                        </small>
                      </li>
                    )
                  })}
                </ul>
                {inProgress.length > SHOWN_IN_PROGRESS ? <p className="field-help">and {inProgress.length - SHOWN_IN_PROGRESS} more.</p> : null}
              </>
            ) : <p className="empty-note">No pattern is part way through right now.</p>}
          </section>

          <section className="family-card report-card" aria-labelledby="report-next">
            <h2 id="report-next">What to try next</h2>
            {suggestions.length ? (
              <ul className="report-list report-next">
                {suggestions.slice(0, MAX_SUGGESTIONS).map((item) => (
                  <li key={item.kind === 'quest' ? 'quest' : item.patternId}>
                    <span>{item.text}</span>
                    <button
                      className="quiet-button report-go"
                      type="button"
                      onClick={() => (item.kind === 'quest' ? onStartQuest() : onPracticePattern(item.patternId))}
                    >
                      {item.kind === 'quest' ? 'Start today’s quest' : 'Practice this pattern'}
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="empty-note">Nothing to suggest yet. A few more trails will give this page something to go on.</p>}
          </section>
        </>
      )}
    </main>
  )
}
