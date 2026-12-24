import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (
    !user &&
    !request.nextUrl.pathname.startsWith('/login') &&
    !request.nextUrl.pathname.startsWith('/auth') &&
    !request.nextUrl.pathname.startsWith('/api/')
  ) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  // Signed in with the password but not yet the authenticator code: finish that first. A session
  // left without the code is deleted by Supabase as soon as the code is used in any of the apps
  // sharing this login. getAuthenticatorAssuranceLevel reads the token already in hand (no network call).
  if (user && !request.nextUrl.pathname.startsWith('/auth') && !request.nextUrl.pathname.startsWith('/api/')) {
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
    const needsCode = aal?.nextLevel === 'aal2' && aal.currentLevel !== 'aal2'
    const onLogin = request.nextUrl.pathname.startsWith('/login')
    const atCode = onLogin && request.nextUrl.searchParams.get('step') === 'code'
    // Half signed in: go to the code. Fully signed in: the login page has nothing to offer.
    if ((needsCode && !atCode) || (!needsCode && onLogin)) {
      const url = request.nextUrl.clone()
      url.pathname = needsCode ? '/login' : '/'
      url.search = needsCode ? '?step=code' : ''
      const redirect = NextResponse.redirect(url)
      supabaseResponse.cookies.getAll().forEach((c) => redirect.cookies.set(c))
      return redirect
    }
  }

  return supabaseResponse
}
