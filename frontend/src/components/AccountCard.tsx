import { api } from '../api'
import type { Account } from '../types'

interface Props {
  accounts: Account[]
  onDisconnect: (id: number) => void
}

export default function AccountCard({ accounts, onDisconnect }: Props) {
  if (!accounts.length) {
    return (
      <section className="card">
        <h2>1. Connect LinkedIn</h2>
        <p className="muted">
          Sign in with LinkedIn so the app can post on your behalf. Your access token is stored
          encrypted on the server and never sent back to the browser.
        </p>
        <a className="btn btn-linkedin" href={api.connectUrl}>
          Connect LinkedIn account
        </a>
      </section>
    )
  }

  return (
    <section className="card">
      <h2>1. LinkedIn account</h2>
      {accounts.map((acc) => (
        <div className="account" key={acc.id}>
          {acc.picture_url ? (
            <img src={acc.picture_url} alt="" className="avatar" />
          ) : (
            <div className="avatar avatar-empty">{(acc.name || '?')[0]}</div>
          )}
          <div className="account-info">
            <strong>{acc.name || 'LinkedIn member'}</strong>
            {acc.email && <span className="muted">{acc.email}</span>}
            {acc.token_expired ? (
              <span className="text-error">Token expired, reconnect needed</span>
            ) : (
              <span className="muted small">
                Token valid until {new Date(acc.token_expires_at).toLocaleDateString()}
              </span>
            )}
          </div>
          <div className="account-actions">
            <a className="btn btn-secondary" href={api.connectUrl}>
              Reconnect
            </a>
            <button className="btn btn-danger" onClick={() => onDisconnect(acc.id)}>
              Disconnect
            </button>
          </div>
        </div>
      ))}
    </section>
  )
}
