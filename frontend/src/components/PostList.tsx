import { useEffect, useState } from 'react'
import { api } from '../api'
import type { Post, PostAttempt, PostStatus } from '../types'

function formatDate(value: string | null): string {
  if (!value) return '-'
  return new Date(value).toLocaleString()
}

function StatusBadge({ status }: { status: PostStatus }) {
  return <span className={`badge badge-${status}`}>{status}</span>
}

function AttemptLog({ postId }: { postId: number }) {
  const [attempts, setAttempts] = useState<PostAttempt[] | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let ignore = false
    api
      .getPost(postId)
      .then((p) => !ignore && setAttempts(p.attempt_log))
      .catch((err) => !ignore && setError(err.message))
    return () => {
      ignore = true
    }
  }, [postId])

  if (error) return <p className="text-error">{error}</p>
  if (!attempts) return <p className="muted small">Loading...</p>
  if (!attempts.length) return <p className="muted small">No attempts yet.</p>

  return (
    <table className="attempts">
      <thead>
        <tr>
          <th>#</th>
          <th>Started</th>
          <th>Result</th>
          <th>HTTP</th>
          <th>Error</th>
        </tr>
      </thead>
      <tbody>
        {attempts.map((a) => (
          <tr key={a.id}>
            <td>{a.attempt_number}</td>
            <td>{formatDate(a.started_at)}</td>
            <td>{a.success ? 'ok' : a.retryable ? 'temporary error' : 'error'}</td>
            <td>{a.http_status || '-'}</td>
            <td>{a.error_message || '-'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

interface Props {
  posts: Post[]
  onChange: () => void
}

export default function PostList({ posts, onChange }: Props) {
  const [openId, setOpenId] = useState<number | null>(null)

  async function handleCancel(id: number) {
    if (!window.confirm('Cancel this scheduled post?')) return
    try {
      await api.cancelPost(id)
      onChange()
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Could not cancel the post')
    }
  }

  return (
    <section className="card">
      <h2>3. Scheduled posts</h2>
      {!posts.length && <p className="muted">Nothing scheduled yet.</p>}

      <ul className="post-list">
        {posts.map((post) => (
          <li key={post.id} className="post">
            <div className="post-head">
              <StatusBadge status={post.status} />
              <span className="muted small">
                {post.status === 'published'
                  ? `Published ${formatDate(post.published_at)}`
                  : `Scheduled for ${formatDate(post.scheduled_at)}`}
              </span>
            </div>

            <p className="post-content">{post.content}</p>

            <div className="post-meta muted small">
              <span>
                Attempts: {post.attempts}/{post.max_attempts}
              </span>
              {post.status === 'scheduled' && post.attempts > 0 && (
                <span>Next retry: {formatDate(post.next_attempt_at)}</span>
              )}
              {post.linkedin_post_urn && (
                <a
                  href={`https://www.linkedin.com/feed/update/${post.linkedin_post_urn}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View on LinkedIn
                </a>
              )}
            </div>

            {post.last_error && post.status !== 'published' && (
              <p className="text-error small">{post.last_error}</p>
            )}

            <div className="post-actions">
              <button className="btn-link" onClick={() => setOpenId(openId === post.id ? null : post.id)}>
                {openId === post.id ? 'Hide attempts' : 'Show attempts'}
              </button>
              {post.status === 'scheduled' && post.attempts === 0 && (
                <button className="btn-link text-error" onClick={() => handleCancel(post.id)}>
                  Cancel
                </button>
              )}
            </div>

            {openId === post.id && <AttemptLog key={post.attempts} postId={post.id} />}
          </li>
        ))}
      </ul>
    </section>
  )
}
