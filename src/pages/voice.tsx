import { FormEvent, useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import Link from 'next/link'
import CampusLayout from '../components/CampusLayout'
import { VoiceFeedSkeleton } from '../components/PageSkeleton'
import { campusFetch, useCampus } from '../lib/campus-client'
import { VOICE_REACTIONS } from '../lib/campus-content'
import { formatLagosDateTime } from '../lib/agenda'
import { describeAudienceGroups } from '../lib/targeting'
import type { AcademicCatalogue } from '../lib/academics'

interface VoiceFlags {
  enabled: boolean
  scheduleOpen: boolean
  discussions: boolean
  polls: boolean
  posting: boolean
  comments: boolean
  reactions: boolean
  moderate: boolean
  maxMessageLength: number
}

interface VoicePost {
  id: string
  body: string
  status: string
  pinned: boolean
  closed: boolean
  created_at: string
  parent_id: string | null
  audience: Record<string, string>
  authorLabel: string
  reactions: Record<string, number>
  myReactions: string[]
  replyCount: number
}

interface VoicePoll {
  id: string
  question: string
  description: string
  options: string[]
  multiple: boolean
  results: boolean
  closed: boolean
  archived: boolean
  audience: Record<string, string>
  opens: string
  closes: string | null
  choices: number[]
  totals: number[] | null
  totalVotes: number | null
}

export default function StudentVoicePage() {
  const router = useRouter()
  const [tab, setTab] = useState<'discussions' | 'polls'>('discussions')
  const [showArchivedPolls, setShowArchivedPolls] = useState(false)
  const [page, setPage] = useState(0)

  const { data, error, reload } = useCampus<{
    flags: VoiceFlags
    posts: VoicePost[]
    polls: VoicePoll[]
    migrationPending?: boolean
  }>(`/api/campus/voice?page=${page}${showArchivedPolls ? '&archived=1' : ''}`)

  const { data: catalogue } = useCampus<AcademicCatalogue>('/api/academics')

  const [postBody, setPostBody] = useState('')
  const [scope, setScope] = useState<'university' | 'college' | 'department' | 'level'>('university')
  const [statusMsg, setStatusMsg] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null)
  const [busy, setBusy] = useState(false)

  // Thread replies state
  const [openThreadId, setOpenThreadId] = useState<string | null>(null)
  const [replyBody, setReplyBody] = useState('')
  const replies = useCampus<{ posts: VoicePost[] }>(
    openThreadId ? `/api/campus/voice?parent=${encodeURIComponent(openThreadId)}` : ''
  )

  // Poll selection drafts
  const [draftChoices, setDraftChoices] = useState<Record<string, number[]>>({})

  useEffect(() => {
    if (router.query.tab === 'polls') setTab('polls')
    else if (router.query.tab === 'discussions') setTab('discussions')
  }, [router.query.tab])

  const flags = data?.flags

  useEffect(() => {
    if (!flags) return
    if (tab === 'discussions' && !flags.discussions && flags.polls) setTab('polls')
    if (tab === 'polls' && !flags.polls && flags.discussions) setTab('discussions')
  }, [flags, tab])

  function notify(text: string, kind: 'ok' | 'err' = 'ok') {
    setStatusMsg({ text, kind })
  }

  async function submitPost(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setStatusMsg(null)
    try {
      const res = await campusFetch<{ pendingApproval?: boolean }>('/api/campus/voice', {
        method: 'POST',
        body: JSON.stringify({ action: 'post', body: postBody, scope }),
      })
      setPostBody('')
      notify(
        res.pendingApproval
          ? 'Submitted! Your anonymous message is awaiting moderator approval before appearing publicly.'
          : 'Your anonymous discussion has been published.'
      )
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not publish message.', 'err')
    } finally {
      setBusy(false)
    }
  }

  async function submitReply(e: FormEvent, parentId: string) {
    e.preventDefault()
    setBusy(true)
    setStatusMsg(null)
    try {
      const res = await campusFetch<{ pendingApproval?: boolean }>('/api/campus/voice', {
        method: 'POST',
        body: JSON.stringify({ action: 'post', id: parentId, body: replyBody }),
      })
      setReplyBody('')
      notify(
        res.pendingApproval
          ? 'Reply submitted for moderator approval.'
          : 'Anonymous reply posted.'
      )
      replies.reload()
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not post reply.', 'err')
    } finally {
      setBusy(false)
    }
  }

  async function toggleReaction(postId: string, emoji: string) {
    try {
      await campusFetch('/api/campus/voice', {
        method: 'POST',
        body: JSON.stringify({ action: 'react', id: postId, emoji }),
      })
      reload()
      if (openThreadId) replies.reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update reaction.', 'err')
    }
  }

  async function reportPost(postId: string) {
    const reason = prompt('Why are you reporting this message? (e.g. spam, harassment, personal info)')
    if (!reason || !reason.trim()) return
    try {
      await campusFetch('/api/campus/voice', {
        method: 'POST',
        body: JSON.stringify({ action: 'report', id: postId, reason: reason.trim() }),
      })
      notify('Thank you. This message has been reported to campus moderators.')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not submit report.', 'err')
    }
  }

  function togglePollChoice(poll: VoicePoll, index: number) {
    setDraftChoices(prev => {
      const cur = prev[poll.id] || []
      if (!poll.multiple) return { ...prev, [poll.id]: [index] }
      const next = cur.includes(index) ? cur.filter(i => i !== index) : [...cur, index]
      return { ...prev, [poll.id]: next }
    })
  }

  async function castVote(poll: VoicePoll) {
    const choices = draftChoices[poll.id] || []
    if (!choices.length) return notify('Select at least one option before voting.', 'err')
    setBusy(true)
    setStatusMsg(null)
    try {
      await campusFetch('/api/campus/voice', {
        method: 'POST',
        body: JSON.stringify({ action: 'vote', id: poll.id, choices }),
      })
      notify('Your anonymous vote has been recorded.')
      reload()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not record vote.', 'err')
    } finally {
      setBusy(false)
    }
  }

  return (
    <CampusLayout title="Student Voice">
      <p className="campus-muted" style={{ marginTop: 0 }}>
        Anonymous campus discussions and interactive polls. Messages are anonymous to other students but are subject to campus moderation. Never share personal contact details.
      </p>

      {error && <p role="alert">{error}</p>}

      {statusMsg && (
        <div
          role="status"
          style={{
            padding: '.75rem 1rem',
            borderRadius: '10px',
            marginBottom: '1rem',
            background: statusMsg.kind === 'err' ? 'rgba(220,38,38,.12)' : 'rgba(124,58,237,.12)',
            border: `1px solid ${statusMsg.kind === 'err' ? 'rgba(220,38,38,.35)' : 'rgba(124,58,237,.35)'}`,
          }}
        >
          {statusMsg.text}
        </div>
      )}

      {!data && !error ? (
        <VoiceFeedSkeleton count={3} />
      ) : flags && !flags.enabled ? (
        <div className="dash-empty-box">
          <h2 style={{ marginTop: 0 }}>Student Voice is currently closed</h2>
          <p>
            {!flags.scheduleOpen
              ? 'Student Voice is outside its scheduled opening hours (Africa/Lagos WAT). Check back during the next open window.'
              : 'Administrators have temporarily paused Student Voice.'}
          </p>
          <p style={{ marginTop: '.75rem' }}>
            Need direct assistance? Visit <Link href="/help">Help &amp; Requests →</Link>
          </p>
        </div>
      ) : (
        <>
          {/* Tabs (only show enabled features) */}
          <div className="materials-tabs" role="tablist" aria-label="Student Voice sections">
            {flags?.discussions && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'discussions'}
                className={`dash-scope-chip${tab === 'discussions' ? ' active' : ''}`}
                onClick={() => setTab('discussions')}
              >
                💬 Anonymous Discussions
              </button>
            )}
            {flags?.polls && (
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'polls'}
                className={`dash-scope-chip${tab === 'polls' ? ' active' : ''}`}
                onClick={() => setTab('polls')}
              >
                📊 Interactive Polls ({data?.polls?.length ?? 0})
              </button>
            )}
          </div>

          {/* ─── TAB 1: ANONYMOUS DISCUSSIONS ───────────────────────────────── */}
          {tab === 'discussions' && flags?.discussions && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              {flags.posting && (
                <form onSubmit={submitPost} className="campus-panel" style={{ display: 'grid', gap: '.75rem' }}>
                  <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Start an Anonymous Discussion</h2>
                  <label className="campus-field">
                    <span>Audience</span>
                    <select value={scope} onChange={e => setScope(e.target.value as typeof scope)}>
                      <option value="university">Entire University (LASUSTECH)</option>
                      <option value="college">My College</option>
                      <option value="department">My Department</option>
                      <option value="level">My Department &amp; Academic Level</option>
                    </select>
                  </label>
                  <label className="campus-field">
                    <span>
                      Message ({postBody.length}/{flags.maxMessageLength})
                    </span>
                    <textarea
                      required
                      rows={3}
                      maxLength={flags.maxMessageLength}
                      placeholder="Share an academic concern, campus question, or suggestion anonymously…"
                      value={postBody}
                      onChange={e => setPostBody(e.target.value)}
                    />
                  </label>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
                    <small className="campus-muted">
                      {flags.moderate
                        ? 'Moderated: posts are reviewed by an administrator before going live.'
                        : 'Live posting: keep discussions respectful and free of personal contact info.'}
                    </small>
                    <button type="submit" className="onboarding-btn-primary" disabled={busy}>
                      {busy ? 'Posting…' : 'Post Anonymously'}
                    </button>
                  </div>
                </form>
              )}

              {(data?.posts || []).length === 0 ? (
                <div className="dash-empty-box">
                  <p>No anonymous discussions published for your academic group yet.</p>
                </div>
              ) : (
                <div style={{ display: 'grid', gap: '.85rem' }}>
                  {(data?.posts || []).map(post => {
                    const audienceLabel = Object.keys(post.audience || {}).length
                      ? describeAudienceGroups([post.audience], catalogue || undefined)
                      : 'University-wide'
                    const isOpen = openThreadId === post.id
                    return (
                      <article key={post.id} className="ads-campaign-item">
                        <div style={{ display: 'flex', alignItems: 'center', gap: '.45rem', flexWrap: 'wrap' }}>
                          <strong>{post.authorLabel}</strong>
                          <span className="dash-uni-badge">{audienceLabel}</span>
                          {post.pinned && <span className="dash-pill pinned">📌 Pinned</span>}
                          {post.closed && <span className="dash-pill past">Closed</span>}
                          <small className="campus-muted" style={{ marginLeft: 'auto' }}>
                            {formatLagosDateTime(post.created_at, false)}
                          </small>
                        </div>

                        <p style={{ margin: '.2rem 0', whiteSpace: 'pre-wrap', lineHeight: 1.55 }}>{post.body}</p>

                        {/* Reactions */}
                        {flags.reactions && (
                          <div style={{ display: 'flex', gap: '.35rem', flexWrap: 'wrap' }}>
                            {VOICE_REACTIONS.map(emoji => {
                              const count = post.reactions?.[emoji] || 0
                              const active = post.myReactions?.includes(emoji)
                              return (
                                <button
                                  key={emoji}
                                  type="button"
                                  className={`ads-preset-btn${active ? ' active' : ''}`}
                                  onClick={() => void toggleReaction(post.id, emoji)}
                                >
                                  {emoji} {count > 0 ? count : ''}
                                </button>
                              )
                            })}
                          </div>
                        )}

                        <div className="campus-actions" style={{ justifyContent: 'space-between' }}>
                          {flags.comments && (
                            <button
                              type="button"
                              className="onboarding-btn-secondary"
                              onClick={() => setOpenThreadId(isOpen ? null : post.id)}
                            >
                              {isOpen ? 'Hide Replies' : `Replies (${post.replyCount})`}
                            </button>
                          )}
                          <button
                            type="button"
                            className="onboarding-link-btn"
                            onClick={() => void reportPost(post.id)}
                          >
                            Report
                          </button>
                        </div>

                        {/* Inline Replies Drawer */}
                        {isOpen && flags.comments && (
                          <div className="ads-task-editor" style={{ marginTop: '.5rem' }}>
                            {(replies.data?.posts || []).length === 0 ? (
                              <p className="campus-muted" style={{ margin: 0, fontSize: '.84rem' }}>
                                No replies yet.
                              </p>
                            ) : (
                              (replies.data?.posts || []).map(rep => (
                                <div key={rep.id} style={{ borderBottom: '1px solid var(--border)', paddingBottom: '.5rem' }}>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.78rem' }}>
                                    <strong>{rep.authorLabel}</strong>
                                    <span className="campus-muted">{formatLagosDateTime(rep.created_at, false)}</span>
                                  </div>
                                  <p style={{ margin: '.2rem 0 0', fontSize: '.88rem', whiteSpace: 'pre-wrap' }}>{rep.body}</p>
                                </div>
                              ))
                            )}

                            {!post.closed && (
                              <form onSubmit={e => void submitReply(e, post.id)} style={{ display: 'grid', gap: '.5rem' }}>
                                <textarea
                                  required
                                  rows={2}
                                  maxLength={flags.maxMessageLength}
                                  placeholder="Write an anonymous reply…"
                                  value={replyBody}
                                  onChange={e => setReplyBody(e.target.value)}
                                />
                                <button type="submit" className="onboarding-btn-primary" disabled={busy}>
                                  {busy ? 'Sending…' : 'Send Anonymous Reply'}
                                </button>
                              </form>
                            )}
                          </div>
                        )}
                      </article>
                    )
                  })}
                </div>
              )}

              <div className="campus-actions">
                {page > 0 && (
                  <button type="button" className="onboarding-btn-secondary" onClick={() => setPage(p => p - 1)}>
                    ← Previous
                  </button>
                )}
                {(data?.posts?.length || 0) === 30 && (
                  <button type="button" className="onboarding-btn-secondary" onClick={() => setPage(p => p + 1)}>
                    Next →
                  </button>
                )}
              </div>
            </div>
          )}

          {/* ─── TAB 2: INTERACTIVE POLLS ───────────────────────────────────── */}
          {tab === 'polls' && flags?.polls && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
                <small className="campus-muted">
                  Account-free voting prevents casual duplicate votes per browser session, without requiring registration.
                </small>
                <label style={{ display: 'flex', alignItems: 'center', gap: '.4rem', fontSize: '.84rem' }}>
                  <input
                    type="checkbox"
                    checked={showArchivedPolls}
                    onChange={e => setShowArchivedPolls(e.target.checked)}
                  />
                  Show archived polls
                </label>
              </div>

              {(data?.polls || []).length === 0 ? (
                <div className="dash-empty-box">
                  <p>No active polls for your academic group right now.</p>
                </div>
              ) : (
                (data?.polls || []).map(poll => {
                  const hasVoted = poll.choices.length > 0
                  const isExpired = Boolean(poll.closes && Date.parse(poll.closes) <= Date.now())
                  const isClosed = poll.closed || poll.archived || isExpired
                  const audienceLabel = Object.keys(poll.audience || {}).length
                    ? describeAudienceGroups([poll.audience], catalogue || undefined)
                    : 'University-wide'
                  const selected = hasVoted ? poll.choices : draftChoices[poll.id] || []

                  return (
                    <article key={poll.id} className="campus-panel" style={{ display: 'grid', gap: '.7rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '.45rem', flexWrap: 'wrap' }}>
                        <span className="dash-uni-badge">{audienceLabel}</span>
                        <span className={`dash-pill ${isClosed ? 'past' : 'pinned'}`}>
                          {poll.archived ? 'Archived' : isClosed ? 'Closed' : 'Open'}
                        </span>
                        <span className="dash-uni-badge">{poll.multiple ? 'Multiple choice' : 'Single choice'}</span>
                        {poll.closes && (
                          <small className="campus-muted" style={{ marginLeft: 'auto' }}>
                            {isClosed ? 'Closed' : 'Closes'} {formatLagosDateTime(poll.closes, false)}
                          </small>
                        )}
                      </div>

                      <h3 style={{ margin: 0 }}>{poll.question}</h3>
                      {poll.description && <p className="campus-muted" style={{ margin: 0 }}>{poll.description}</p>}

                      <div style={{ display: 'grid', gap: '.5rem' }}>
                        {poll.options.map((opt, idx) => {
                          const votes = poll.totals?.[idx] ?? 0
                          const pct =
                            poll.totalVotes && poll.totalVotes > 0 ? Math.round((votes / poll.totalVotes) * 100) : 0
                          const isChecked = selected.includes(idx)
                          return (
                            <div key={idx} className={`campaign-task-card${isChecked ? ' done' : ''}`}>
                              <label style={{ display: 'flex', alignItems: 'center', gap: '.55rem', cursor: hasVoted || isClosed ? 'default' : 'pointer' }}>
                                <input
                                  type={poll.multiple ? 'checkbox' : 'radio'}
                                  name={`poll-${poll.id}`}
                                  disabled={hasVoted || isClosed || busy}
                                  checked={isChecked}
                                  onChange={() => togglePollChoice(poll, idx)}
                                />
                                <span style={{ flex: 1, fontWeight: 600 }}>{opt}</span>
                                {poll.totals && (
                                  <span style={{ fontSize: '.82rem', color: 'var(--text2)' }}>
                                    {pct}% ({votes})
                                  </span>
                                )}
                              </label>
                              {poll.totals && (
                                <div className="onboarding-bar-track" aria-hidden="true">
                                  <div className="onboarding-bar-fill" style={{ width: `${pct}%` }} />
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '.5rem' }}>
                        {hasVoted ? (
                          <span className="dash-pill pinned">✓ Vote recorded</span>
                        ) : !isClosed ? (
                          <button
                            type="button"
                            className="onboarding-btn-primary"
                            disabled={busy}
                            onClick={() => void castVote(poll)}
                          >
                            {busy ? 'Submitting…' : 'Submit Anonymous Vote'}
                          </button>
                        ) : (
                          <span className="campus-muted" style={{ fontSize: '.84rem' }}>Voting is closed.</span>
                        )}

                        {poll.totalVotes !== null && (
                          <small className="campus-muted">
                            Total votes recorded: <strong>{poll.totalVotes}</strong> (anonymous devices)
                          </small>
                        )}
                      </div>
                    </article>
                  )
                })
              )}
            </div>
          )}
        </>
      )}
    </CampusLayout>
  )
}
