import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { LoaderCircle } from 'lucide-react'
import Dashboard from './pages/Dashboard'
import Onboarding from './pages/Onboarding'
import AuthScreen from './pages/AuthScreen'
import { authConfigured, supabase } from './services/auth'
import { fetchLearnerProfile } from './services/api'
import type { LearnerProfile } from './types/lait'

function AuthenticatedApp({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const [profile, setProfile] = useState<LearnerProfile | null>(null)
  const [checkedProfile, setCheckedProfile] = useState(false)
  const [error, setError] = useState('')

  const loadProfile = () => {
    setCheckedProfile(false)
    setError('')
    void fetchLearnerProfile()
      .then(result => setProfile(result.profile))
      .catch(cause => setError(cause instanceof Error ? cause.message : 'Learner profile is unavailable.'))
      .finally(() => setCheckedProfile(true))
  }

  useEffect(() => { loadProfile() }, [session.user.id])

  if (!checkedProfile) return <main className="auth-loading"><LoaderCircle className="spin" size={25} /><span>Loading your learner profile…</span></main>
  if (error) return <main className="auth-loading"><section className="profile-error-card"><h1>Your LAIT account is signed in</h1><p>{error}</p><p>Check that the backend uses the same Supabase Project URL and publishable or anon key, then retry.</p><div><button className="primary-action" onClick={loadProfile}>Retry</button><button className="secondary-action" onClick={onSignOut}>Sign out</button></div></section></main>
  if (!profile) return <Onboarding email={session.user.email ?? ''} onSaved={setProfile} />
  return <Dashboard
    profile={profile}
    email={session.user.email ?? ''}
    onProfileChange={setProfile}
    onSignOut={onSignOut}
  />
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }
    void supabase.auth.getSession()
      .then(({ data, error }) => {
        if (error) setAuthError(error.message)
        setSession(data.session)
      })
      .catch(cause => setAuthError(cause instanceof Error ? cause.message : 'Supabase Auth is unavailable.'))
      .finally(() => setLoading(false))
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthError('')
    })
    return () => subscription.unsubscribe()
  }, [])

  if (loading) return <main className="auth-loading"><LoaderCircle className="spin" size={25} /><span>Connecting to LAIT…</span></main>
  if (!authConfigured || !supabase) return <AuthScreen />
  if (authError && !session) return <AuthScreen initialError={authError} />
  if (!session) return <AuthScreen />
  return <AuthenticatedApp
    key={session.user.id}
    session={session}
    onSignOut={() => { if (supabase) void supabase.auth.signOut() }}
  />
}
