import type { Account, NewPost, Post, PostDetail } from './types'

const BASE = '/api'

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await fetch(BASE + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  })

  if (res.status === 204) return undefined as T

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return data as T
}

export const api = {
  connectUrl: `${BASE}/auth/linkedin`,

  getAccounts: () => request<Account[]>('/accounts'),
  disconnectAccount: (id: number) => request<void>(`/accounts/${id}`, { method: 'DELETE' }),

  getPosts: () => request<Post[]>('/posts'),
  getPost: (id: number) => request<PostDetail>(`/posts/${id}`),
  cancelPost: (id: number) => request<void>(`/posts/${id}`, { method: 'DELETE' }),

  schedulePost: ({ accountId, content, scheduledAt }: NewPost, idempotencyKey: string) =>
    request<Post>('/posts', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ accountId, content, scheduledAt }),
    }),
}
