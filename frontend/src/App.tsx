import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import type { Account, Notice, Post } from './types'
import AccountCard from './components/AccountCard'
import PostForm from './components/PostForm'
import PostList from './components/PostList'

const REFRESH_MS = 5000

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong'
}

// read ?auth=success|error from the OAuth redirect, then clean the url
function readAuthResult(): Notice | null {
  const params = new URLSearchParams(window.location.search)
  const auth = params.get('auth')
  if (!auth) return null
  window.history.replaceState({}, '', window.location.pathname)
  return auth === 'success'
    ? { type: 'success', text: 'LinkedIn account connected.' }
    : { type: 'error', text: params.get('message') || 'LinkedIn connection failed.' }
}

export default function App() {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [posts, setPosts] = useState<Post[]>([])
  const [notice, setNotice] = useState<Notice | null>(readAuthResult)
  const [loading, setLoading] = useState(true)

  const loadAccounts = useCallback(async () => {
    try {
      setAccounts(await api.getAccounts())
    } catch (err) {
      setNotice({ type: 'error', text: errorMessage(err) })
    }
  }, [])

  const loadPosts = useCallback(async () => {
    try {
      setPosts(await api.getPosts())
    } catch (err) {
      setNotice({ type: 'error', text: errorMessage(err) })
    }
  }, [])

  useEffect(() => {
    Promise.all([loadAccounts(), loadPosts()]).finally(() => setLoading(false))

    // the worker updates statuses in the background, so just poll
    const id = setInterval(loadPosts, REFRESH_MS)
    return () => clearInterval(id)
  }, [loadAccounts, loadPosts])

  async function handleDisconnect(id: number) {
    if (!window.confirm('Disconnect this account? Its scheduled posts will be removed too.')) return
    try {
      await api.disconnectAccount(id)
      await Promise.all([loadAccounts(), loadPosts()])
    } catch (err) {
      setNotice({ type: 'error', text: errorMessage(err) })
    }
  }

  function handleScheduled() {
    setNotice({ type: 'success', text: 'Post scheduled.' })
    loadPosts()
  }

  return (
    <div className="container">
      <header>
        <h1>LinkedIn Post Scheduler</h1>
        <p className="muted">Write a post, pick a time, and it gets published automatically.</p>
      </header>

      {notice && (
        <div className={`notice notice-${notice.type}`}>
          <span>{notice.text}</span>
          <button className="btn-link" onClick={() => setNotice(null)}>
            dismiss
          </button>
        </div>
      )}

      {loading ? (
        <p className="muted">Loading...</p>
      ) : (
        <>
          <AccountCard accounts={accounts} onDisconnect={handleDisconnect} />
          <PostForm accounts={accounts} onScheduled={handleScheduled} />
          <PostList posts={posts} onChange={loadPosts} />
        </>
      )}
    </div>
  )
}
