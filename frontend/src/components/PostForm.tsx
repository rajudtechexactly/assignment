import { useState, type FormEvent } from 'react'
import { api } from '../api'
import type { Account } from '../types'

const MAX_LENGTH = 3000

// value for <input type="datetime-local"> in the user's local time
function toLocalInputValue(date: Date): string {
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

function defaultTime(): string {
  return toLocalInputValue(new Date(Date.now() + 10 * 60 * 1000))
}

interface Props {
  accounts: Account[]
  onScheduled: () => void
}

export default function PostForm({ accounts, onScheduled }: Props) {
  const [accountId, setAccountId] = useState<number | null>(null)
  const [content, setContent] = useState('')
  const [scheduledAt, setScheduledAt] = useState(defaultTime)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  // one key per draft: if the request is sent twice (double click, network retry)
  // the server returns the same post instead of creating a second one
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID())

  const selectedAccount = accountId ?? accounts[0]?.id
  const disabled = !accounts.length || submitting

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')

    if (!selectedAccount) {
      setError('Connect a LinkedIn account first')
      return
    }

    if (!content.trim()) {
      setError('Write something first')
      return
    }
    const when = new Date(scheduledAt)
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now()) {
      setError('Pick a time in the future')
      return
    }

    setSubmitting(true)
    try {
      await api.schedulePost(
        { accountId: selectedAccount, content, scheduledAt: when.toISOString() },
        idempotencyKey,
      )
      setContent('')
      setScheduledAt(defaultTime())
      setIdempotencyKey(crypto.randomUUID())
      onScheduled()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not schedule the post')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="card">
      <h2>2. Schedule a post</h2>
      {!accounts.length && <p className="muted">Connect a LinkedIn account first.</p>}

      <form onSubmit={handleSubmit}>
        {accounts.length > 1 && (
          <label>
            Account
            <select value={selectedAccount} onChange={(e) => setAccountId(Number(e.target.value))}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label>
          Post content
          <textarea
            rows={6}
            value={content}
            maxLength={MAX_LENGTH}
            placeholder="What do you want to share?"
            onChange={(e) => setContent(e.target.value)}
            disabled={disabled}
          />
          <span className="muted small counter">
            {content.length}/{MAX_LENGTH}
          </span>
        </label>

        <label>
          Publish at
          <input
            type="datetime-local"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            disabled={disabled}
          />
        </label>

        {error && <p className="text-error">{error}</p>}

        <button type="submit" className="btn" disabled={disabled}>
          {submitting ? 'Scheduling...' : 'Schedule post'}
        </button>
      </form>
    </section>
  )
}
