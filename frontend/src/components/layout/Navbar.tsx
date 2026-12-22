import { type ReactNode, useEffect, useRef, useState } from 'react'
import type { DashboardSection, ExperienceMode } from '../../app/experience.ts'
import { Logo } from '../brand/Logo.tsx'
import { CloseIcon, MenuIcon } from '../icons.tsx'

export type NavTarget = 'home' | 'explore' | 'trips' | 'world' | 'games'
/** clear: on the light sky (HOME); dark: over space (Explore); floating: a full-width dark
 * glass bar over the city view (destination); midnight: a floating dark glass bar over the dark pages
 * (My Trips, a trip's journey, My World). */
export type NavVariant = 'clear' | 'dark' | 'floating' | 'midnight'

interface NavbarProps {
  mode: ExperienceMode
  section: DashboardSection
  onNavigate: (target: NavTarget) => void
  /** The account control (sign-in menu or the signed-in user), styled for the variant. */
  renderAccount: (variant: NavVariant) => ReactNode
  /** The dark pages (My Trips, a trip, My World) ask for the dark glass bar. */
  midnight?: boolean
}

const LINKS: { target: Exclude<NavTarget, 'home'>; label: string }[] = [
  { target: 'explore', label: 'Explore' },
  { target: 'trips', label: 'My Trips' },
  { target: 'world', label: 'My World' },
  { target: 'games', label: 'Guess World' },
]

function navVariant(mode: ExperienceMode): NavVariant {
  if (mode === 'explore') return 'dark'
  if (mode === 'destination') return 'floating'
  return 'clear'
}

function activeTarget(mode: ExperienceMode, section: DashboardSection): NavTarget {
  if (mode === 'explore' || mode === 'destination') return 'explore'
  // Saved places are part of Explore now (its "Saved places" filter opens them).
  if (mode === 'dashboard') return section === 'saved' ? 'explore' : section
  return 'home'
}

function linkClass(variant: NavVariant, active: boolean): string {
  const base =
    'relative flex h-11 items-center rounded-full px-5 text-[1.0625rem] font-semibold transition-colors duration-200'
  if (variant === 'dark') {
    return `${base} text-white ${active ? '' : 'text-white/85 hover:text-white'}`
  }
  // The destination view's floating bar shares the midnight look (only its width differs).
  if (variant === 'midnight' || variant === 'floating') {
    return `${base} h-10 px-4 text-[0.98rem] ${
      active
        ? 'bg-white/[0.08] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.1)] ring-1 ring-white/12'
        : 'text-[#9AAAC0] hover:bg-white/[0.06] hover:text-white'
    }`
  }
  return `${base} ${active ? 'bg-[#d3edfb] text-brand-text shadow-[inset_0_0_0_1px_rgb(255_255_255/0.7)]' : 'text-navy hover:bg-white/45'}`
}

/**
 * The TRIPLY navigation bar. The same items on every screen, with one look per screen:
 * transparent over the sky, white text over space, a floating white bar over the city.
 */
export function Navbar({
  mode,
  section,
  onNavigate,
  renderAccount,
  midnight = false,
}: NavbarProps) {
  const variant = midnight ? 'midnight' : navVariant(mode)
  const active = activeTarget(mode, section)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!menuOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      if (menuRef.current?.contains(event.target) === true) return
      if (menuButtonRef.current?.contains(event.target) === true) return
      setMenuOpen(false)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      menuButtonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [menuOpen])

  function navigate(target: NavTarget) {
    setMenuOpen(false)
    onNavigate(target)
  }

  const floating = variant === 'floating'
  const dark = variant === 'dark'
  // Dark glass styling: the midnight pages and the destination view's floating bar.
  const night = variant === 'midnight' || floating

  return (
    <header
      data-earth-obstacle=""
      data-nav-variant={variant}
      className={`pointer-events-none absolute inset-x-0 top-0 z-40 ${
        floating || night ? 'px-3 pt-3 sm:px-4 sm:pt-3' : ''
      }`}
    >
      <nav
        aria-label="Main"
        className={`pointer-events-auto relative mx-auto flex items-center gap-3 transition-[background-color,box-shadow,border-radius] duration-500 ${
          floating
            ? 'h-16 rounded-2xl border border-white/10 bg-[rgb(10_16_30/0.62)] px-3 shadow-[inset_0_1px_0_rgb(255_255_255/0.07),0_18px_50px_-20px_rgb(0_0_0/0.75)] backdrop-blur-xl backdrop-saturate-150 sm:px-5'
            : night
              ? 'h-16 max-w-[78rem] rounded-2xl border border-white/10 bg-[rgb(10_16_30/0.55)] px-3 shadow-[inset_0_1px_0_rgb(255_255_255/0.07),0_18px_50px_-20px_rgb(0_0_0/0.75)] backdrop-blur-xl backdrop-saturate-150 sm:px-5'
              : 'h-[4.5rem] px-4 sm:h-20 sm:px-8 lg:px-12'
        }`}
      >
        <div className="flex flex-1 items-center">
          <Logo inverted={dark || night} onClick={() => navigate('home')} />
        </div>

        <ul className="hidden items-center gap-1 md:flex lg:gap-4">
          {LINKS.map((link) => {
            const isActive = active === link.target
            return (
              <li key={link.target}>
                <a
                  href={
                    link.target === 'explore'
                      ? '?view=explore'
                      : `?view=dashboard${link.target === 'trips' ? '' : `&section=${link.target}`}`
                  }
                  aria-current={isActive ? 'page' : undefined}
                  onClick={(event) => {
                    event.preventDefault()
                    navigate(link.target)
                  }}
                  className={linkClass(variant, isActive)}
                >
                  {link.label}
                  {night && isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-1 left-1/2 h-[3px] w-5 -translate-x-1/2 rounded-full bg-[#F47721] shadow-[0_0_12px_2px_rgb(244_119_33/0.65)]"
                    />
                  )}
                  {dark && isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-5 bottom-0.5 h-[3px] rounded-full bg-brand"
                    />
                  )}
                </a>
              </li>
            )
          })}
        </ul>

        <div className="flex flex-1 items-center justify-end gap-2">
          {renderAccount(floating ? 'midnight' : variant)}
          <button
            ref={menuButtonRef}
            type="button"
            aria-expanded={menuOpen}
            aria-controls="mobile-navigation"
            onClick={() => setMenuOpen((open) => !open)}
            className={`flex size-11 items-center justify-center rounded-full md:hidden ${
              dark || night ? 'text-white hover:bg-white/10' : 'text-navy hover:bg-white/60'
            }`}
          >
            {menuOpen ? <CloseIcon className="size-6" /> : <MenuIcon className="size-6" />}
            <span className="sr-only">{menuOpen ? 'Close menu' : 'Open menu'}</span>
          </button>
        </div>

        {menuOpen && (
          <div
            ref={menuRef}
            id="mobile-navigation"
            className={`enter-fade absolute inset-x-3 top-[calc(100%+0.25rem)] rounded-2xl p-2 md:hidden ${
              night
                ? 'border border-white/10 bg-[rgb(12_19_36/0.92)] shadow-[0_24px_60px_-20px_rgb(0_0_0/0.85)] backdrop-blur-xl'
                : 'glass shadow-card'
            }`}
          >
            <ul className="flex flex-col">
              {LINKS.map((link) => (
                <li key={link.target}>
                  <button
                    type="button"
                    aria-current={active === link.target ? 'page' : undefined}
                    onClick={() => navigate(link.target)}
                    className={`flex h-12 w-full items-center rounded-xl px-4 text-left text-base font-semibold ${
                      night
                        ? active === link.target
                          ? 'bg-white/[0.08] text-[#FF9A52]'
                          : 'text-[#F4F7FC] hover:bg-white/[0.06]'
                        : active === link.target
                          ? 'bg-sky-light text-brand-text'
                          : 'text-navy hover:bg-sky-light'
                    }`}
                  >
                    {link.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>
    </header>
  )
}
