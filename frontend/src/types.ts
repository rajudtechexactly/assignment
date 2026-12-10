export type PostStatus = 'scheduled' | 'processing' | 'published' | 'failed'

export interface Account {
  id: number
  linkedin_member_id: string
  name: string | null
  email: string | null
  picture_url: string | null
  token_expires_at: string
  token_expired: boolean
  created_at: string
}

export interface Post {
  id: number
  account_id: number
  account_name: string | null
  content: string
  scheduled_at: string
  status: PostStatus
  attempts: number
  max_attempts: number
  next_attempt_at: string
  linkedin_post_urn: string | null
  last_error: string | null
  published_at: string | null
  created_at: string
}

export interface PostAttempt {
  id: number
  post_id: number
  attempt_number: number
  started_at: string
  finished_at: string | null
  success: boolean
  http_status: number | null
  error_message: string | null
  retryable: boolean | null
}

export interface PostDetail extends Post {
  attempt_log: PostAttempt[]
}

export interface NewPost {
  accountId: number
  content: string
  scheduledAt: string
}

export interface Notice {
  type: 'success' | 'error'
  text: string
}
