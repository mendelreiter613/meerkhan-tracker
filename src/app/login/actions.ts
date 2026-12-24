'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { createClient } from '@/utils/supabase/server'
import type { User } from '@supabase/supabase-js'

export async function login(formData: FormData) {
  const supabase = await createClient()

  const data = {
    email: formData.get('email') as string,
    password: formData.get('password') as string,
  }

  const { data: signedIn, error } = await supabase.auth.signInWithPassword(data)

  if (error) {
    redirect(`/login?message=${encodeURIComponent(error.message)}`)
  }

  // An account with an authenticator code has to pass it here too. A sign-in that skips it is
  // deleted by Supabase the next time the code is entered in any app sharing this login
  // (FairShare, Slice, Award Finder), which signed people out of Meerkhan over and over.
  if (totpFactorId(signedIn.user)) redirect('/login?step=code')

  revalidatePath('/', 'layout')
  redirect('/')
}

/** The account's confirmed authenticator-app factor, if it has one. */
function totpFactorId(user: User | null | undefined): string | null {
  return user?.factors?.find((f) => f.factor_type === 'totp' && f.status === 'verified')?.id ?? null
}

/** Second half of signing in, for an account with an authenticator code. */
export async function verifyCode(formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  const factorId = totpFactorId(user)
  if (!user || !factorId) redirect('/login?message=' + encodeURIComponent('Your sign-in timed out. Log in again.'))

  // A second submit of the same code (double tap, a password manager) must not check it again:
  // each check swaps the session's refresh token, and an old one used later ends the session.
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.currentLevel !== 'aal2') {
    const code = String(formData.get('code') ?? '').replace(/\s+/g, '')
    if (!/^\d{6}$/.test(code)) redirect('/login?step=code&message=' + encodeURIComponent('Enter the 6-digit code from your authenticator app.'))
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
    if (error) redirect('/login?step=code&message=' + encodeURIComponent('That code did not work. Codes change every 30 seconds, so try the current one.'))
  }

  revalidatePath('/', 'layout')
  redirect('/')
}

/** Leaves the code step to sign in with a different account. This browser only. */
export async function cancelSignIn() {
  const supabase = await createClient()
  await supabase.auth.signOut({ scope: 'local' })
  redirect('/login')
}

export async function signup(formData: FormData) {
  const supabase = await createClient()
  const origin = (await headers()).get('origin')

  const data = {
    email: formData.get('email') as string,
    password: formData.get('password') as string,
  }

  const { error, data: signUpData } = await supabase.auth.signUp({
    ...data,
    options: {
      emailRedirectTo: `${origin}/auth/callback`,
    },
  })

  if (error) {
    redirect(`/login?message=${encodeURIComponent(error.message)}`)
  }

  if (signUpData.session === null) {
    // Email confirmation required
    redirect('/login?message=Check your email to confirm your account')
  }

  revalidatePath('/', 'layout')
  redirect('/')
}
