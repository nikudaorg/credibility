'use client'

import { Show, SignInButton, UserButton } from '@clerk/nextjs'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ThemeToggle } from './ThemeToggle'

const NAV = [
  { href: '/cases', label: 'Cases' },
  { href: '/protocol', label: 'How it works' },
  { href: '/submit', label: 'Log a call' },
]

export function SiteHeader() {
  const pathname = usePathname()
  return (
    <header className="masthead">
      <div className="container masthead__inner">
        <div className="masthead__brand">
          <Link href="/" className="masthead__logo" aria-label="Log this call, home">
            <Image src="/logo.svg" alt="" width={30} height={30} priority unoptimized />
          </Link>
          <Link href="/" className="masthead__wordmark">
            Log this call
          </Link>
        </div>
        <nav className="masthead__nav" aria-label="Primary">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="masthead__link"
              aria-current={
                pathname === item.href || pathname.startsWith(`${item.href}/`)
                  ? 'page'
                  : undefined
              }
            >
              {item.label}
            </Link>
          ))}
          <Show
            when="signed-in"
            fallback={
              /* Signing in leaves the site for X, so pin the return to the
                 page the user was reading rather than the home page. */
              <SignInButton
                mode="modal"
                forceRedirectUrl={pathname}
                signUpForceRedirectUrl={pathname}
              >
                <button type="button" className="masthead__link masthead__signin">
                  Sign in
                </button>
              </SignInButton>
            }
          >
            <UserButton />
          </Show>
          <ThemeToggle />
        </nav>
      </div>
    </header>
  )
}
