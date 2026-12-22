import { useEffect, useId, useRef, useState } from 'react'
import {
  BookmarkIcon,
  ChevronDownIcon,
  GlobeIcon,
  LogOutIcon,
  SuitcaseIcon,
  UserIcon,
} from '../../components/icons.tsx'
import type { DashboardSection } from '../../app/experience.ts'
import type { NavVariant } from '../../components/layout/Navbar.tsx'
import { initialsOf, useAuth } from './authContext.ts'
import AccountSettingsDialog from './AccountSettingsDialog.tsx'
import DeleteAccountDialog from './DeleteAccountDialog.tsx'

interface AccountMenuProps {
  variant: NavVariant
  onOpenSection: (section: DashboardSection) => void
}

/**
 * The account control at the right of the navigation bar. Signed out: "Account" with a menu
 * to sign in or create an account (reference 1). Signed in: the user's initials (reference 3).
 * A disclosure menu: Escape or a click outside closes it.
 */
function AccountMenu({ variant, onOpenSection }: AccountMenuProps) {
  const { status, user, openDialog, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [settings, setSettings] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target) !== true) {
        setOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
      buttonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const signedIn = status === 'signed-in' && user !== null
  const night = variant === 'midnight'
  const dark = variant === 'dark' || night
  const label = signedIn
    ? `Account menu, signed in as ${user.displayName}`
    : variant === 'floating'
      ? 'My account'
      : 'Account'

  let trigger
  if (signedIn) {
    trigger = (
      <>
        <span
          aria-hidden="true"
          className={`flex size-9 items-center justify-center rounded-full text-sm font-extrabold ${
            night
              ? 'bg-gradient-to-br from-[#FF8A3A] to-[#E2620F] text-white shadow-[0_6px_18px_-6px_rgb(244_119_33/0.7)] ring-1 ring-white/20'
              : dark
                ? 'explore-glass-avatar text-navy'
                : 'bg-brand-soft text-navy'
          }`}
        >
          {initialsOf(user.displayName)}
        </span>
        <ChevronDownIcon className="size-4" strokeWidth="2.4" />
      </>
    )
  } else if (dark) {
    trigger = (
      <>
        <span
          aria-hidden="true"
          className="flex size-9 items-center justify-center rounded-full border-2 border-white"
        >
          <UserIcon className="size-5" />
        </span>
        <ChevronDownIcon className="size-4" strokeWidth="2.4" />
      </>
    )
  } else {
    trigger = (
      <>
        <UserIcon className="size-5" />
        <span className="hidden sm:inline">{label}</span>
        <ChevronDownIcon className="size-4" strokeWidth="2.4" />
      </>
    )
  }

  const triggerClass = signedIn
    ? dark
      ? 'h-11 gap-1.5 rounded-full border border-white/20 bg-white/[0.12] px-3 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_6px_18px_-8px_rgb(0_0_0/0.35)] backdrop-blur-xl hover:bg-white/[0.2]'
      : 'h-12 gap-1.5 bg-surface pr-3 pl-1.5 text-navy shadow-[0_6px_18px_-8px_rgb(7_29_64/0.35)] hover:bg-sky-light'
    : dark
      ? 'h-11 gap-1.5 rounded-full border border-white/20 bg-white/[0.12] px-3 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_6px_18px_-8px_rgb(0_0_0/0.35)] backdrop-blur-xl hover:bg-white/[0.2]'
      : variant === 'floating'
        ? 'h-11 gap-2 bg-sky-light px-4 text-navy hover:bg-sky'
        : 'h-11 gap-2 border border-white/80 bg-white/60 px-4 text-navy backdrop-blur-md hover:bg-white/85'

  function choose(action: () => void) {
    setOpen(false)
    action()
  }

  const itemClass = night
    ? 'flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-[#F4F7FC] transition-colors hover:bg-white/[0.07]'
    : 'flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-semibold text-navy hover:bg-sky-light'

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={label}
        disabled={status === 'checking'}
        onClick={() => setOpen((value) => !value)}
        className={`flex items-center rounded-full text-[0.95rem] font-semibold transition-colors disabled:opacity-60 ${triggerClass}`}
      >
        {trigger}
      </button>

      {open && (
        <div
          id={menuId}
          className={`enter-fade absolute top-[calc(100%+0.5rem)] right-0 z-50 w-64 rounded-2xl p-2 ${
            night
              ? 'border border-white/10 bg-[rgb(12_19_36/0.92)] text-[#F4F7FC] shadow-[0_24px_60px_-20px_rgb(0_0_0/0.85)] backdrop-blur-xl'
              : dark
                ? 'ui-dark explore-glass-menu text-navy'
                : 'ui-dark ui-dark-glass bg-surface text-navy shadow-card'
          }`}
        >
          {signedIn ? (
            <>
              <div
                className={`border-b px-3 pt-2 pb-3 ${night ? 'border-white/10' : 'border-ink/10'}`}
              >
                <p className="truncate font-bold">{user.displayName}</p>
                <p className={`truncate text-sm ${night ? 'text-[#9AAAC0]' : 'text-ink-muted'}`}>
                  {user.email}
                </p>
              </div>
              <ul className="flex flex-col pt-2">
                <li>
                  <button
                    type="button"
                    className={itemClass}
                    onClick={() => choose(() => onOpenSection('trips'))}
                  >
                    <SuitcaseIcon className="size-5 text-brand" />
                    My Trips
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className={itemClass}
                    onClick={() => choose(() => onOpenSection('world'))}
                  >
                    <GlobeIcon className="size-5 text-brand" />
                    My World
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className={itemClass}
                    onClick={() => choose(() => onOpenSection('saved'))}
                  >
                    <BookmarkIcon className="size-5 text-brand" />
                    Saved places
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className={itemClass}
                    onClick={() => choose(() => setSettings(true))}
                  >
                    <UserIcon className="size-5 text-slate" />
                    Account settings
                  </button>
                </li>
                <li>
                  <button
                    type="button"
                    className={itemClass}
                    onClick={() => choose(() => void signOut())}
                  >
                    <LogOutIcon className={`size-5 ${night ? 'text-[#9AAAC0]' : 'text-slate'}`} />
                    Sign out
                  </button>
                </li>
                <li className="mt-1 border-t border-ink/10 pt-1">
                  <button
                    type="button"
                    className={`${itemClass} ${night ? 'text-[#FECDD3] hover:bg-rose-500/[0.14]' : 'text-rose-800 hover:bg-rose-50'}`}
                    onClick={() => choose(() => setDeleting(true))}
                  >
                    Delete account…
                  </button>
                </li>
              </ul>
            </>
          ) : (
            <ul className="flex flex-col gap-1">
              <li>
                <button
                  type="button"
                  className={itemClass}
                  onClick={() => choose(() => openDialog('sign-in'))}
                >
                  Sign in
                </button>
              </li>
              <li>
                <button
                  type="button"
                  className="flex h-11 w-full items-center justify-center rounded-xl bg-accent px-3 text-sm font-bold text-white hover:bg-accent-strong"
                  onClick={() => choose(() => openDialog('register'))}
                >
                  Create account
                </button>
              </li>
            </ul>
          )}
        </div>
      )}
      {signedIn && settings && <AccountSettingsDialog onClose={() => setSettings(false)} />}
      {deleting && <DeleteAccountDialog onClose={() => setDeleting(false)} />}
    </div>
  )
}

export default AccountMenu
