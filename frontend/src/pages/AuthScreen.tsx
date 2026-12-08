import { useState, type FormEvent } from 'react'
import { BrainCircuit, Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { authConfigured, supabase } from '../services/auth'

function readableAuthError(cause: unknown) {
  const message = cause instanceof Error ? cause.message.toLowerCase() : ''
  if (message.includes('over_email_send_rate_limit') || message.includes('email rate limit exceeded')) {
    return 'Supabase could not send the confirmation email. Its built-in email service is limited to 2 emails per hour. The project owner must configure custom SMTP for a group sign-up. Existing accounts can sign in without sending a confirmation email.'
  }
  if (message.includes('email_address_not_authorized') || message.includes('email address not authorized')) {
    return 'Supabase’s built-in email service only sends to project team addresses. The project owner must configure custom SMTP so other learners can receive sign-up emails.'
  }
  return cause instanceof Error ? cause.message : 'Authentication failed. Try again.'
}

export default function AuthScreen({ initialError = '' }: { initialError?: string }) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [displayName, setDisplayName] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState(initialError)
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    setSubmitting(true)
    setMessage('')
    setError('')
    try {
      if (mode === 'signup') {
        const { data, error: authError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { display_name: displayName.trim() },
            emailRedirectTo: window.location.origin,
          },
        })
        if (authError) throw authError
        if (!data.session) setMessage('Check your email to confirm your account, then sign in here.')
      } else {
        const { error: authError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (authError) throw authError
      }
    } catch (cause) {
      setError(readableAuthError(cause))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand"><span><BrainCircuit size={24} /></span><div><strong>LAIT</strong><small>GATE DA tutor</small></div></div>
        <span className="header-eyebrow">PERSONAL LEARNING COMPANION</span>
        <h1>{authConfigured ? (mode === 'signin' ? 'Welcome back' : 'Create your learner account') : 'Finish Supabase Auth setup'}</h1>
        {!authConfigured ? (
          <div className="auth-setup-note">
            <p>Login uses your existing Supabase project. Add its Project URL and publishable or anon key in these local config files:</p>
            <ul><li><code>frontend/.env</code>: VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY</li><li><code>backend/.env</code>: SUPABASE_URL and SUPABASE_ANON_KEY</li></ul>
            <p>Use the anon or publishable key only. Do not put a service-role key in the frontend.</p>
          </div>
        ) : (
          <>
            <p className="auth-subtitle">
              {mode === 'signin'
                ? 'Sign in to save your strengths, goals, question history, and adaptive study plan.'
                : 'Create an account to save your strengths, goals, question history, and adaptive study plan.'}
            </p>
            <form className="auth-form" onSubmit={submit}>
              {mode === 'signup' && (
                <label>
                  Display name
                  <input
                    autoComplete="name"
                    placeholder="Your name"
                    required
                    maxLength={100}
                    value={displayName}
                    onChange={event => setDisplayName(event.target.value)}
                  />
                </label>
              )}
              <label>
                Email
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                  value={email}
                  onChange={event => setEmail(event.target.value)}
                />
              </label>
              <label>
                Password
                <div className="password-field">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={event => setPassword(event.target.value)}
                  />
                  <button
                    type="button"
                    className="password-toggle"
                    onClick={() => setShowPassword(value => !value)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </label>
              {error && <div className="auth-error" role="alert">{error}</div>}
              {message && <div className="auth-message" role="status">{message}</div>}
              <button className="primary-action auth-submit" type="submit" disabled={submitting}>
                {submitting && <LoaderCircle className="spin" size={17} />}{mode === 'signin' ? 'Sign in' : 'Create account'}
              </button>
            </form>
            <button
              type="button"
              className="auth-mode-toggle"
              onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); setMessage('') }}
            >
              {mode === 'signin' ? 'New to LAIT? Create an account' : 'Already have an account? Sign in'}
            </button>
          </>
        )}
      </section>
    </main>
  )
}
