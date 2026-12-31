import { useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from 'react'
import { toDataURL } from 'qrcode'
import { ApiError, authApi, checkServiceHealth, clearToken, eventsApi, setToken, ticketsApi } from '@/lib/api'
import { errorMessage, eventFromApi, singleFlight, requireRole } from '@/lib/eventActions'
import type { EventItem, ServiceHealth } from '@/types/api'

const assetPathPrefix = '/assets'
const assets = {
  logo: ['975d697865a1e13b.svg', 22, 22], lock: ['66db467d8eaee218.svg', 16, 16],
  dash: ['5d79425ded50b74a.svg', 252, 1.5], search: ['32610c4cf95b5a8a.svg', 16, 16],
  back: ['b9830ee7a8beda28.svg', 16, 16], check: ['a576ae37030e1194.svg', 14, 14],
  success: ['3c69929d3c3c5066.svg', 24, 24], qr: ['b201e51f5200e7e4.svg', 16, 16],
  status: ['7fe2e606dbec1885.svg', 22, 22], tear: ['3e05f640e77e90b8.svg', 32, 32],
  qrExample: ['a17a5bcbea5e2934.svg', 176, 176],
} as const

const wide = 'mx-auto w-[calc(100%-32px)] max-w-[1160px] sm:w-[calc(100%-64px)]'
const narrow = 'mx-auto w-[calc(100%-32px)] max-w-[816px] sm:w-[calc(100%-64px)]'
const surface = 'rounded-2xl border border-edge bg-white shadow-[0_3px_14px_#25201804]'
const strong = 'font-semibold-face font-semibold'
const medium = 'font-medium-face font-medium'
const mono = 'font-mono-medium font-medium'
const inputStyle = 'h-[50px] w-full rounded-xl border border-edge bg-white px-3.5 text-[15px] transition-colors hover:border-muted placeholder:text-muted aria-invalid:border-rust'

const kinds = ['Talk', 'Workshop', 'Hackathon', 'Meetup', 'Panel'] as const
type EventKind = typeof kinds[number]
type EventData = { id: string; title: string; kind: EventKind; venue: string; starts: number; minutes?: number; capacity: number; baseBooked: number; description: string; extras?: string[] }
type User = { email: string; name: string; role: 'student' | 'admin' }
type Ticket = { code: string; eventId: string; email: string; name: string; cancelled?: boolean; qr?: string }

const formatMonth = new Intl.DateTimeFormat('en-US', { month: 'short' })
const formatDate = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
const formatTime = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' })
const detailsTime = (event: EventData) => {
  const start = formatTime.format(event.starts)
  if (!event.minutes) return start
  const end = formatTime.format(event.starts + event.minutes * 60000)
  return `${start.slice(-2) === end.slice(-2) ? start.slice(0, -3) : start} – ${end}`
}
const bookable = (event: EventData, time: number) => event.starts > time
const hashPath = () => location.hash.slice(1) || '/signin'

function Asset({ name, className = '' }: { name: keyof typeof assets; className?: string }) {
  const [failed, setFailed] = useState(false)
  const [file, width, height] = assets[name]
  return failed ? <span aria-hidden="true" title="Image unavailable" className={`inline-grid shrink-0 place-items-center rounded border border-edge text-muted ${className}`}>{height >= 14 ? '·' : null}</span>
    : <img alt="" src={`${assetPathPrefix}/${file}`} width={width} height={height} onError={() => setFailed(true)} className={`shrink-0 grayscale ${className}`} />
}

function Button({ secondary, className = '', children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { secondary?: boolean }) {
  return <button type="button" {...props} className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg px-[22px] text-[15px] ${medium} transition-[background-color,box-shadow,transform] motion-safe:active:translate-y-px disabled:cursor-not-allowed disabled:bg-track disabled:text-muted ${secondary ? 'border border-edge hover:bg-track' : 'bg-ink text-white shadow-sm hover:bg-[#2c2c2c] hover:shadow-md'} ${className}`}>{children}</button>
}

type IconName = 'calendar' | 'pin' | 'ticket' | 'arrow' | 'spark' | 'clock' | 'check' | 'alert' | 'search'
function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  const paths: Record<IconName, string> = {
    calendar: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 14h3m4 0h3m-10 4h3',
    pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    ticket: 'M15 5v2m0 4v2m0 4v2M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4V5Z',
    arrow: 'M5 12h14m-5-5 5 5-5 5',
    spark: 'm12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z',
    clock: 'M12 7v5l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
    check: 'm8 12 3 3 5-6M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z',
    alert: 'M12 8v5m0 4h.01M10.3 3.8 1.8 18.5A2 2 0 0 0 3.5 21h17a2 2 0 0 0 1.7-2.5L13.7 3.8a2 2 0 0 0-3.4 0Z',
    search: 'm21 21-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z',
  }
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={`size-5 shrink-0 ${className}`}><path d={paths[name]} /></svg>
}

function SummaryCard({ label, value, icon, note }: { label: string; value: number; icon: IconName; note: string }) {
  return <div className={`${surface} flex items-start justify-between gap-2 p-3 sm:gap-3 sm:p-5`}>
    <div className="min-w-0"><dt className="min-h-7 text-[10px] leading-snug text-muted sm:min-h-0 sm:text-sm">{label}</dt><dd className={`${strong} mt-1 text-2xl tracking-[-.05em] sm:mt-2 sm:text-4xl`}>{value.toLocaleString()}</dd><p className="mt-1.5 hidden text-xs text-muted sm:block">{note}</p></div>
    <span className="hidden size-10 shrink-0 place-items-center rounded-xl border border-edge bg-track text-rust sm:grid"><Icon name={icon} /></span>
  </div>
}

function BookingSteps({ confirmed = false }: { confirmed?: boolean }) {
  return <ol aria-label="Booking steps" className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:gap-x-6">
    {['Find an event', 'Reserve your seat', 'Show your ticket'].map((step, index) => <li key={step} className="flex items-center gap-2"><span aria-hidden="true" className={`grid size-6 place-items-center rounded-full border font-mono text-[10px] ${confirmed || index === 0 ? 'border-rust bg-peach text-rust' : 'border-edge bg-white text-muted'}`}>{confirmed ? <Icon name="check" className="size-3.5" /> : `0${index + 1}`}</span><span className={confirmed || index === 0 ? 'text-ink' : 'text-muted'}>{step}</span></li>)}
  </ol>
}

function PageFooter() {
  return <footer className={`${wide} mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-edge py-6 text-xs text-muted`}>
    <p><span className={`${strong} text-ink`}>SecureShip</span><span className="mx-2 text-edge">/</span>Campus events, made simple.</p>
    <a href="#/status" className="inline-flex min-h-11 items-center gap-2 hover:text-ink">Service status<Icon name="arrow" className="size-3.5" /></a>
  </footer>
}

function Arrow({ className = '' }: { className?: string }) {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={`size-5 shrink-0 ${className}`}><path d="M4 10h12m-5-5 5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
}

function IndexLabel({ children, dark = false }: { children: ReactNode; dark?: boolean }) {
  return <p className={`flex w-fit items-center gap-2.5 font-mono text-sm tracking-[.12em] uppercase ${dark ? 'text-silver' : 'text-copy'}`}><span aria-hidden="true" className={`size-2 shrink-0 rotate-45 border ${dark ? 'border-silver' : 'border-ink'}`} />{children}</p>
}

function SignalArtwork({ className = '', light = false, mode = 'orbit' }: { className?: string; light?: boolean; mode?: 'orbit' | 'wave' | 'grid' }) {
  const id = useId()
  const ink = light ? '#0b0b0b' : '#ffffff'
  const reverse = light ? '#f3f3f3' : '#0b0b0b'
  const field = (name: string) => `url(#${id}-${name})`
  const moon = 'M406 70a107 107 0 1 1 0 214 107 107 0 1 1 0-214Z'
  const clouds = ['M249 211c41-39 69-20 93-35 19-12 30-13 53 1 16 9 43 12 69-6 16-11 33-22 68-16', 'M253 232c44-7 53-32 84-26 25 5 40 12 65-2 26-14 33-8 53 1 22 11 43 10 81-6', 'M296 247c40 7 51-9 78-12 38-5 50 15 79 7 31-9 32-23 72-18']
  return <svg aria-hidden="true" viewBox="0 0 640 440" className={`pointer-events-none ${className}`} fill="none">
    <defs>
      <pattern id={`${id}-tone`} width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(22)"><circle cx="1.5" cy="1.5" r=".85" fill={ink} fillOpacity=".55" /></pattern>
      <pattern id={`${id}-shadow`} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1.2" cy="1.2" r="1" fill={reverse} /></pattern>
      <linearGradient id={`${id}-line`} x1="55" y1="390" x2="568" y2="91" gradientUnits="userSpaceOnUse"><stop stopColor={ink} stopOpacity="0" /><stop offset=".55" stopColor={ink} stopOpacity=".86" /><stop offset="1" stopColor={ink} stopOpacity=".08" /></linearGradient>
      <linearGradient id={`${id}-moon`} x1="340" y1="90" x2="510" y2="276" gradientUnits="userSpaceOnUse"><stop stopColor={ink} stopOpacity={light ? '.17' : '.92'} /><stop offset=".8" stopColor={ink} stopOpacity={light ? '.06' : '.18'} /><stop offset="1" stopColor={ink} stopOpacity=".05" /></linearGradient>
      <radialGradient id={`${id}-fade`} cx=".61" cy=".47" r=".56"><stop offset=".25" stopColor="white" /><stop offset="1" stopColor="white" stopOpacity="0" /></radialGradient>
      <mask id={`${id}-mask`}><rect width="640" height="440" fill={field('fade')} /></mask>
      <clipPath id={`${id}-disc`}><path d={moon} /></clipPath>
    </defs>
    <g mask={field('mask')}>
      <path d="M0 0h640v440H0z" fill={field('tone')} opacity=".52" />
      <path d="M0 324h640M0 93h640M140 0v440M542 0v440" stroke={ink} strokeOpacity=".27" strokeDasharray="3 8" />
      {mode === 'orbit' ? <>
        <path d={moon} fill={field('moon')} stroke={ink} strokeOpacity=".65" />
        <g clipPath={field('disc')}><path d="M284 207 Q378 179 418 218 T552 191 V305H284Z" fill={field('shadow')} opacity=".62" />{clouds.map((d, i) => <path key={d} d={d} stroke={reverse} strokeWidth={i === 0 ? 3 : 1.5} strokeOpacity=".9" />)}</g>
        <circle cx="406" cy="177" r="116" stroke={ink} strokeDasharray="2 5" strokeOpacity=".43" />
        {[[-31, 56], [-31, 65], [-31, 75], [24, 139]].map(([angle, ry], i) => <ellipse key={ry} cx="352" cy="211" rx={249 - i * 9} ry={ry} transform={`rotate(${angle} 352 211)`} stroke={field('line')} strokeWidth={i === 0 ? 2 : 1} />)}
        <path d="M31 354H123l12-18h37l7-42h13v30h15v-17h12v-27h20v29h22v37h379v94H31Z" fill={reverse} stroke={ink} strokeOpacity=".43" />
        <path d="M29 367h244l19 11h277M44 389h144l37 13h346" stroke={field('line')} />
      </> : mode === 'wave' ? <>
        <path d="M20 310 308 150 583 85 376 184 620 210 302 220 130 339Z" fill={field('tone')} stroke={field('line')} />
        {Array.from({ length: 14 }, (_, i) => <path key={i} d={`M-32 ${290 + i * 7} Q${133 + i * 5} ${83 + i * 9} 300 ${189 + i * 3} T669 ${67 + i * 13}`} stroke={field('line')} strokeWidth={i % 4 === 0 ? 1.6 : .7} />)}
      </> : <>
        {Array.from({ length: 11 }, (_, i) => <path key={i} d={`M${226 - i * 17} ${367 + i * 5} L${345 - i * 6} ${131 - i * 4} ${508 + i * 13} ${80 + i * 3} ${463 + i * 10} ${270 + i * 8}Z`} fill={i === 6 ? field('tone') : 'none'} stroke={field('line')} strokeWidth={i % 3 === 0 ? 1.5 : .8} />)}
        <path d="m262 319 98-174 116-34-43 135z" stroke={ink} strokeOpacity=".74" />
        <path d="m360 145 73 101m-171 73 214-208" stroke={ink} strokeOpacity=".68" strokeDasharray="4 6" />
      </>}
      {Array.from({ length: 23 }, (_, i) => {
        const angle = (i * 13 + 126) * Math.PI / 180
        const point = (distance: number) => `${403 + Math.cos(angle) * distance} ${178 + Math.sin(angle) * distance}`
        return <path key={i} d={`M${point(150 + i % 4 * 9)} ${point(201 + i % 5 * 15)}`} stroke={ink} strokeOpacity={i % 3 === 0 ? '.47' : '.21'} strokeWidth={i % 4 === 0 ? 1.7 : .7} />
      })}
    </g>
    <g fill={ink} fillOpacity=".82"><path d="m536 91 2 8 8 2-8 2-2 8-2-8-8-2 8-2zM179 124l1.5 4.5 4.5 1.5-4.5 1.5-1.5 4.5-1.5-4.5-4.5-1.5 4.5-1.5z" /><circle cx="517" cy="303" r="2" /><circle cx="571" cy="158" r="1.5" /><circle cx="241" cy="106" r="1.5" /></g>
  </svg>
}

function Logo() {
  return <a href="#/events" className={`inline-flex min-h-11 w-fit items-center gap-2.5 text-[20px] tracking-[-.65px] ${strong}`}><span className="grid size-9 place-items-center rounded-lg border border-edge bg-white"><Asset name="logo" /></span>SecureShip<span aria-hidden="true" className="-ml-2 text-rust">.</span></a>
}

function Heading({ title, description, label }: { title: string; description: string; label?: string }) {
  return <div className="space-y-3">{label && <IndexLabel>{label}</IndexLabel>}<h1 className={`${strong} text-[clamp(38px,6vw,64px)] leading-[.99] tracking-[-.065em]`}>{title}<span aria-hidden="true" className="text-rust">.</span></h1><p className="text-base text-muted">{description}</p></div>
}

function Chip({ children }: { children: ReactNode }) {
  return <span className="inline-flex w-fit rounded-full bg-chip px-2.5 py-1 text-xs text-copy">{children}</span>
}

function DateStamp({ event, compact = false }: { event: EventData; compact?: boolean }) {
  return <time dateTime={new Date(event.starts).toISOString()} className={`flex shrink-0 flex-col ${compact ? 'w-12 items-center sm:w-14' : 'items-start'}`}>
    <span className="font-mono text-xs text-muted">{formatMonth.format(event.starts).toUpperCase()}</span>
    <span className={`${mono} ${compact ? 'text-[26px] leading-7' : 'text-[30px] leading-8'}`}>{String(new Date(event.starts).getDate()).padStart(2, '0')}</span>
  </time>
}

function SeatsBar({ left, capacity, tall = false }: { left: number; capacity: number; tall?: boolean }) {
  return <div className={`w-full overflow-hidden ${tall ? 'h-[9px] bg-[#393939]' : 'h-[5px] bg-track'}`} role="img" aria-label={`${left} of ${capacity} seats left`}>
    <svg aria-hidden="true" className="h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 1"><rect width={capacity > 0 ? Math.min(100, Math.max(0, 100 * (1 - left / capacity))) : 0} height="1" className={left === 0 ? 'fill-accent' : tall ? 'fill-paper' : 'fill-ink'} /></svg>
  </div>
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    const dialog = ref.current
    const opener = document.activeElement
    dialog?.showModal()
    titleRef.current?.focus()
    return () => { dialog?.close(); if (opener instanceof HTMLElement && opener.isConnected) opener.focus() }
  }, [])
  return <dialog ref={ref} aria-labelledby="modal-title" onCancel={event => { event.preventDefault(); onClose() }} onClick={event => { if (event.target === event.currentTarget) onClose() }} className="m-auto max-h-[calc(100dvh-32px)] w-[calc(100%-32px)] max-w-[460px] overflow-y-auto rounded-[20px] border border-rule bg-paper text-ink backdrop:bg-ink/50">
    <div className="space-y-4 p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3"><h2 id="modal-title" ref={titleRef} tabIndex={-1} className={`${strong} text-[24px] tracking-[-.48px]`}>{title}</h2><button aria-label="Close dialog" onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-[10px] border border-edge text-2xl hover:bg-track">×</button></div>
      {children}
    </div>
  </dialog>
}

function Auth({ mode, signIn, needsLogin }: { mode: 'signin' | 'register'; signIn: (user: User) => void; needsLogin: boolean }) {
  const register = mode === 'register'
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [notice, setNotice] = useState('')
  const [forgot, setForgot] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => { setErrors({}); setPassword('') }, [mode])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const normalized = email.trim().toLowerCase()
    const messages: Record<string, string> = {}
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || normalized.length > 254) messages.email = 'Enter a valid email address.'
    if (register && (name.trim().length < 2 || name.trim().length > 60)) messages.name = 'Enter a name between 2 and 60 characters.'
    if (register && (password.length < 8 || password.length > 72 || !/[a-z]/i.test(password) || !/\d/.test(password))) messages.password = 'Use 8–72 characters with at least one letter and one number.'
    if (!register && !password) messages.password = 'Enter your password.'
    setErrors(messages)
    setNotice('')
    if (Object.keys(messages).length) return
    setBusy(true)
    try {
      if (register) {
        await authApi.register({ name: name.trim(), email: normalized, password })
        setNotice('Account created. You can now sign in.')
        location.hash = '/signin'
      } else {
        clearToken()
        const res = await authApi.login({ email: normalized, password })
        const token = res.token || res.access_token
        if (!token) throw new Error('Sign-in returned no access token. Please try again.')
        setToken(token)
        const profile = await authApi.me()
        if (!['student', 'admin'].includes(profile.role)) throw new Error('Your account role is not supported.')
        signIn(profile)
      }
    } catch (err) {
      clearToken()
      setErrors(err instanceof ApiError && err.field ? { [err.field]: err.message } : { form: errorMessage(err) })
      setPassword('')
    } finally { setBusy(false) }
  }

  function field(key: string, label: string, type: string, value: string, setValue: (value: string) => void, placeholder: string, autocomplete: string) {
    return <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <label htmlFor={`auth-${key}`} className={medium}>{label}</label>
        {key === 'password' && !register && <button type="button" onClick={() => setForgot(true)} className="relative text-muted after:absolute after:-inset-y-3 after:inset-x-0 hover:underline">Forgot?</button>}
      </div>
      <input className={inputStyle} id={`auth-${key}`} type={type} value={value} onChange={event => setValue(event.target.value)} placeholder={placeholder} autoComplete={autocomplete} required aria-invalid={Boolean(errors[key])} aria-describedby={errors[key] ? `error-${key}` : undefined} />
      {errors[key] && <p role="alert" id={`error-${key}`} className="text-sm text-rust">{errors[key]}</p>}
    </div>
  }

  return <main id="main-content" className="grid min-h-dvh lg:grid-cols-[44fr_56fr]">
    <section className="grid min-h-[660px] grid-rows-[auto_1fr_auto] gap-8 px-6 py-7 sm:px-12 lg:min-h-dvh lg:py-9 lg:pl-[clamp(48px,6.5vw,104px)] lg:pr-12">
      <Logo />
      <form onSubmit={submit} noValidate className="my-auto flex w-full max-w-[448px] flex-col gap-5 max-lg:mx-auto">
        <div className="mb-2 space-y-3 border-b border-edge pb-5">
          <IndexLabel>Event access</IndexLabel>
          <h1 className={`${strong} text-[clamp(48px,6vw,84px)] leading-[.98] tracking-[-.075em]`}>{register ? 'Create an account' : 'Sign in'}<span aria-hidden="true" className="text-rust">.</span></h1>
          <p className="text-[15px] text-muted">{register ? 'Create an account to start booking.' : needsLogin ? 'Sign in to continue.' : 'Book seats for upcoming events.'}</p>
        </div>
        {notice && <p role="status" className="rounded-lg bg-track p-3 text-sm">{notice}</p>}
        {register && field('name', 'Name', 'text', name, setName, 'Your name', 'name')}
        {field('email', 'Email', 'email', email, setEmail, 'you@example.com', 'email')}
        {field('password', 'Password', 'password', password, setPassword, 'Your password', register ? 'new-password' : 'current-password')}
        {errors.form && <p role="alert" className="text-sm text-rust">{errors.form}</p>}
        <Button type="submit" disabled={busy} className="min-h-[52px] w-full justify-between">{busy ? 'Please wait…' : register ? 'Create an account' : 'Sign in'}<Arrow /></Button>
        <p className="text-center text-sm text-muted">{register ? 'Already have an account?' : 'New here?'}{' '}<a className={`${medium} relative text-ink after:absolute after:-inset-y-3 after:inset-x-0 hover:underline`} href={register ? '#/signin' : '#/register'}>{register ? 'Sign in' : 'Create an account'}</a></p>
      </form>
      <footer className="max-w-[448px] border-t border-edge pt-2 text-sm text-muted max-lg:mx-auto max-lg:w-full">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-5">

          <a className="inline-flex min-h-11 items-center hover:underline" href="#/events">Browse as guest</a>
        </div>
        <p className="flex items-center gap-2"><Asset name="lock" />Find your event. Reserve your seat. Make it a moment.</p>
      </footer>
    </section>
    <aside className="flex min-w-0 p-3 sm:p-4 lg:pl-0">
      <div className="relative isolate flex min-h-[560px] w-full flex-col overflow-hidden rounded-[18px] border border-ink bg-ink px-5 py-5 text-paper sm:px-9 sm:py-8 lg:min-h-full">
        <SignalArtwork className="absolute top-[43%] left-[48%] -z-10 w-[min(150%,1000px)] -translate-x-1/2 -translate-y-1/2" />
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-white/25 pb-4"><IndexLabel dark>Campus events</IndexLabel><span className="font-mono text-xs tracking-[.15em] text-silver">SECURESHIP / 01</span></header>
        <div className="relative grid min-h-[285px] flex-1 place-items-center py-10 lg:min-h-[350px]">
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-3 inset-y-7 flex flex-col justify-between font-mono text-xs tracking-[.19em] text-silver max-sm:hidden">
            <span className="w-fit border-t border-l border-white/60 pt-1.5 pl-2">FIG. 01</span>
            <span className="self-end border-r border-b border-white/60 pr-2 pb-1.5">EVENT PASS</span>
          </div>
          <div className="relative w-[310px] max-w-[92%] rotate-[-9deg] motion-safe:transition-transform motion-safe:duration-500 motion-safe:hover:rotate-[-5deg]">
            <div aria-hidden="true" className="absolute inset-0 translate-x-3 translate-y-3 rotate-[8deg] rounded-xl border border-white/55 bg-ink bg-[repeating-linear-gradient(135deg,transparent_0px,transparent_5px,#ffffff29_5px,#ffffff29_6px)]" />
            <div className="relative grid overflow-hidden rounded-xl bg-paper text-ink shadow-[0_28px_60px_#0009]">
              <div className="flex items-center justify-between gap-2 border-b border-ink/20 px-5 py-3.5">
                <span className={`${mono} text-xs tracking-[.14em] text-rust`}>ADMIT ONE</span><Asset name="logo" />
              </div>
              <div className="space-y-2 px-5 py-4">
                <p className={`${strong} text-[28px] leading-[1.05] tracking-[-.05em]`}>Cloud Native Night</p>
                <p className="text-sm text-muted">Hall A · 6:30 PM</p>
              </div>
              <div className="flex items-center justify-between gap-4 border-t border-dashed border-ink/30 bg-track px-5 py-3">
                <div><p className="font-mono text-xs text-muted">SEAT</p><p className={`${mono} text-[22px]`}>A-042</p></div>
                <div aria-hidden="true" className="flex h-8 items-stretch gap-[2px]">{[2,4,1,3,2,1,4,2,3,1,2,4,1,3,2,1,4,2,1,3,1,2].map((width, i) => <i key={i} className={width === 1 ? "w-px bg-ink" : width === 2 ? "w-0.5 bg-ink" : width === 3 ? "w-[3px] bg-ink" : "w-1 bg-ink"} />)}</div>
              </div>
            </div>
          </div>
        </div>
        <footer className="relative space-y-4 border-t border-white/25 pt-5">
          <p className={`${strong} max-w-[13ch] text-[clamp(42px,5.6vw,84px)] leading-[.94] tracking-[-.075em]`}>Your seat.<br />Locked in<span className="text-silver">.</span></p>
          <p className="max-w-[40ch] text-sm leading-relaxed text-silver sm:text-base">Find an event, reserve your spot, and show your pass at the door.</p>
        </footer>
      </div>
    </aside>
    {forgot && <Modal title="Forgot your password?" onClose={() => setForgot(false)}>
      <p className="text-sm leading-relaxed text-copy">Password reset is not available yet. Contact your administrator for help.</p>

    </Modal>}
  </main>
}

function Nav({ path, user, onAccount, requestSignIn }: { path: string; user: User | null; onAccount: () => void; requestSignIn: (path: string) => void }) {
  const items = [['/events', 'Events', 'calendar'], ['/tickets', 'My tickets', 'ticket'], ['/status', 'Status', 'spark'], ...(user?.role === 'admin' ? [['/admin', 'Manage events', 'calendar']] : [])]
  return <header className="sticky top-0 z-30 border-b border-edge bg-paper/95 backdrop-blur-xl">
    <div className={`${wide} flex min-h-[80px] flex-wrap items-center gap-x-3 sm:gap-x-8`}>
      <Logo />
      <nav aria-label="Main navigation" className="order-last flex w-full flex-wrap items-center gap-1 pb-2 sm:order-0 sm:w-auto sm:flex-1 sm:pb-0">
        {items.map(([href, text, icon]) => {
          const active = href === path || (href === '/events' && /^\/(event|booked)\//.test(path))
          return <a key={href} href={`#${href}`} onClick={event => { if (!user && href === '/tickets') { event.preventDefault(); requestSignIn(href) } }} aria-current={active ? 'page' : undefined} className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-3 text-sm transition-colors ${active ? `${medium} bg-ink text-white` : 'text-copy hover:bg-track'}`}><Icon name={icon as IconName} className="size-4" />{text}</a>
        })}
      </nav>
      {user ? <button onClick={onAccount} aria-label={`Account: ${user.name}`} aria-haspopup="dialog" className="ml-auto flex min-h-11 items-center gap-2.5 rounded-full border border-edge bg-white py-1 pr-2 pl-1 hover:border-muted"><span className={`grid size-[34px] place-items-center rounded-full bg-peach text-[13px] text-rust ${strong}`}>{user.name.slice(0, 1).toUpperCase()}</span><span className="hidden text-left sm:block"><span className={`${medium} block max-w-28 truncate text-xs`}>{user.name}</span><span className="block text-[10px] text-muted">{user.role === 'admin' ? 'Administrator' : 'Student account'}</span></span><span aria-hidden="true" className="px-1 text-xs text-muted">⌄</span></button>
        : <a href="#/signin" className={`${medium} ml-auto inline-flex min-h-11 items-center gap-2 rounded-xl border border-edge bg-white px-4 text-sm hover:border-ink`}>Sign in<Icon name="arrow" className="size-4" /></a>}
    </div>
  </header>
}

function Events({ events, left, time, filter, setFilter, query, setQuery }: { events: EventData[]; left: (event: EventData) => number; time: number; filter: string; setFilter: (filter: string) => void; query: string; setQuery: (query: string) => void }) {
  const [sort, setSort] = useState('soonest')
  const [availableOnly, setAvailableOnly] = useState(false)
  const upcoming = events.filter(event => bookable(event, time)).sort((a, b) => a.starts - b.starts)
  const week = new Date(time)
  week.setHours(0, 0, 0, 0)
  week.setDate(week.getDate() + 7 - ((week.getDay() + 6) % 7))
  const results = upcoming.filter(event => {
    const matches = `${event.title} ${event.venue} ${event.kind}`.toLowerCase().includes(query.trim().toLowerCase())
    return matches && (!availableOnly || left(event) > 0) && (filter === 'All' || (filter === 'This week' && event.starts < +week) || (filter === 'Workshops' && event.kind === 'Workshop') || (filter === 'Talks' && event.kind === 'Talk'))
  }).sort((a, b) => sort === 'seats' ? left(b) - left(a) || a.starts - b.starts : sort === 'title' ? a.title.localeCompare(b.title) : a.starts - b.starts)
  const availableSeats = upcoming.reduce((total, event) => total + left(event), 0)
  const venues = new Set(upcoming.map(event => event.venue)).size
  const filtered = query.trim() || filter !== 'All' || availableOnly
  function reset() { setQuery(''); setFilter('All'); setAvailableOnly(false) }
  return <main id="main-content" className={`${wide} flex flex-col gap-6 pt-6 pb-14 sm:gap-8 sm:pt-8`}>
    <header className="event-hero relative isolate overflow-hidden rounded-3xl bg-ink p-6 text-white sm:p-10 lg:p-12">
      <SignalArtwork mode="grid" className="absolute top-1/2 right-[-10%] -z-20 w-[min(120%,850px)] -translate-y-1/2 opacity-65" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-ink from-25% via-ink/90 via-55% to-transparent" />
      <div className="flex flex-wrap items-center justify-between gap-3"><IndexLabel dark>Campus calendar</IndexLabel><span className="flex items-center gap-2 rounded-full border border-white/20 bg-white/5 px-3 py-1.5 font-mono text-[10px] tracking-[.12em] text-silver"><span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />YOUR NEXT EXPERIENCE</span></div>
      <div className="mt-8 grid items-end gap-8 lg:mt-10 lg:grid-cols-[1fr_250px]">
        <div className="space-y-5"><h1 className={`${strong} max-w-[12ch] text-[clamp(48px,7vw,88px)] leading-[.95] tracking-[-.075em]`}>Upcoming events<span aria-hidden="true" className="text-accent">.</span></h1><p className="max-w-[38ch] text-[15px] leading-relaxed text-silver sm:text-base">Good ideas. New people. Your next campus moment starts with a seat.</p></div>
        <div className="hidden border-l border-white/20 pl-6 lg:block"><Icon name="ticket" className="mb-5 size-8 text-accent" /><p className={`${strong} text-2xl tracking-[-.04em]`}>A little less planning.<br />A lot more showing up.</p><p className="mt-3 text-sm leading-relaxed text-silver">Explore the calendar, reserve a seat, and keep your pass close.</p></div>
      </div>
    </header>
    <dl className="grid grid-cols-3 gap-2 sm:gap-4">
      <SummaryCard label="Upcoming events" value={upcoming.length} icon="calendar" note="On the campus calendar" />
      <SummaryCard label="Seats available" value={availableSeats} icon="ticket" note="Across upcoming events" />
      <SummaryCard label="Campus venues" value={venues} icon="pin" note="Places to connect" />
    </dl>
    <section aria-labelledby="browse-events-heading" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 font-mono text-[10px] tracking-[.16em] text-rust uppercase">Find your next thing</p><h2 id="browse-events-heading" className={`${strong} text-2xl tracking-[-.04em]`}>Explore the calendar</h2></div><p className="text-xs text-muted">Campus events · Free admission</p></div>
      <div className={`${surface} flex flex-col gap-4 p-3 sm:p-4`}>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div aria-label="Filter events" role="group" className="flex flex-wrap gap-1 rounded-xl bg-track p-1">
            {['All', 'This week', 'Workshops', 'Talks'].map(item => <button key={item} onClick={() => setFilter(item)} aria-pressed={item === filter} className={`inline-flex min-h-10 items-center rounded-lg px-3 text-sm transition-colors sm:px-4 ${medium} ${item === filter ? 'bg-white text-ink shadow-sm' : 'text-muted hover:bg-white/70 hover:text-ink'}`}>{item}</button>)}
          </div>
          <label className="flex h-11 w-full items-center gap-2.5 rounded-xl border border-edge bg-white px-3 focus-within:border-ink focus-within:outline-2 focus-within:outline-offset-2 lg:max-w-[300px]"><Icon name="search" className="size-4 text-muted" /><input aria-label="Search events" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search events or venues" className="h-full min-w-0 flex-1 text-sm outline-none! placeholder:text-muted" /></label>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule pt-3">
          <label className="inline-flex min-h-9 cursor-pointer items-center gap-2.5 text-xs text-copy"><input type="checkbox" checked={availableOnly} onChange={event => setAvailableOnly(event.target.checked)} className="size-4 accent-ink" />Available seats only</label>
          <div className="flex items-center gap-2"><label htmlFor="event-sort" className="text-xs text-muted">Sort by</label><select id="event-sort" value={sort} onChange={event => setSort(event.target.value)} className="min-h-10 max-w-[170px] rounded-lg border border-edge bg-white px-2 text-xs"><option value="soonest">Date: soonest first</option><option value="seats">Most seats available</option><option value="title">Event name: A–Z</option></select></div>
        </div>
      </div>
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-3"><p role="status" className="text-xs text-muted"><span className={`${medium} text-ink`}>{results.length}</span> {results.length === 1 ? 'event' : 'events'}{filtered ? ' matching your filters' : ' to look forward to'}</p>{filtered && <button onClick={reset} className="min-h-9 text-xs text-rust underline underline-offset-4">Reset filters</button>}</div>
      {results.length ? <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {results.map(event => {
          const seats = left(event)
          const limited = seats > 0 && seats <= Math.max(1, Math.floor(event.capacity * .1))
          const mode = event.kind === 'Talk' || event.kind === 'Panel' ? 'orbit' : event.kind === 'Workshop' ? 'wave' : 'grid'
          return <a key={event.id} href={`#/event/${encodeURIComponent(event.id)}`} className={`${surface} event-card group relative flex flex-col overflow-hidden transition-[border-color,box-shadow,transform] hover:border-muted hover:shadow-[0_10px_30px_#2520180d] motion-safe:hover:-translate-y-1`}>
            <div className="relative isolate flex min-h-[140px] items-start justify-between gap-3 overflow-hidden border-b border-edge bg-track p-5">
              <SignalArtwork light mode={mode} className="absolute top-1/2 right-[-11%] -z-10 w-[85%] -translate-y-1/2 opacity-70 motion-safe:transition-transform motion-safe:duration-500 motion-safe:group-hover:scale-110" />
              <div className="rounded-xl border border-white/80 bg-white/90 p-3 shadow-sm"><DateStamp event={event} /></div><Chip>{event.kind}</Chip>
              <span className="absolute right-5 bottom-4 font-mono text-[10px] tracking-[.12em] text-muted">CAMPUS / {String(new Date(event.starts).getFullYear())}</span>
            </div>
            <div className="flex grow flex-col gap-4 p-5">
              <div className="flex items-center justify-between gap-2"><span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] ${seats === 0 ? 'bg-track text-muted' : limited ? 'bg-peach text-rust' : 'bg-success-soft text-success'}`}><span aria-hidden="true" className="size-1.5 rounded-full bg-current" />{seats === 0 ? 'Sold out' : seats === 1 ? 'Last seat' : limited ? 'Filling up' : 'Seats available'}</span><span className="font-mono text-[10px] text-muted">FREE ENTRY</span></div>
              <div className="grow space-y-2"><h3 className={`${strong} wrap-break-word text-[23px] leading-tight tracking-[-.045em] ${seats === 0 ? 'text-muted' : ''}`}>{event.title}</h3><p className="line-clamp-2 text-[13px] leading-relaxed text-muted">{event.description}</p></div>
              <div className="space-y-2 text-xs text-copy"><p className="flex items-start gap-2"><Icon name="pin" className="size-3.5 text-muted" /><span className="wrap-break-word">{event.venue}</span></p><p className="flex items-center gap-2"><Icon name="clock" className="size-3.5 text-muted" />{formatTime.format(event.starts)}</p></div>
              <div className="space-y-2 border-t border-rule pt-4"><SeatsBar left={seats} capacity={event.capacity} /><div className="flex items-center justify-between gap-2"><p className="text-[11px] text-muted">{seats} of {event.capacity} seats left</p><span className={`${medium} flex items-center gap-1 text-xs text-ink`}>View event<Arrow className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-1" /></span></div></div>
            </div>
          </a>
        })}
      </div> : <div className={`${surface} grid justify-items-center gap-3 px-5 py-14 text-center`}><span className="mb-2 grid size-16 place-items-center rounded-2xl border border-edge bg-track text-rust"><Icon name={filtered ? 'search' : 'calendar'} className="size-7" /></span><h3 className={`${strong} text-xl tracking-[-.03em]`}>{upcoming.length ? 'No events match your search.' : 'No upcoming events yet.'}</h3><p className="max-w-[36ch] text-sm leading-relaxed text-muted">{upcoming.length ? 'Try another keyword or clear your filters to see more campus events.' : 'The next campus moment is on its way. Check back soon for new events.'}</p>{filtered && <Button secondary className="mt-2" onClick={reset}>Clear filters<Icon name="arrow" className="size-4" /></Button>}</div>}
    </section>
    <div className="rounded-2xl border border-dashed border-edge bg-white/50 p-5 sm:p-6"><BookingSteps /></div>
  </main>
}

function EventDetail({ event, user, ticket, seats, time, doBook, goToTicket, busy, error }: { event: EventData; user: User | null; ticket?: Ticket; seats: number; time: number; doBook: () => void; goToTicket: () => void; busy: boolean; error: string | null }) {
  const closed = !bookable(event, time)
  return <main id="main-content" className={`${wide} pb-14 pt-5 sm:pt-6`}>
    <a href="#/events" className="mb-3.5 inline-flex min-h-11 items-center gap-1.5 text-sm text-muted hover:underline"><Asset name="back" />All events</a>
    <div className="grid items-start gap-8 md:grid-cols-[minmax(0,1fr)_minmax(280px,36%)] lg:gap-16">
      <section className="space-y-8">
        <div className="relative isolate space-y-4 overflow-hidden rounded-[14px] border border-edge bg-track p-5 sm:p-8">
          <SignalArtwork light className="absolute top-1/2 right-[-25%] -z-20 w-[85%] -translate-y-1/2 opacity-75" />
          <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-track from-30% via-track/85 via-65% to-transparent" />
          <IndexLabel>{event.kind}</IndexLabel>
          <h1 className={`${strong} wrap-break-word text-[clamp(38px,6vw,76px)] leading-[.96] tracking-[-.07em]`}>{event.title}</h1>
          <p className="max-w-[46ch] whitespace-pre-wrap text-base leading-relaxed text-copy">{event.description}</p>
        </div>
        <dl className="grid grid-cols-1 gap-5 rounded-2xl border border-edge bg-white p-5 sm:grid-cols-3">
          {[['DATE', formatDate.format(event.starts)], ['TIME', detailsTime(event)], ['VENUE', event.venue]].map(([label, value]) => <div key={label} className="min-w-0 space-y-1.5 border-l border-edge pl-3"><dt className="font-mono text-sm tracking-[.88px] text-muted">{label}</dt><dd className={`${medium} wrap-break-word text-sm sm:text-[17px]`}>{value}</dd></div>)}
        </dl>
        <div className="space-y-3.5"><h2 className={`${strong} text-[15px]`}>What you get</h2>
          <ul className="space-y-3.5">{[...(event.extras || ['Admission to the event']), 'A ticket with a QR code for entry'].map(item => <li key={item} className="flex items-center gap-3 text-[15px] text-copy"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-peach"><Asset name="check" /></span>{item}</li>)}</ul>
        </div>
      </section>
      <aside className="flex flex-col gap-5 rounded-3xl bg-ink p-6 text-white shadow-[0_12px_32px_#25201815] sm:p-7 md:sticky md:top-28">
        <div className="flex items-center justify-between"><IndexLabel dark>Seat availability</IndexLabel><Icon name="ticket" className="text-accent" /></div>
        <div className="space-y-1"><div className="flex flex-wrap items-baseline gap-2"><strong className={`${mono} text-[clamp(48px,6vw,76px)] leading-none tracking-[-.08em]`}>{seats}</strong><span className="text-[15px] text-silver">of {event.capacity} seats left</span></div></div>
        <SeatsBar left={seats} capacity={event.capacity} tall />
        <div className="flex justify-between border-t border-white/20 pt-4 text-[15px]"><span>1 ticket</span><strong className={strong}>Free</strong></div>
        {ticket ? <Button className="justify-between bg-paper! text-ink!" onClick={goToTicket}>View my ticket<Arrow /></Button> : <Button className="justify-between bg-paper! text-ink! hover:bg-peach! disabled:bg-track!" onClick={doBook} disabled={busy || closed || seats === 0 || user?.role === 'admin'} aria-busy={busy}>{busy ? 'Booking…' : closed ? 'Booking closed' : seats === 0 ? 'Sold out' : user?.role === 'admin' ? 'Student booking only' : user ? 'Book my seat' : 'Sign in to book'}<Arrow /></Button>}
        {error && <p role="alert" className="flex items-start gap-2 rounded-xl border border-accent/50 bg-white/5 p-3 text-sm leading-relaxed text-white"><Icon name="alert" className="mt-0.5 size-4 text-accent" />{error}</p>}
        <p className="text-sm leading-relaxed text-silver">{ticket ? 'You already have a ticket for this event.' : closed ? 'Booking for this event has closed.' : seats === 0 ? 'Sorry, this event is sold out.' : 'Once your booking is confirmed, your ticket is ready to show at the door. Availability is checked when you book.'}</p>
        <div className="flex items-center gap-2 border-t border-white/15 pt-4 font-mono text-[10px] tracking-wide text-silver"><Icon name="check" className="size-4 text-accent" />ONE STUDENT · ONE SEAT · YOUR CAMPUS</div>
      </aside>
    </div>
    <div className="mt-10 border-t border-edge pt-6"><BookingSteps /></div>
  </main>
}

function TicketPass({ ticket, event }: { ticket: Ticket; event: EventData }) {
  const [qr, setQr] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    setError(false)
    // The event service already returns the finished QR as a PNG data URL
    // (FR-TKT-02). Show it as it is: encoding that image text again would make
    // the QR scan to ~1,000 characters of image data instead of the ticket code.
    // Only a well-formed PNG data URL is used; otherwise the QR is generated
    // here from the ticket code.
    if (ticket.qr && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(ticket.qr)) {
      setQr(ticket.qr)
      return () => { active = false }
    }
    toDataURL(ticket.code, { width: 352, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0b0b0b', light: '#ffffff' } }).then(source => { if (active) setQr(source) }, () => { if (active) setError(true) })
    return () => { active = false }
  }, [ticket.code, ticket.qr])
  return <article className={`${surface} w-full max-w-[520px] overflow-hidden text-left`}>
    <div className="relative isolate space-y-4 overflow-hidden bg-ink p-5 text-paper sm:p-7">
      <SignalArtwork mode="wave" className="absolute top-1/2 right-[-20%] -z-10 w-full -translate-y-1/2 opacity-65" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-ink from-30% via-ink/60 to-transparent" />
      <IndexLabel dark>{ticket.cancelled ? 'Cancelled' : 'Admit one'}</IndexLabel>
      <h2 className={`${strong} wrap-break-word text-[30px] leading-tight tracking-[-.05em]`}>{event.title}</h2>
    </div>
    <dl className="grid grid-cols-2 gap-x-4 gap-y-[18px] p-5 sm:p-7">
      {[['Date', `${formatDate.format(event.starts)} · ${formatTime.format(event.starts)}`], ['Venue', event.venue], ['Name', ticket.name], ['Ticket ID', ticket.code]].map(([label, value]) => <div className="min-w-0 space-y-1" key={label}><dt className="text-sm text-muted">{label}</dt><dd className={`${label === 'Ticket ID' ? mono : medium} wrap-break-word text-[15px]`}>{value}</dd></div>)}
    </dl>
    <div className="relative mx-3 border-t border-dashed border-edge before:absolute before:-top-2.5 before:-left-6 before:size-5 before:rounded-full before:border before:border-edge before:bg-paper after:absolute after:-top-2.5 after:-right-6 after:size-5 after:rounded-full after:border after:border-edge after:bg-paper" aria-hidden="true" />
    {!ticket.cancelled && <div className="grid justify-items-center gap-2 px-5 py-4 text-center">
      {qr && !error ? <img width={176} height={176} src={qr} onError={() => setError(true)} alt={`QR code for ticket ${ticket.code}`} /> : error ? <div className="grid justify-items-center gap-2"><span aria-hidden="true" className="relative"><Asset name="qrExample" /><span className="absolute inset-0 grid place-items-center bg-white/95 text-sm text-copy">Example only</span></span><p role="alert" className="text-sm text-rust">QR code unavailable. Use the ticket ID above.</p></div> : <div className="size-44" aria-label="Preparing ticket QR code" />}
      <p className="font-mono text-sm tracking-wide text-muted">{error ? 'Ticket ID available above' : 'Scan at entry'}</p>
    </div>}
  </article>
}

function Booked({ ticket, event, go }: { ticket: Ticket; event: EventData; go: (path: string) => void }) {
  return <main id="main-content" className="mx-auto flex w-[calc(100%-32px)] max-w-[520px] flex-col items-center gap-5 pt-8 pb-14 text-center">
    <div className="success-emblem grid size-[64px] place-items-center rounded-2xl border border-success/25 bg-success-soft"><Asset name="success" /></div>
    <div className="space-y-2"><h1 className={`${strong} text-[clamp(46px,7vw,72px)] leading-none tracking-[-.07em]`}>You're in<span className="text-rust">.</span></h1><p className="text-muted">Show this QR code at the door.</p></div>
    <div className="my-1 rounded-xl border border-edge bg-white p-4"><BookingSteps confirmed /></div>
    <TicketPass ticket={ticket} event={event} />
    <div className="flex flex-wrap justify-center gap-3"><Button onClick={() => go('/tickets')}>View my tickets</Button><Button secondary onClick={() => go('/events')}>Back to events</Button></div>
  </main>
}

function MyTickets({ tickets, events, time, show, selected, select }: { tickets: Ticket[]; events: EventData[]; time: number; show: (code: string) => void; selected: boolean; select: (past: boolean) => void }) {
  const rows = tickets.flatMap(ticket => { const event = events.find(item => item.id === ticket.eventId); return event ? [{ ticket, event }] : [] }).sort((a, b) => a.event.starts - b.event.starts)
  const past = rows.filter(({ event, ticket }) => ticket.cancelled || !bookable(event, time)).reverse()
  const upcoming = rows.filter(({ event, ticket }) => !ticket.cancelled && bookable(event, time))
  const visible = selected ? past : upcoming
  return <main id="main-content" className={`${narrow} space-y-6 pt-8 pb-14 sm:pt-12`}>
    <header className="relative isolate overflow-hidden rounded-[14px] border border-edge bg-track p-6 sm:p-8">
      <SignalArtwork light mode="wave" className="absolute top-1/2 right-[-15%] -z-20 w-[min(90%,600px)] -translate-y-1/2 opacity-70" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-track via-track/90 to-transparent" />
      <Heading title="My tickets" description="Show the QR code at the door." label="Your event passes" />
    </header>
    <div role="group" aria-label="Ticket period" className="flex gap-2 border-b border-edge pb-3">
      {[[false, `Upcoming · ${upcoming.length}`], [true, `Past · ${past.length}`]].map(([value, label]) => <button key={String(value)} onClick={() => select(Boolean(value))} aria-pressed={selected === value} className={`min-h-11 rounded-lg border px-3 text-sm ${selected === value ? `${medium} border-ink bg-ink text-paper` : 'border-edge bg-white text-muted hover:text-ink'}`}>{label}</button>)}
    </div>
    {visible.length ? <ul className="space-y-3">
      {visible.map(({ ticket, event }) => <li className={`${surface} grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 border-l-[3px] border-l-rust px-4 py-4 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto] sm:gap-x-6 sm:px-6 sm:py-5`} key={ticket.code}>
        <DateStamp event={event} compact /><div className="space-y-1 border-l border-dashed border-edge pl-3 sm:pl-5"><h2 className={`${strong} wrap-break-word text-[18px] tracking-[-.03em]`}>{event.title}</h2><p className="text-sm text-muted">{event.venue} · {formatTime.format(event.starts)}</p></div>
        <p className="col-span-2 row-start-2 font-mono text-[13px] text-copy max-sm:pr-28 sm:col-auto sm:row-auto">{ticket.code}</p>
        <Button secondary onClick={() => show(ticket.code)} className="col-start-2 row-start-2 min-h-11! justify-self-end px-3.5! text-sm! sm:col-auto sm:row-auto"><Asset name="qr" />{ticket.cancelled ? 'Details' : 'Show QR'}</Button>
      </li>)}
    </ul> : <div className={`${surface} space-y-3 p-6`}><p role="status" className="text-[15px] text-copy">{selected ? 'You have no past tickets yet.' : 'You have no upcoming tickets yet.'}</p>{!selected && <a className={`${medium} inline-flex min-h-11 items-center underline underline-offset-4`} href="#/events">Browse events</a>}</div>}
    <p className="text-sm text-muted">Tickets stay here after the event under Past.</p>
  </main>
}

// System status page (NET-08, FR-UI-07). Every 15 s it checks each service
// through the gateway and shows up, degraded or down. Bars and percentages
// come from the checks made while this page is open (no stored history yet).
const HISTORY_LENGTH = 30
const POLL_MS = 15000

type Check = { key: string; label: string; description: string; endpoint: string | null; upStatuses?: number[] }
const checks: Check[] = [
  { key: 'gateway', label: 'Gateway', description: 'HTTPS, routing and limits', endpoint: '/nginx-health' },
  { key: 'website', label: 'Website', description: 'The pages you see', endpoint: '/' },
  // /api/auth/me, not /health: it shows whether login itself works (401 without a token), not only that the service runs.
  { key: 'auth', label: 'Sign-in', description: 'Accounts and login', endpoint: '/api/auth/me', upStatuses: [401] },
  { key: 'event1', label: 'Booking · replica 1', description: 'Events, seats and tickets', endpoint: '/api/health/event-1' },
  { key: 'event2', label: 'Booking · replica 2', description: 'Events, seats and tickets', endpoint: '/api/health/event-2' },
  { key: 'database', label: 'Database', description: 'No live check yet', endpoint: null },
  { key: 'cache', label: 'Cache', description: 'No live check yet', endpoint: null },
]
const stateText: Record<ServiceHealth['status'], string> = { up: 'Working', degraded: 'Limited', down: 'Down' }

type Activity = { when: string; text: string }
const clock = (withSeconds: boolean) => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', ...(withSeconds ? { second: '2-digit' } : {}) })

// Overall state: booking is degraded with one replica down and down with both.
// Sign-in, the gateway or the website being down is a disruption.
function overallState(latest: Record<string, ServiceHealth>): ServiceHealth['status'] | null {
  const live = checks.filter(c => c.endpoint).map(c => latest[c.key])
  if (live.some(r => !r)) return null
  const e1 = latest.event1.status, e2 = latest.event2.status
  if (e1 === 'down' && e2 === 'down') return 'down'
  if (['gateway', 'website', 'auth'].some(k => latest[k].status === 'down')) return 'down'
  return live.every(r => r.status === 'up') ? 'up' : 'degraded'
}

const restartTone = 'border border-muted bg-[repeating-linear-gradient(135deg,#fff_0px,#fff_2px,#686868_2px,#686868_4px)]'

function Status() {
  const [history, setHistory] = useState<Record<string, ServiceHealth[]>>({})
  const [activity, setActivity] = useState<Activity[]>([])
  const [lastCheck, setLastCheck] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    let previous: Record<string, ServiceHealth['status']> = {}
    async function poll() {
      const live = checks.filter((c): c is Check & { endpoint: string } => c.endpoint !== null)
      const results = await Promise.all(live.map(c => checkServiceHealth(c.label, c.endpoint, c.upStatuses)))
      if (!active) return
      const when = clock(false)
      const changes: Activity[] = []
      live.forEach((c, i) => {
        const now = results[i].status, before = previous[c.key]
        if (before === undefined) return
        if (now !== before) changes.push({ when, text: now === 'up' ? `${c.label} is working again.` : `${c.label} is ${stateText[now].toLowerCase()}.` })
      })
      if (Object.keys(previous).length === 0) changes.push({ when, text: 'Live checks started. The page checks every service every 15 seconds.' })
      previous = Object.fromEntries(live.map((c, i) => [c.key, results[i].status]))
      setHistory(h => Object.fromEntries(live.map((c, i) => [c.key, [...(h[c.key] ?? []), results[i]].slice(-HISTORY_LENGTH)])))
      if (changes.length) setActivity(a => [...changes.reverse(), ...a].slice(0, 8))
      setLastCheck(clock(true))
    }
    poll()
    const timer = window.setInterval(poll, POLL_MS)
    return () => { active = false; window.clearInterval(timer) }
  }, [])

  const latest = Object.fromEntries(Object.entries(history).map(([k, h]) => [k, h[h.length - 1]]))
  const overall = overallState(latest)
  const headline = overall === null ? 'Checking services' : overall === 'down' ? 'Service disruption detected' : overall === 'degraded' ? 'Some services degraded' : 'All systems working'
  const statusSubtitle = overall === null
    ? 'Checking live services every 15 s'
    : `Live health check · ${checks.filter(c => c.endpoint).map(c => `${c.label}: ${stateText[latest[c.key].status].toLowerCase()}`).join(' · ')}`

  const allChecks = Object.values(history).flat()
  const passed = allChecks.length ? Math.round(100 * allChecks.filter(r => r.status === 'up').length / allChecks.length) : null
  const gatewayMs = latest.gateway?.latencyMs
  const stats = [
    ['Checks passed while open', passed === null ? '–' : `${passed}%`],
    ['Last check', lastCheck ?? '–'],
    ['Gateway response time', gatewayMs === undefined ? '–' : `${gatewayMs} ms`],
  ]

  return <main id="main-content" className="mx-auto w-[calc(100%-32px)] max-w-[896px] space-y-7 pt-8 pb-16 sm:w-[calc(100%-64px)] sm:pt-12">
    <header className="relative isolate space-y-5 overflow-hidden rounded-[14px] bg-ink p-6 text-paper sm:p-8">
      <SignalArtwork mode="wave" className="absolute top-1/2 right-[-12%] -z-20 w-[min(100%,660px)] -translate-y-1/2 opacity-90" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-ink from-20% via-ink/80 to-transparent" />
      <IndexLabel dark>Service status</IndexLabel>
      <div className="flex items-center gap-3"><div className="grid size-10 shrink-0 place-items-center rounded border border-white/30"><Asset name="status" /></div><h1 aria-live="polite" className={`${strong} text-[clamp(34px,6.5vw,64px)] leading-none tracking-[-.065em]`}>{headline}</h1></div>
      <p className="font-mono text-sm text-silver">{statusSubtitle}</p>
    </header>
    <dl className="grid gap-3 sm:grid-cols-3">{stats.map(([label, value], index) => <div key={label} className={`${surface} space-y-3 p-5`}><div aria-hidden="true" className="flex items-center justify-between border-b border-edge pb-2 font-mono text-xs text-rust"><span>0{index + 1}</span><span>+</span></div><dt className="text-sm text-muted">{label}</dt><dd className={`${mono} text-[clamp(23px,3.4vw,38px)] tracking-[-.07em]`}>{value}</dd></div>)}</dl>
    <section className={surface} aria-labelledby="services-heading">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-[18px] sm:px-6"><h2 id="services-heading" className={`${strong} text-[15px]`}>Services</h2><div className="flex gap-4 text-xs text-muted">{[['Working', 'bg-ink'], ['Limited or down', restartTone], ['Not checked', 'bg-track']].map(([label, color]) => <span key={label} className="inline-flex items-center gap-1.5"><span className={`size-2.5 rounded-[2px] ${color}`} />{label}</span>)}</div></div>
      <ul className="divide-y divide-track">{checks.map(c => {
        const h = history[c.key] ?? []
        const now = h[h.length - 1]
        const problem = now !== undefined && now.status !== 'up'
        const pct = h.length ? `${Math.round(100 * h.filter(r => r.status === 'up').length / h.length)}%` : '–'
        const bars = Array.from({ length: HISTORY_LENGTH }, (_, i) => h[i - (HISTORY_LENGTH - h.length)])
        const description = c.endpoint === null ? c.description : now === undefined ? 'Checking…' : now.status === 'up' ? c.description : `${stateText[now.status]} now`
        return <li key={c.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(100px,300px)_64px] sm:gap-x-6 sm:px-6">
          <div className="space-y-0.5"><h3 className={`${medium} text-[15px]`}>{c.label}</h3><p className={`text-sm ${problem ? 'text-rust' : 'text-muted'}`}>{description}</p></div>
          <div role="img" aria-label={c.endpoint === null ? 'Not checked' : `Last ${h.length} checks: ${h.filter(r => r.status === 'up').length} working`} className="col-span-2 row-start-2 flex h-5 gap-[3px] sm:col-span-1 sm:row-auto sm:h-7">{bars.map((r, i) => <span aria-hidden="true" key={i} className={`min-w-0 flex-1 rounded-[2px] ${r === undefined ? 'bg-track' : r.status === 'up' ? 'bg-ink' : restartTone}`} />)}</div>
          <p className="col-start-2 row-start-1 text-right font-mono text-sm text-copy sm:col-start-auto sm:row-auto">{pct}</p>
        </li>
      })}</ul>
      <div className="grid border-t border-track px-4 pt-2.5 pb-3.5 sm:grid-cols-[minmax(0,1fr)_minmax(100px,300px)_64px] sm:gap-6 sm:px-6"><div className="flex justify-between font-mono text-[11px] text-muted sm:col-start-2"><span>Last 30 checks</span><span>Now</span></div></div>
    </section>
    <section className={surface} aria-labelledby="activity-heading">
      <h2 id="activity-heading" className={`${strong} border-b border-rule px-4 py-[18px] text-[15px] sm:px-6`}>Recent activity</h2>
      <ul className="divide-y divide-track">{activity.length ? activity.map((a, i) => <li key={`${a.when}-${i}`} className="flex items-start gap-4 px-4 py-4 sm:gap-5 sm:px-6"><time className="w-12 shrink-0 font-mono text-[13px] text-muted">{a.when}</time><p className="text-sm leading-[21px] text-copy">{a.text}</p></li>) : <li className="px-4 py-4 text-sm text-muted sm:px-6">No changes yet.</li>}</ul>
    </section>
  </main>
}

function RequestState({ loading, error, retry }: { loading: boolean; error: string | null; retry: () => void }) {
  return <main id="main-content" className={`${wide} space-y-6 py-8 sm:py-12`} aria-busy={loading}>
    {loading ? <><div className="loading-skeleton h-[240px] rounded-3xl" aria-hidden="true" /><h1 className="sr-only">Loading…</h1><p role="status" className="flex items-center gap-2 text-sm text-muted"><span aria-hidden="true" className="size-2 rounded-full bg-rust" />Getting the latest information.</p><div aria-hidden="true" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{[0, 1, 2].map(item => <div key={item} className={`${surface} space-y-4 p-5`}><div className="loading-skeleton h-28 rounded-xl" /><div className="loading-skeleton h-5 w-3/4 rounded" /><div className="loading-skeleton h-3 w-1/2 rounded" /><div className="loading-skeleton h-3 w-full rounded" /></div>)}</div></> : <section className={`${surface} mx-auto grid max-w-xl justify-items-center gap-4 px-6 py-12 text-center sm:py-16`}><span className="grid size-16 place-items-center rounded-2xl border border-rust/20 bg-peach text-rust"><Icon name="alert" className="size-7" /></span><p className="font-mono text-[10px] tracking-[.16em] text-muted uppercase">A small interruption</p><h1 className={`${strong} text-3xl tracking-[-.05em]`}>Unable to load</h1><p role="alert" className="max-w-[42ch] text-sm leading-relaxed text-muted">{error}</p><Button className="mt-2" onClick={retry}>Retry<Icon name="arrow" className="size-4" /></Button><a href="#/events" className="inline-flex min-h-11 items-center text-xs text-muted underline underline-offset-4">Back to events</a></section>}
  </main>
}

function AdminEvents({ events, user, reload }: { events: EventData[]; user: User; reload: () => Promise<void> }) {
  const [adminQuery, setAdminQuery] = useState('')
  const [editing, setEditing] = useState<EventData | 'new' | null>(null)
  const [deleting, setDeleting] = useState<EventData | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const mutation = useRef(singleFlight())
  const edit = editing === 'new' ? null : editing
  const local = edit ? new Date(edit.starts - new Date(edit.starts).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
  async function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    const data = new FormData(formEvent.currentTarget)
    const title = String(data.get('title')).trim(), venue = String(data.get('venue')).trim()
    const description = String(data.get('description')).trim()
    const starts = +new Date(String(data.get('starts'))), capacity = Number(data.get('capacity'))
    setError('')
    if (title.length < 3 || title.length > 100 || venue.length < 2 || venue.length > 100) return setError('Enter a title of 3–100 characters and a venue of 2–100 characters.')
    if (!description || description.length > 2000) return setError('Enter a description of 1–2000 characters.')
    if (!Number.isFinite(starts) || starts <= Date.now()) return setError('Choose a start date and time in the future.')
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 10000) return setError('Capacity must be a whole number between 1 and 10,000.')
    if (edit && capacity < edit.baseBooked) return setError(`Capacity cannot be lower than the ${edit.baseBooked} seats already booked.`)
    await mutation.current(async () => {
      setBusy(true)
      try {
        requireRole(user, 'admin')
        const payload = { title, description, venue, starts_at: new Date(starts).toISOString(), capacity }
        if (edit) await eventsApi.update(edit.id, payload)
        else await eventsApi.create(payload)
        setEditing(null)
        setNotice(edit ? 'Event updated.' : 'Event created.')
        await reload()
      } catch (err) { setError(errorMessage(err)) }
      finally { setBusy(false) }
    })
  }
  async function remove() {
    if (!deleting) return
    await mutation.current(async () => {
      setBusy(true); setError('')
      try {
        requireRole(user, 'admin')
        await eventsApi.remove(deleting.id)
        setDeleting(null); setNotice('Event deleted.')
        await reload()
      } catch (err) { setError(errorMessage(err)) }
      finally { setBusy(false) }
    })
  }
  if (user.role !== 'admin') return <RequestState loading={false} error="You do not have permission to manage events." retry={reload} />
  const listed = events.filter(event => `${event.title} ${event.venue}`.toLowerCase().includes(adminQuery.trim().toLowerCase())).sort((a, b) => a.starts - b.starts)
  const bookedSeats = events.reduce((total, event) => total + event.baseBooked, 0)
  return <main id="main-content" className={`${wide} space-y-7 pt-8 pb-14 sm:pt-12`}>
    <header className="flex flex-wrap items-end justify-between gap-5"><Heading title="Manage events" description="A clearer view of your campus calendar. Create, update, and make room for what’s next." label="Admin workspace" /><Button disabled={busy} onClick={() => { setError(''); setNotice(''); setEditing('new') }}><span aria-hidden="true" className="text-lg">+</span>Create event</Button></header>
    <dl className="grid grid-cols-3 gap-2 sm:gap-4"><SummaryCard label="Listed events" value={events.length} icon="calendar" note="In the current catalogue" /><SummaryCard label="Reserved seats" value={bookedSeats} icon="ticket" note="Across listed events" /><SummaryCard label="Seats available" value={events.reduce((total, event) => total + event.capacity - event.baseBooked, 0)} icon="spark" note="Across listed events" /></dl>
    {notice && <p role="status" className="flex items-center gap-2 rounded-xl border border-success/20 bg-success-soft p-4 text-sm text-success"><Icon name="check" className="size-4" />{notice}</p>}
    <section aria-labelledby="event-catalogue-heading" className={`${surface} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-edge p-5 sm:p-6"><div><h2 id="event-catalogue-heading" className={`${strong} text-lg tracking-[-.03em]`}>Event catalogue</h2><p className="mt-1 text-xs text-muted">{listed.length} {listed.length === 1 ? 'event' : 'events'} · Changes are saved through the event service.</p></div><label className="flex h-11 w-full items-center gap-2 rounded-xl border border-edge px-3 sm:w-[260px]"><Icon name="search" className="size-4 text-muted" /><input type="search" aria-label="Search managed events" placeholder="Search title or venue" value={adminQuery} onChange={event => setAdminQuery(event.target.value)} className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none!" /></label></div>
      {!listed.length && <div className="grid justify-items-center gap-3 px-5 py-14 text-center"><Icon name="calendar" className="mb-1 size-8 text-rust" /><p role="status" className={`${medium} text-base`}>{events.length ? 'No events match your search.' : 'No events yet. Create the first event.'}</p><p className="text-sm text-muted">{events.length ? 'Try a different title or venue.' : 'Your campus calendar starts here.'}</p>{adminQuery && <Button secondary onClick={() => setAdminQuery('')}>Clear search</Button>}</div>}
      <ul className="divide-y divide-rule">{listed.map(event => <li key={event.id} className="flex flex-wrap items-center gap-4 p-5 transition-colors hover:bg-track/40 sm:gap-5 sm:p-6">
        <div className="rounded-xl border border-edge bg-track p-2.5"><DateStamp event={event} compact /></div>
        <div className="min-w-0 flex-1 space-y-2"><p className={`${strong} wrap-break-word text-[18px] tracking-[-.03em]`}>{event.title}</p><p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted"><span className="inline-flex items-center gap-1.5"><Icon name="pin" className="size-3.5" />{event.venue}</span><span className="inline-flex items-center gap-1.5"><Icon name="clock" className="size-3.5" />{formatTime.format(event.starts)}</span></p><p className="text-[11px] text-muted">{event.baseBooked} reserved · {event.capacity} capacity</p></div>
        <div className="hidden min-w-[120px] space-y-2 lg:block"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] ${event.starts <= Date.now() ? 'bg-track text-muted' : event.capacity === event.baseBooked ? 'bg-peach text-rust' : 'bg-success-soft text-success'}`}>{event.starts <= Date.now() ? 'Past event' : event.capacity === event.baseBooked ? 'Sold out' : 'Open for booking'}</span><SeatsBar left={event.capacity - event.baseBooked} capacity={event.capacity} /></div>
        <div className="flex w-full justify-end gap-2 border-t border-rule pt-3 sm:w-auto sm:border-0 sm:pt-0"><Button secondary disabled={busy} onClick={() => { setError(''); setNotice(''); setEditing(event) }} aria-label={`Edit ${event.title}`}>Edit</Button><Button secondary disabled={busy || event.baseBooked > 0} title={event.baseBooked > 0 ? 'Events with bookings cannot be deleted' : undefined} onClick={() => { setError(''); setNotice(''); setDeleting(event) }} aria-label={`Delete ${event.title}`}>Delete</Button></div>
      </li>)}</ul>
      <p className="flex items-start gap-2 border-t border-edge bg-track/50 p-4 text-xs leading-relaxed text-muted sm:px-6"><Icon name="ticket" className="mt-0.5 size-4" />Events with reserved seats cannot be deleted. You can still edit their details.</p>
    </section>
    {editing && <Modal title={edit ? 'Edit event' : 'Create event'} onClose={() => { if (!busy) setEditing(null) }}>
      <form className="space-y-4" onSubmit={submit} aria-busy={busy}>
        <fieldset disabled={busy} className="space-y-4">
          <label className="block space-y-2 text-sm">Title<input name="title" defaultValue={edit?.title} minLength={3} maxLength={100} required className={inputStyle} /></label>
          <label className="block space-y-2 text-sm">Description<textarea name="description" defaultValue={edit?.description} maxLength={2000} required className={`${inputStyle} h-auto min-h-20 py-3`} /></label>
          <label className="block space-y-2 text-sm">Venue<input name="venue" defaultValue={edit?.venue} minLength={2} maxLength={100} required className={inputStyle} /></label>
          <label className="block space-y-2 text-sm">Start date and time<input name="starts" type="datetime-local" defaultValue={local} required className={inputStyle} /></label>
          <label className="block space-y-2 text-sm">Capacity<input name="capacity" type="number" defaultValue={edit?.capacity} min={Math.max(1, edit?.baseBooked || 0)} max={10000} step={1} required className={inputStyle} /></label>
        </fieldset>
        {error && <p className="text-sm text-rust" role="alert">{error}</p>}
        <Button type="submit" disabled={busy}>{busy ? 'Saving…' : edit ? 'Save changes' : 'Create event'}</Button>
      </form>
    </Modal>}
    {deleting && <Modal title="Delete this event?" onClose={() => { if (!busy) setDeleting(null) }}><p className="text-sm text-copy">{deleting.title} will be permanently removed.</p>{error && <p role="alert" className="text-sm text-rust">{error}</p>}<div className="flex gap-3"><Button secondary disabled={busy} onClick={() => setDeleting(null)}>Keep event</Button><Button disabled={busy} aria-busy={busy} onClick={remove}>{busy ? 'Deleting…' : 'Delete event'}</Button></div></Modal>}
  </main>
}

export default function App() {
  const [path, setPath] = useState(hashPath)
  const [events, setEvents] = useState<EventData[]>([])
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [user, setUser] = useState<User | null>(null)
  const [time, setTime] = useState(Date.now)
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const [past, setPast] = useState(false)
  const [modal, setModal] = useState<'account' | string | null>(null)
  const afterSignIn = useRef<string | null>(null)
  const booking = useRef(singleFlight())
  const [bookingBusy, setBookingBusy] = useState(false)
  const focusPage = useRef(false)

  const [eventsLoading, setEventsLoading] = useState(true)
  const [eventsError, setEventsError] = useState<string | null>(null)
  const [ticketError, setTicketError] = useState<string | null>(null)
  const [ticketLoading, setTicketLoading] = useState(false)
  const [ticketAttempt, setTicketAttempt] = useState(0)
  const [bookingError, setBookingError] = useState<string | null>(null)

  const loadEvents = useCallback(async () => {
    setEventsLoading(true)
    setEventsError(null)
    try {
      const items: EventItem[] = []
      let page = 1
      let total = 0
      do {
        const response = await eventsApi.list(page++, 100)
        if (!Array.isArray(response.items) || !Number.isInteger(response.total) || response.total < 0) throw new Error('The service returned an invalid event list. Please try again.')
        items.push(...response.items)
        total = response.total
        if (!response.items.length) break
      } while (items.length < total)
      setEvents(items.map(eventFromApi))
    } catch (err) {
      setEventsError(errorMessage(err))
    } finally { setEventsLoading(false) }
  }, [])

  useEffect(() => {
    const expire = () => { setUser(null); setTickets([]); setModal(null); location.hash = '/signin' }
    window.addEventListener('secureship:session-expired', expire)
    return () => window.removeEventListener('secureship:session-expired', expire)
  }, [])

  useEffect(() => {
    loadEvents()
  }, [loadEvents])

  useEffect(() => {
    if (!user || user.role !== 'student') return
    let active = true
    setTicketLoading(true)
    setTicketError(null)
    ticketsApi.mine().then(items => {
      if (!active) return
      if (!Array.isArray(items) || items.some(item => !item.ticket_code || !item.event_id || !item.qr)) throw new Error('The service returned incomplete ticket information. Please try again.')
      setTickets(
        items.map(t => ({
          code: t.ticket_code,
          eventId: t.event_id || '',
          email: user.email,
          name: user.name,
          qr: t.qr,
          cancelled: t.status === 'CANCELLED',
        })),
      )
    }).catch(err => { if (active) setTicketError(errorMessage(err)) }).finally(() => { if (active) setTicketLoading(false) })
    return () => { active = false }
  }, [user, ticketAttempt])

  useEffect(() => {
    function sync() { setPath(hashPath()); setModal(null); setBookingError(null); focusPage.current = true }
    window.addEventListener('hashchange', sync)
    const timer = window.setInterval(() => setTime(Date.now()), 15000)
    return () => { window.removeEventListener('hashchange', sync); window.clearInterval(timer) }
  }, [])
  useEffect(() => {
    if (!focusPage.current) return
    focusPage.current = false
    window.scrollTo(0, 0)
    const heading = document.querySelector<HTMLElement>('main h1')
    heading?.setAttribute('tabindex', '-1')
    heading?.focus({ preventScroll: true })
  }, [path])

  const go = (next: string) => { location.hash = next }
  function requestSignIn(next: string) { afterSignIn.current = next; go('/signin') }
  function signIn(nextUser: User) {
    setModal(null)
    setUser(nextUser)
    setPast(false)
    const next = afterSignIn.current
    afterSignIn.current = null
    go(next && (nextUser.role !== 'admin' || next !== '/tickets') ? next : nextUser.role === 'admin' ? '/admin' : '/events')
  }
  const mine = tickets.filter(ticket => ticket.email === user?.email)
  const left = (event: EventData) => Math.max(0, event.capacity - event.baseBooked)
  async function doBook(event: EventData) {
    if (!user) return requestSignIn(`/event/${event.id}`)
    if (user.role !== 'student' || !bookable(event, Date.now()) || left(event) === 0 || mine.some(ticket => ticket.eventId === event.id && !ticket.cancelled)) return
    await booking.current(async () => {
      setBookingBusy(true)
      setBookingError(null)
      try {
        requireRole(user, 'student')
        const res = await eventsApi.book(event.id)
        if (!res.ticket_code || !res.ticket_id || !res.qr) throw new Error('The booking response is incomplete. Check My tickets before trying again.')
        setTickets(previous => [...previous.filter(ticket => ticket.code !== res.ticket_code), { code: res.ticket_code, eventId: event.id, email: user.email, name: user.name, qr: res.qr }])
        // Keep the confirmed ticket even if the subsequent availability refresh fails.
        await loadEvents()
        setPast(false)
        go(`/booked/${encodeURIComponent(res.ticket_code)}`)
      } catch (err) { setBookingError(errorMessage(err)) }
      finally { setBookingBusy(false) }
    })
  }
  const [, page, rawId] = path.split('/')
  let id = rawId
  try { id = decodeURIComponent(rawId || '') } catch { /* Invalid route: show not found. */ }
  const [detail, setDetail] = useState<EventData | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState<string | null>(null)
  const [detailAttempt, setDetailAttempt] = useState(0)
  useEffect(() => {
    if (page !== 'event' || !id) return
    let active = true
    setDetail(null); setDetailLoading(true); setDetailError(null)
    eventsApi.get(id).then(item => { if (active) { const next = eventFromApi(item); setDetail(next); setEvents(previous => [...previous.filter(event => event.id !== next.id), next]) } }).catch(err => { if (active) setDetailError(errorMessage(err)) }).finally(() => { if (active) setDetailLoading(false) })
    return () => { active = false }
  }, [page, id, detailAttempt])
  const event = detail?.id === id ? detail : undefined
  const existing = mine.find(item => item.eventId === id && !item.cancelled)
  const booked = mine.find(item => item.code === id && !item.cancelled)
  const bookedEvent = events.find(item => item.id === booked?.eventId)
  const selectedTicket = mine.find(item => item.code === modal)
  const selectedEvent = events.find(item => item.id === selectedTicket?.eventId)
  function closeModal() { setModal(null); }
  const requiresSignIn = !user && (page === 'tickets' || page === 'booked' || page === 'admin')
  if (requiresSignIn || page === 'signin' || page === 'register') return <Auth mode={page === 'register' ? 'register' : 'signin'} signIn={nextUser => { if (requiresSignIn) afterSignIn.current = path; signIn(nextUser) }} needsLogin={requiresSignIn || Boolean(afterSignIn.current)} />

  return <div className="flex min-h-dvh flex-col">
    <a href="#main-content" onClick={event => { event.preventDefault(); const main = document.getElementById('main-content'); main?.setAttribute('tabindex', '-1'); main?.focus(); main?.scrollIntoView() }} className="skip-link">Skip to content</a>
    <Nav path={path} user={user} onAccount={() => setModal('account')} requestSignIn={requestSignIn} />
    {((page === 'events' || page === 'admin') && (eventsLoading || eventsError)) ? <RequestState loading={eventsLoading} error={eventsError} retry={loadEvents} />
      : page === 'event' && id && (detailLoading || detailError || !event) ? <RequestState loading={detailLoading || (!detailError && !event)} error={detailError} retry={() => setDetailAttempt(value => value + 1)} />
      : page === 'tickets' && (ticketLoading || ticketError) ? <RequestState loading={ticketLoading} error={ticketError} retry={() => setTicketAttempt(value => value + 1)} />
      : page === 'events' ? <Events events={events} left={left} time={time} filter={filter} setFilter={setFilter} query={query} setQuery={setQuery} />
      : page === 'event' && event ? <EventDetail event={event} user={user} ticket={existing} time={time} seats={left(event)} doBook={() => doBook(event)} busy={bookingBusy} error={bookingError} goToTicket={() => existing && setModal(existing.code)} />
      : page === 'booked' && booked && bookedEvent ? <Booked ticket={booked} event={bookedEvent} go={go} />
      : page === 'tickets' ? <MyTickets tickets={mine} events={events} time={time} show={setModal} selected={past} select={setPast} />
      : page === 'status' ? <Status />
      : page === 'admin' && user?.role === 'admin' ? <AdminEvents events={events} user={user} reload={loadEvents} />
      : <main id="main-content" className={`${narrow} space-y-5 py-12`}><Heading title={page === 'admin' ? 'Access restricted' : page === 'booked' ? 'Ticket not found' : page === 'event' ? 'Event not found' : 'Page not found'} description={page === 'admin' ? 'You do not have permission to manage events.' : page === 'booked' ? 'This ticket could not be found in your account.' : page === 'event' ? 'This event could not be found.' : 'This page does not exist. Check the link or go back to the events.'} /><Button secondary onClick={() => go('/events')}>Back to events</Button></main>}
    <PageFooter />
    {modal === 'account' && user && <Modal title="Your account" onClose={closeModal}>
      <div className="space-y-1"><p className={`${medium} text-[17px]`}>{user.name}</p><p className="wrap-break-word text-sm text-muted">{user.email} · {user.role === 'admin' ? 'Administrator' : 'Student'}</p></div>
      <p className="text-sm leading-relaxed text-copy">Sign in again after reloading this page.</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => { clearToken(); setTickets([]); setUser(null); closeModal(); go('/signin') }}>Sign out</Button>
      </div>
    </Modal>}
    {selectedTicket && selectedEvent && <Modal title="Your ticket" onClose={closeModal}>
      <TicketPass key={selectedTicket.code} ticket={selectedTicket} event={selectedEvent} />
      <p className="text-sm text-muted">Ticket cancellation is not available yet.</p>
    </Modal>}
  </div>
}
