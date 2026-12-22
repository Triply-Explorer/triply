import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { ArrowRightIcon, SparklesIcon } from '../../components/icons.tsx'
import { TriplyAiMark } from './TriplyAiMark.tsx'
import { type EditProposal, MAX_MESSAGE_LENGTH } from './aiApi.ts'

export interface ChatEntry {
  id: string
  /** user / assistant: the conversation; event: what the app did (saved, applied, failed). */
  role: 'user' | 'assistant' | 'event'
  content: string
  tone?: 'info' | 'error' | 'success'
  /** From the assistant: why a request is impractical, and what it left out. */
  impractical?: string | null
  skipped?: string[]
}

const CHANGE_LABEL: Record<EditProposal['changes'][number]['kind'], string> = {
  add: 'Add',
  remove: 'Remove',
  move: 'Move',
  time: 'Time',
  reorder: 'Reorder',
  add_days: 'Extend',
}

function ProposalCard({
  proposal,
  readOnly,
  applying,
  onApply,
  onDiscard,
}: {
  proposal: EditProposal
  readOnly: boolean
  applying: boolean
  onApply: (confirmRemovals: boolean) => void
  onDiscard: () => void
}) {
  const id = useId()
  const [confirmed, setConfirmed] = useState(false)
  const needsConfirm = proposal.requiresConfirmation || proposal.removals.length > 0

  return (
    <section className="ai-proposal" aria-labelledby={`${id}-title`}>
      <p id={`${id}-title`} className="ai-proposal-title">
        <SparklesIcon className="size-4" aria-hidden="true" />
        Suggested changes
      </p>
      <ul className="ai-proposal-list">
        {proposal.changes.map((change, index) => (
          <li key={`${change.kind}-${index}`}>
            <span className="ai-tag" data-kind={change.kind === 'remove' ? 'removed' : 'new'}>
              {CHANGE_LABEL[change.kind]}
            </span>
            <span>
              {change.description}
              {change.dayNumber !== null && (
                <span className="ai-muted"> · Day {change.dayNumber}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      {proposal.newEndDate !== null && (
        <p className="ai-hint">The trip would end on {proposal.newEndDate}.</p>
      )}
      {readOnly ? (
        <p className="ai-hint">
          You are a viewer of this trip: only its owner and editors can apply changes.
        </p>
      ) : (
        <>
          {needsConfirm && (
            <label className="ai-confirm">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(event) => setConfirmed(event.target.checked)}
              />
              <span>
                I understand this removes {proposal.removals.length}{' '}
                {proposal.removals.length === 1 ? 'stop' : 'stops'}
                {proposal.removals.length > 0 &&
                  ` (${proposal.removals.map((removal) => removal.name).join(', ')})`}
                , with their notes and photos.
              </span>
            </label>
          )}
          <div className="ai-proposal-actions">
            <button
              type="button"
              className="ai-btn ai-btn-ghost"
              disabled={applying}
              onClick={onDiscard}
            >
              Discard
            </button>
            <button
              type="button"
              className="ai-btn ai-btn-gold"
              disabled={applying || (needsConfirm && !confirmed)}
              onClick={() => onApply(needsConfirm && confirmed)}
            >
              {applying ? 'Applying…' : 'Apply to trip'}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

/**
 * The Triply AI conversation. The transcript is kept by the workspace (and sent with each
 * request); answers come only from the backend. Proposals are applied or discarded here.
 */
export function AssistantChat({
  entries,
  pending,
  pendingLabel,
  placeholder,
  disabledReason,
  emptyText,
  quickPrompts,
  proposal,
  readOnly,
  applying,
  onSend,
  onApply,
  onDiscard,
}: {
  entries: ChatEntry[]
  pending: boolean
  pendingLabel: string
  placeholder: string
  /** Set when chatting is not possible yet (e.g. nothing generated). */
  disabledReason: string | null
  /** Shown in the empty conversation; defaults to disabledReason or a general hint. */
  emptyText?: string
  quickPrompts: string[]
  proposal: EditProposal | null
  readOnly: boolean
  applying: boolean
  onSend: (text: string) => void
  onApply: (confirmRemovals: boolean) => void
  onDiscard: () => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  const logRef = useRef<HTMLDivElement>(null)

  // Follow the conversation as it grows.
  useEffect(() => {
    const log = logRef.current
    if (log === null) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    log.scrollTo({ top: log.scrollHeight, behavior: reduced ? 'auto' : 'smooth' })
  }, [entries.length, pending, proposal])

  const canSend = disabledReason === null && !pending && !applying && proposal === null
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const message = text.trim()
    if (!canSend || message === '') return
    onSend(message)
    setText('')
  }

  return (
    <section className="ai-chat" aria-labelledby={`${id}-title`}>
      <header className="ai-chat-head">
        <span className="ai-chat-mark" aria-hidden="true">
          <TriplyAiMark thinking={pending} />
        </span>
        <div>
          <h3 id={`${id}-title`} className="ai-chat-title">
            Triply AI
          </h3>
          <p className="ai-chat-sub">Grounded in OpenStreetMap places and the Triply catalog</p>
        </div>
      </header>

      <div ref={logRef} className="ai-chat-log" role="log" aria-live="polite" aria-busy={pending}>
        {entries.length === 0 && (
          <p className="ai-chat-empty">
            {emptyText ??
              disabledReason ??
              'Ask about your destination, or ask for changes: add or move stops, slow a day down, find food, culture or nature nearby.'}
          </p>
        )}
        {entries.map((entry) =>
          entry.role === 'event' ? (
            <p key={entry.id} className="ai-event" data-tone={entry.tone ?? 'info'}>
              {entry.content}
            </p>
          ) : (
            <div key={entry.id} className="ai-msg" data-role={entry.role}>
              {entry.role === 'assistant' && <span className="ai-msg-from">Triply AI</span>}
              <p className="ai-msg-text">{entry.content}</p>
              {entry.impractical !== null && entry.impractical !== undefined && (
                <p className="ai-msg-warning">{entry.impractical}</p>
              )}
              {entry.skipped !== undefined && entry.skipped.length > 0 && (
                <details className="ai-msg-skipped">
                  <summary>
                    {entry.skipped.length} suggestion{entry.skipped.length === 1 ? '' : 's'} left
                    out
                  </summary>
                  <ul>
                    {entry.skipped.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ),
        )}
        {pending && (
          <p className="ai-typing" role="status">
            <span aria-hidden="true" className="ai-typing-mark">
              <TriplyAiMark thinking />
            </span>
            {pendingLabel}
          </p>
        )}
        {proposal !== null && (
          <ProposalCard
            key={proposal.proposalId}
            proposal={proposal}
            readOnly={readOnly}
            applying={applying}
            onApply={onApply}
            onDiscard={onDiscard}
          />
        )}
      </div>

      {quickPrompts.length > 0 && canSend && (
        <div className="ai-quick" aria-label="Suggestions">
          {quickPrompts.map((prompt) => (
            <button key={prompt} type="button" className="ai-chip" onClick={() => onSend(prompt)}>
              {prompt}
            </button>
          ))}
        </div>
      )}

      <form className="ai-chat-form" onSubmit={submit}>
        <label htmlFor={`${id}-input`} className="sr-only">
          Message Triply AI
        </label>
        <textarea
          id={`${id}-input`}
          className="ai-input ai-chat-input"
          rows={2}
          maxLength={MAX_MESSAGE_LENGTH}
          placeholder={
            proposal !== null
              ? 'Apply or discard the suggestion first'
              : (disabledReason ?? placeholder)
          }
          disabled={!canSend}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <button
          type="submit"
          className="ai-send"
          disabled={!canSend || text.trim() === ''}
          aria-label="Send"
        >
          <ArrowRightIcon className="size-4" strokeWidth="2.6" />
        </button>
      </form>
    </section>
  )
}
