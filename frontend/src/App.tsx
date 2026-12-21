import { useCallback, useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from 'react'
import { toDataURL } from 'qrcode'
import { ApiError, authApi, checkServiceHealth, clearToken, eventsApi, setToken, ticketsApi } from '@/lib/api'
import { useDelayedLoading } from '@/lib/useDelayedLoading'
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
const surface = 'rounded-[14px] border border-edge bg-white shadow-[0_2px_0_#00000008]'
const strong = 'font-semibold-face font-semibold'
const medium = 'font-medium-face font-medium'
const mono = 'font-mono-medium font-medium'
const inputStyle = 'h-[50px] w-full rounded-lg border border-edge bg-white px-3.5 text-[15px] placeholder:text-muted aria-invalid:border-rust'

const kinds = ['Talk', 'Workshop', 'Hackathon', 'Meetup', 'Panel'] as const
type EventKind = typeof kinds[number]
type EventData = { id: string; title: string; kind: EventKind; venue: string; starts: number; minutes?: number; capacity: number; baseBooked: number; description: string; extras?: string[] }
type User = { email: string; name: string; role: 'student' | 'admin' }
type Account = User & { verifier: string }
type Ticket = { code: string; eventId: string; email: string; name: string; cancelled?: boolean }

const demo: User = { email: 'demo@example.com', name: 'Dumidu', role: 'student' }
const sample: User = { email: 'sample@example.com', name: 'Dumidu', role: 'student' }
const admin: User = { email: 'admin@example.com', name: 'Event Admin', role: 'admin' }
const demoPassword = 'SecureShip1'
const now = new Date()
const year = now.getFullYear() + (now >= new Date(now.getFullYear(), 11, 18, 18, 30) ? 1 : 0)
const seeds: EventData[] = [
  { id: 'cloud-native-night', title: 'Cloud Native Night', kind: 'Talk', venue: 'Hall A', starts: +new Date(year, 11, 18, 18, 30), minutes: 150, capacity: 120, baseBooked: 77, description: 'An evening of short talks on containers, CI/CD and keeping services alive when things break.', extras: ['Three 15-minute talks', 'A live demo of a self-healing service'] },
  { id: 'docker-in-one-afternoon', title: 'Docker in One Afternoon', kind: 'Workshop', venue: 'Lab 3', starts: +new Date(year, 11, 20, 14), capacity: 40, baseBooked: 31, description: 'A hands-on workshop covering container images, local development and everyday Docker workflows.', extras: ['Guided exercises', 'Time for questions'] },
  { id: 'hackathon-kickoff', title: 'Hackathon Kickoff', kind: 'Hackathon', venue: 'Main Hall', starts: +new Date(year + 1, 0, 8, 9), capacity: 100, baseBooked: 98, description: 'Meet other participants, form teams and get the brief for the campus hackathon.', extras: ['Team introductions', 'The full challenge briefing'] },
  { id: 'frontend-friday', title: 'Frontend Friday', kind: 'Talk', venue: 'Hall B', starts: +new Date(year + 1, 0, 10, 17), capacity: 80, baseBooked: 16, description: 'An evening of practical talks on building better web interfaces.' },
  { id: 'security-meetup', title: 'Security Meetup: Shift Left', kind: 'Meetup', venue: 'Auditorium', starts: +new Date(year + 1, 0, 15, 18), capacity: 60, baseBooked: 60, description: 'A campus meetup on defensive habits and building security checks into development.' },
  { id: 'devops-career-panel', title: 'DevOps Career Panel', kind: 'Panel', venue: 'Hall A', starts: +new Date(year + 1, 0, 22, 16), capacity: 150, baseBooked: 60, description: 'Hear how practitioners got started and what a day in DevOps looks like.' },
  { id: 'campus-tech-social', title: 'Campus Tech Social', kind: 'Meetup', venue: 'Hall B', starts: +new Date(now.getFullYear(), now.getMonth(), now.getDate() - 14, 17), capacity: 80, baseBooked: 39, description: 'Meet the campus tech community.' },
]
const sampleTickets: Ticket[] = [
  ['cloud-native-night', 'TKT-7F3A-0042'], ['docker-in-one-afternoon', 'TKT-91C2-0017'],
  ['hackathon-kickoff', 'TKT-0B7D-0100'], ['campus-tech-social', 'TKT-8B12-0039'],
].map(([eventId, code]) => ({ eventId, code, email: sample.email, name: sample.name }))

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
  return failed ? <span aria-hidden="true" title="Image unavailable" className={`inline-grid shrink-0 place-items-center rounded border border-edge text-muted ${className}`} style={{ width, height }}>{height >= 14 ? '·' : null}</span>
    : <img alt="" src={`${assetPathPrefix}/${file}`} width={width} height={height} onError={() => setFailed(true)} className={`shrink-0 grayscale ${className}`} />
}

function Button({ secondary, className = '', children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { secondary?: boolean }) {
  return <button type="button" {...props} className={`inline-flex min-h-[46px] items-center justify-center gap-2 rounded-lg px-[22px] text-[15px] ${medium} transition-colors disabled:cursor-not-allowed disabled:bg-track disabled:text-muted ${secondary ? 'border border-edge hover:bg-track' : 'bg-ink text-white hover:bg-[#2c2c2c]'} ${className}`}>{children}</button>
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
    <div className={`h-full ${left === 0 ? 'bg-accent' : tall ? 'bg-paper' : 'bg-ink'} [mask-image:repeating-linear-gradient(90deg,#000_0px,#000_10px,transparent_10px,transparent_12px)]`} style={{ width: `${100 * (1 - left / capacity)}%` }} />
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

async function verifier(email: string, password: string) {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${email}:${password}`))
  return Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('')
}

function Auth({ mode, signIn, accounts, addAccount, needsLogin }: { mode: 'signin' | 'register'; signIn: (user: User) => void; accounts: Account[]; addAccount: (account: Account) => void; needsLogin: boolean }) {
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
    const preset = [demo, sample, admin].find(user => user.email === normalized)
    const account = accounts.find(user => user.email === normalized)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || normalized.length > 254) messages.email = 'Enter a valid email address.'
    if (register && (name.trim().length < 2 || name.trim().length > 60)) messages.name = 'Enter a name between 2 and 60 characters.'
    if (register && (password.length < 8 || password.length > 72 || !/[a-z]/i.test(password) || !/\d/.test(password))) messages.password = 'Use 8–72 characters with at least one letter and one number.'
    if (!register && !password) messages.password = 'Enter your password.'
    if (register && (preset || account)) messages.email = 'An account with this email already exists.'
    setErrors(messages)
    setNotice('')
    if (Object.keys(messages).length) return
    setBusy(true)
    try {
      if (register) {
        try {
          await authApi.register({ name: name.trim(), email: normalized, password })
          setNotice('Account created. You can now sign in.')
          location.hash = '/signin'
        } catch (err) {
          if (err instanceof ApiError) {
            setErrors(err.field ? { [err.field]: err.message } : { form: err.message })
          } else {
            addAccount({ name: name.trim(), email: normalized, role: 'student', verifier: await verifier(normalized, password) })
            setNotice('Sample account created. You can now sign in.')
            location.hash = '/signin'
          }
        }
      } else {
        try {
          const res = await authApi.login({ email: normalized, password })
          const token = res.token || res.access_token
          if (token) setToken(token)
          const profile = res.user ?? (await authApi.me())
          signIn({ email: profile.email, name: profile.name, role: profile.role })
        } catch (err) {
          if (err instanceof ApiError) {
            setErrors({ form: err.message })
            setPassword('')
          } else if (preset && password === demoPassword) {
            signIn(preset)
          } else if (account && account.verifier === await verifier(normalized, password)) {
            signIn({ email: account.email, name: account.name, role: account.role })
          } else {
            setErrors({ form: 'Email or password is incorrect.' })
            setPassword('')
          }
        }
      }
    } catch {
      setErrors({ form: 'Something went wrong. Please try again.' })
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

  return <main className="grid min-h-dvh lg:grid-cols-[44fr_56fr]">
    <section className="grid min-h-[660px] grid-rows-[auto_1fr_auto] gap-8 px-6 py-7 sm:px-12 lg:min-h-dvh lg:py-9 lg:pl-[clamp(48px,6.5vw,104px)] lg:pr-12">
      <Logo />
      <form onSubmit={submit} noValidate className="my-auto flex w-full max-w-[448px] flex-col gap-5 max-lg:mx-auto">
        <div className="mb-2 space-y-3 border-b border-edge pb-5">
          <IndexLabel>Event access</IndexLabel>
          <h1 className={`${strong} text-[clamp(48px,6vw,84px)] leading-[.98] tracking-[-.075em]`}>{register ? 'Create an account' : 'Sign in'}<span aria-hidden="true" className="text-rust">.</span></h1>
          <p className="text-[15px] text-muted">{register ? 'Create a sample account to start booking.' : needsLogin ? 'Sign in to continue.' : 'Book seats for upcoming events.'}</p>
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
          <button className={`${medium} inline-flex min-h-11 items-center gap-2 text-ink hover:underline`} onClick={() => signIn(demo)}>Try the demo <Arrow className="text-rust" /></button>
          <a className="inline-flex min-h-11 items-center hover:underline" href="#/events">Browse as guest</a>
        </div>
        <p className="flex items-center gap-2"><Asset name="lock" />Browser demo. Use sample details only.</p>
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
                <div aria-hidden="true" className="flex h-8 items-stretch gap-[2px]">{[2,4,1,3,2,1,4,2,3,1,2,4,1,3,2,1,4,2,1,3,1,2].map((width, i) => <i key={i} style={{ width }} className="bg-ink" />)}</div>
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
      <p className="text-sm leading-relaxed text-copy">This demo doesn’t send password reset emails. You can create another sample account or use the demo sign-in.</p>
      <Button onClick={() => signIn(demo)}>Try the demo</Button>
    </Modal>}
  </main>
}

function Nav({ path, user, onAccount, requestSignIn }: { path: string; user: User | null; onAccount: () => void; requestSignIn: (path: string) => void }) {
  const items = [['/events', 'Events'], ['/tickets', 'My tickets'], ['/status', 'Status'], ...(user?.role === 'admin' ? [['/admin', 'Manage events']] : [])]
  return <header className="border-b border-edge bg-paper">
    <div className={`${wide} flex min-h-[72px] flex-wrap items-center gap-x-3 sm:gap-x-9`}>
      <Logo />
      <nav aria-label="Main navigation" className="order-last flex w-full flex-wrap items-center gap-1 pb-1 sm:order-0 sm:w-auto sm:flex-1 sm:pb-0">
        {items.map(([href, text]) => {
          const active = href === path || (href === '/events' && /^\/(event|booked)\//.test(path))
          return <a key={href} href={`#${href}`} onClick={event => { if (!user && href === '/tickets') { event.preventDefault(); requestSignIn(href) } }} aria-current={active ? 'page' : undefined} className={`inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm ${active ? `${medium} bg-ink text-paper` : 'text-copy hover:bg-track'}`}>{active && <span aria-hidden="true" className="size-1.5 bg-accent" />}{text}</a>
        })}
      </nav>
      {user ? <button onClick={onAccount} aria-label={`Account: ${user.name}`} aria-haspopup="dialog" className="ml-auto grid size-11 place-items-center rounded-full"><span className={`grid size-[34px] place-items-center rounded-full bg-ink text-[13px] text-paper ${strong}`}>{user.name.slice(0, 1).toUpperCase()}</span></button>
        : <a href="#/signin" className={`${medium} ml-auto inline-flex min-h-11 items-center rounded-lg px-3 text-sm hover:bg-track`}>Sign in</a>}
    </div>
  </header>
}

function Events({ events, left, time, filter, setFilter, query, setQuery }: { events: EventData[]; left: (event: EventData) => number; time: number; filter: string; setFilter: (filter: string) => void; query: string; setQuery: (query: string) => void }) {
  const upcoming = events.filter(event => bookable(event, time)).sort((a, b) => a.starts - b.starts)
  const week = new Date(time)
  week.setHours(0, 0, 0, 0)
  week.setDate(week.getDate() + 7 - ((week.getDay() + 6) % 7))
  const results = upcoming.filter(event => {
    const matches = `${event.title} ${event.venue} ${event.kind}`.toLowerCase().includes(query.trim().toLowerCase())
    return matches && (filter === 'All' || (filter === 'This week' && event.starts < +week) || (filter === 'Workshops' && event.kind === 'Workshop') || (filter === 'Talks' && event.kind === 'Talk'))
  })
  return <main className={`${wide} flex flex-col gap-6 pt-6 pb-14 sm:pt-8`}>
    <header className="relative isolate overflow-hidden rounded-[16px] bg-ink px-5 py-7 text-paper sm:px-9 sm:py-9">
      <SignalArtwork mode="grid" className="absolute top-1/2 right-[-11%] -z-20 w-[min(100%,630px)] -translate-y-1/2 opacity-80" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-ink from-20% via-ink/85 via-50% to-transparent" />
      <div className="flex flex-wrap items-center justify-between gap-2"><IndexLabel dark>Campus calendar</IndexLabel><span className="font-mono text-xs tracking-[.14em] text-silver">01 / EVENTS</span></div>
      <div className="mt-6 space-y-3 sm:mt-8">
        <h1 className={`${strong} max-w-[13ch] text-[clamp(42px,7.3vw,96px)] leading-[.93] tracking-[-.075em]`}>Upcoming events<span aria-hidden="true" className="text-accent">.</span></h1>
        <p className="text-base text-silver">Pick an event and book your seat.</p>
      </div>
    </header>
    <div className="flex flex-col gap-3 border-b border-edge pb-3 sm:flex-row sm:items-center sm:justify-between">
      <div aria-label="Filter events" role="group" className="flex flex-wrap gap-x-1.5">
        {['All', 'This week', 'Workshops', 'Talks'].map(item => <button key={item} onClick={() => setFilter(item)} aria-pressed={item === filter} className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm ${medium} ${item === filter ? 'border-ink bg-ink text-white' : 'border-edge bg-white text-copy hover:bg-track'}`}>{item}</button>)}
      </div>
      <label className="flex h-11 w-full items-center gap-2 rounded-lg border border-edge bg-white px-3 focus-within:outline-2 focus-within:outline-offset-2 sm:w-[260px]"><Asset name="search" /><input aria-label="Search events" type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search events" className="h-full min-w-0 flex-1 text-sm outline-none! placeholder:text-muted" /></label>
    </div>
    {results.length ? <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {results.map(event => {
        const seats = left(event)
        const mode = event.kind === 'Talk' || event.kind === 'Panel' ? 'orbit' : event.kind === 'Workshop' ? 'wave' : 'grid'
        return <a key={event.id} href={`#/event/${event.id}`} className={`${surface} group relative flex flex-col overflow-hidden transition-[border-color,box-shadow] hover:border-ink hover:shadow-[0_5px_0_#00000018]`}>
          <div className="relative isolate flex min-h-[92px] items-start justify-between gap-3 overflow-hidden border-b border-edge bg-track px-5 py-4">
            <SignalArtwork light mode={mode} className="absolute top-1/2 right-[-11%] -z-10 w-[82%] -translate-y-1/2 opacity-75 motion-safe:transition-transform motion-safe:group-hover:scale-110" />
            <DateStamp event={event} /><Chip>{event.kind}</Chip>
          </div>
          <div className="flex grow flex-col gap-4 px-5 py-4">
            <div className="flex grow items-start justify-between gap-3">
              <div className="min-w-0 space-y-1"><h2 className={`${strong} wrap-break-word text-[22px] leading-tight tracking-[-.045em] ${seats === 0 ? 'text-muted' : ''}`}>{event.title}</h2><p className="text-sm text-muted">{event.venue} · {formatTime.format(event.starts)}</p></div>
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded border border-edge text-copy transition-colors group-hover:border-ink group-hover:bg-ink group-hover:text-paper"><Arrow className="-rotate-45" /></span>
            </div>
            <div className="space-y-2"><SeatsBar left={seats} capacity={event.capacity} /><p className={`flex items-center gap-2 text-sm ${seats === 1 ? `${medium} text-ink` : 'text-muted'}`}>{seats === 1 && <span aria-hidden="true" className="size-1.5 rotate-45 bg-ink" />}{seats === 0 ? 'Sold out' : seats === 1 ? 'Last seat' : `${seats} of ${event.capacity} seats left`}</p></div>
          </div>
        </a>
      })}
    </div> : <div className={`${surface} p-7`}><p role="status" className={`${medium} text-[15px]`}>{upcoming.length ? 'No events match your search.' : 'No upcoming events yet.'}</p>{upcoming.length > 0 && <Button secondary className="mt-3" onClick={() => { setQuery(''); setFilter('All') }}>Clear filters</Button>}</div>}
  </main>
}

function EventDetail({ event, user, ticket, seats, time, doBook, goToTicket }: { event: EventData; user: User | null; ticket?: Ticket; seats: number; time: number; doBook: () => void; goToTicket: () => void }) {
  const closed = !bookable(event, time)
  return <main className={`${wide} pb-14 pt-5 sm:pt-6`}>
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
        <dl className="grid grid-cols-3 gap-2 border-y border-rule py-5">
          {[['DATE', formatDate.format(event.starts)], ['TIME', detailsTime(event)], ['VENUE', event.venue]].map(([label, value]) => <div key={label} className="min-w-0 space-y-1.5 border-l border-edge pl-3"><dt className="font-mono text-sm tracking-[.88px] text-muted">{label}</dt><dd className={`${medium} wrap-break-word text-sm sm:text-[17px]`}>{value}</dd></div>)}
        </dl>
        <div className="space-y-3.5"><h2 className={`${strong} text-[15px]`}>What you get</h2>
          <ul className="space-y-3.5">{[...(event.extras || ['Admission to the event']), 'A ticket with a QR code for entry'].map(item => <li key={item} className="flex items-center gap-3 text-[15px] text-copy"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-peach"><Asset name="check" /></span>{item}</li>)}</ul>
        </div>
      </section>
      <aside className="flex flex-col gap-5 rounded-[14px] bg-ink p-6 text-paper sm:p-7">
        <IndexLabel dark>Seat availability</IndexLabel>
        <div className="space-y-1"><div className="flex flex-wrap items-baseline gap-2"><strong className={`${mono} text-[clamp(48px,6vw,76px)] leading-none tracking-[-.08em]`}>{seats}</strong><span className="text-[15px] text-silver">of {event.capacity} seats left</span></div></div>
        <SeatsBar left={seats} capacity={event.capacity} tall />
        <div className="flex justify-between border-t border-white/20 pt-4 text-[15px]"><span>1 ticket</span><strong className={strong}>Free</strong></div>
        {ticket ? <Button className="justify-between bg-paper! text-ink!" onClick={goToTicket}>View my ticket<Arrow /></Button> : <Button className="justify-between bg-paper! text-ink! hover:bg-peach! disabled:bg-track!" onClick={doBook} disabled={closed || seats === 0 || user?.role === 'admin'}>{closed ? 'Booking closed' : seats === 0 ? 'Sold out' : user?.role === 'admin' ? 'Student booking only' : user ? 'Book my seat' : 'Sign in to book'}<Arrow /></Button>}
        <p className="text-sm leading-relaxed text-silver">{ticket ? 'You already have a ticket for this event.' : closed ? 'Booking for this event has closed.' : seats === 0 ? 'Sorry, this event is sold out.' : 'Your seat is saved the moment you book. If someone takes the last one first, we tell you right away.'}</p>
      </aside>
    </div>
  </main>
}

function TicketPass({ ticket, event }: { ticket: Ticket; event: EventData }) {
  const [qr, setQr] = useState('')
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    toDataURL(ticket.code, { width: 352, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0b0b0b', light: '#ffffff' } }).then(source => { if (active) setQr(source) }, () => { if (active) setError(true) })
    return () => { active = false }
  }, [ticket.code])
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
  return <main className="mx-auto flex w-[calc(100%-32px)] max-w-[520px] flex-col items-center gap-5 pt-8 pb-14 text-center">
    <div className="grid size-[52px] place-items-center rounded-xl border border-rust/25 bg-peach"><Asset name="success" /></div>
    <div className="space-y-2"><h1 className={`${strong} text-[clamp(46px,7vw,72px)] leading-none tracking-[-.07em]`}>You're in<span className="text-rust">.</span></h1><p className="text-muted">Show this QR code at the door.</p></div>
    <TicketPass ticket={ticket} event={event} />
    <div className="flex flex-wrap justify-center gap-3"><Button onClick={() => go('/tickets')}>View my tickets</Button><Button secondary onClick={() => go('/events')}>Back to events</Button></div>
  </main>
}

function MyTickets({ tickets, events, time, show, selected, select }: { tickets: Ticket[]; events: EventData[]; time: number; show: (code: string) => void; selected: boolean; select: (past: boolean) => void }) {
  const rows = tickets.flatMap(ticket => { const event = events.find(item => item.id === ticket.eventId); return event ? [{ ticket, event }] : [] }).sort((a, b) => a.event.starts - b.event.starts)
  const past = rows.filter(({ event, ticket }) => ticket.cancelled || !bookable(event, time)).reverse()
  const upcoming = rows.filter(({ event, ticket }) => !ticket.cancelled && bookable(event, time))
  const visible = selected ? past : upcoming
  return <main className={`${narrow} space-y-6 pt-8 pb-14 sm:pt-12`}>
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

type Check = { key: string; label: string; description: string; endpoint: string | null }
const checks: Check[] = [
  { key: 'gateway', label: 'Gateway', description: 'HTTPS, routing and limits', endpoint: '/nginx-health' },
  { key: 'website', label: 'Website', description: 'The pages you see', endpoint: '/' },
  { key: 'auth', label: 'Sign-in', description: 'Accounts and login', endpoint: '/api/auth/health' },
  { key: 'event1', label: 'Booking · replica 1', description: 'Events, seats and tickets', endpoint: '/api/health/event-1' },
  { key: 'event2', label: 'Booking · replica 2', description: 'Events, seats and tickets', endpoint: '/api/health/event-2' },
  { key: 'database', label: 'Database', description: 'No live check yet', endpoint: null },
  { key: 'cache', label: 'Cache', description: 'No live check yet', endpoint: null },
]
const stateText: Record<ServiceHealth['status'], string> = { up: 'Working', degraded: 'Slow', down: 'Down' }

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
      const results = await Promise.all(live.map(c => checkServiceHealth(c.label, c.endpoint)))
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

  return <main className="mx-auto w-[calc(100%-32px)] max-w-[896px] space-y-7 pt-8 pb-16 sm:w-[calc(100%-64px)] sm:pt-12">
    <header className="relative isolate space-y-5 overflow-hidden rounded-[14px] bg-ink p-6 text-paper sm:p-8">
      <SignalArtwork mode="wave" className="absolute top-1/2 right-[-12%] -z-20 w-[min(100%,660px)] -translate-y-1/2 opacity-90" />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-ink from-20% via-ink/80 to-transparent" />
      <IndexLabel dark>Service status</IndexLabel>
      <div className="flex items-center gap-3"><div className="grid size-10 shrink-0 place-items-center rounded border border-white/30"><Asset name="status" /></div><h1 aria-live="polite" className={`${strong} text-[clamp(34px,6.5vw,64px)] leading-none tracking-[-.065em]`}>{headline}</h1></div>
      <p className="font-mono text-sm text-silver">{statusSubtitle}</p>
    </header>
    <dl className="grid gap-3 sm:grid-cols-3">{stats.map(([label, value], index) => <div key={label} className={`${surface} space-y-3 p-5`}><div aria-hidden="true" className="flex items-center justify-between border-b border-edge pb-2 font-mono text-xs text-rust"><span>0{index + 1}</span><span>+</span></div><dt className="text-sm text-muted">{label}</dt><dd className={`${mono} text-[clamp(23px,3.4vw,38px)] tracking-[-.07em]`}>{value}</dd></div>)}</dl>
    <section className={surface} aria-labelledby="services-heading">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-[18px] sm:px-6"><h2 id="services-heading" className={`${strong} text-[15px]`}>Services</h2><div className="flex gap-4 text-xs text-muted">{[['Working', 'bg-ink'], ['Slow or down', restartTone], ['Not checked', 'bg-track']].map(([label, color]) => <span key={label} className="inline-flex items-center gap-1.5"><span className={`size-2.5 rounded-[2px] ${color}`} />{label}</span>)}</div></div>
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

function AdminEvents({ events, tickets, save, remove }: { events: EventData[]; tickets: Ticket[]; save: (event: EventData) => void; remove: (id: string) => void }) {
  const [editing, setEditing] = useState<EventData | 'new' | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [verification, setVerification] = useState('')
  const [deleting, setDeleting] = useState<EventData | null>(null)
  const edit = editing === 'new' ? null : editing
  const local = edit ? new Date(edit.starts - new Date(edit.starts).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ''
  function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    const data = new FormData(formEvent.currentTarget)
    const title = String(data.get('title')).trim(), venue = String(data.get('venue')).trim()
    const starts = +new Date(String(data.get('starts'))), capacity = Number(data.get('capacity'))
    const booked = edit ? edit.baseBooked + tickets.filter(ticket => ticket.eventId === edit.id && !ticket.cancelled).length : 0
    if (title.length < 3 || venue.length < 2) return setError('Enter a title of at least 3 characters and a venue of at least 2.')
    if (!Number.isFinite(starts) || starts <= Date.now()) return setError('Choose a start date and time in the future.')
    if (capacity < booked) return setError(`Capacity cannot be lower than the ${booked} seats already booked.`)
    save({ ...edit, id: edit?.id || crypto.randomUUID(), title, venue, starts, capacity, baseBooked: edit?.baseBooked || 0, description: String(data.get('description')).trim(), kind: String(data.get('kind')) as EventKind })
    setEditing(null)
    setNotice(edit ? 'Event updated.' : 'Event created.')
  }
  return <main className={`${narrow} space-y-6 pt-8 pb-14 sm:pt-12`}>
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-edge pb-6"><Heading title="Manage events" description="Create and edit events in this demo session." label="Admin workspace" /><Button onClick={() => { setError(''); setEditing('new') }}>Create event <Arrow /></Button></div>
    {notice && <p role="status" className="rounded-lg bg-track p-3 text-sm">{notice}</p>}
    <ul className="space-y-3">{events.slice().sort((a, b) => a.starts - b.starts).map(event => {
      const hasBookings = event.baseBooked > 0 || tickets.some(ticket => ticket.eventId === event.id)
      return <li key={event.id} className={`${surface} flex flex-wrap items-center justify-between gap-3 p-4`}><div><p className={`${strong} text-[17px]`}>{event.title}</p><p className="text-sm text-muted">{formatDate.format(event.starts)} · {event.venue}</p></div><div className="flex gap-2"><Button secondary onClick={() => { setError(''); setEditing(event) }} aria-label={`Edit ${event.title}`}>Edit</Button><Button secondary disabled={hasBookings} title={hasBookings ? 'Events with bookings cannot be deleted' : undefined} onClick={() => setDeleting(event)} aria-label={`Delete ${event.title}`}>Delete</Button></div></li>
    })}</ul>
    <section className={`${surface} space-y-3 p-5`}><h2 className={`${strong} text-[19px]`}>Verify a ticket</h2>
      <form className="flex flex-wrap items-end gap-3" onSubmit={formEvent => { formEvent.preventDefault(); const code = String(new FormData(formEvent.currentTarget).get('code')).trim().toUpperCase(); const match = tickets.find(ticket => ticket.code === code && !ticket.cancelled); setVerification(match ? `Valid demo ticket: ${match.name} · ${events.find(event => event.id === match.eventId)?.title}` : 'No active demo ticket matches this code.') }}>
        <label className={`min-w-0 flex-1 space-y-2 text-sm ${medium}`}>Ticket ID<input name="code" className={inputStyle} required /></label><Button type="submit">Verify</Button>
      </form>{verification && <p role="status" className="text-sm text-copy">{verification}</p>}
    </section>
    {editing && <Modal title={edit ? 'Edit event' : 'Create event'} onClose={() => setEditing(null)}>
      <form className="space-y-4" onSubmit={submit}>
        <label className="block space-y-2 text-sm">Title<input name="title" defaultValue={edit?.title} minLength={3} maxLength={100} required className={inputStyle} /></label>
        <label className="block space-y-2 text-sm">Description<textarea name="description" defaultValue={edit?.description} maxLength={2000} className={`${inputStyle} h-auto min-h-20 py-3`} /></label>
        <label className="block space-y-2 text-sm">Event type<select name="kind" defaultValue={edit?.kind || 'Talk'} className={inputStyle}>{kinds.map(kind => <option key={kind}>{kind}</option>)}</select></label>
        <label className="block space-y-2 text-sm">Venue<input name="venue" defaultValue={edit?.venue} minLength={2} maxLength={100} required className={inputStyle} /></label>
        <label className="block space-y-2 text-sm">Start date and time<input name="starts" type="datetime-local" defaultValue={local} required className={inputStyle} /></label>
        <label className="block space-y-2 text-sm">Capacity<input name="capacity" type="number" defaultValue={edit?.capacity} min={1} max={10000} required className={inputStyle} /></label>
        {error && <p className="text-sm text-rust" role="alert">{error}</p>}
        <Button type="submit">{edit ? 'Save changes' : 'Create event'}</Button>
      </form>
    </Modal>}
    {deleting && <Modal title="Delete this event?" onClose={() => setDeleting(null)}><p className="text-sm text-copy">{deleting.title} will be removed from the demo catalogue.</p><Button onClick={() => { remove(deleting.id); setDeleting(null); setNotice('Event deleted.') }}>Delete event</Button></Modal>}
  </main>
}

export default function App() {
  const [path, setPath] = useState(hashPath)
  const [events, setEvents] = useState(seeds)
  const [tickets, setTickets] = useState(sampleTickets)
  const [accounts, setAccounts] = useState<Account[]>([])
  const [user, setUser] = useState<User | null>(null)
  const [time, setTime] = useState(Date.now)
  const [filter, setFilter] = useState('All')
  const [query, setQuery] = useState('')
  const [past, setPast] = useState(false)
  const [modal, setModal] = useState<'account' | string | null>(null)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const afterSignIn = useRef<string | null>(null)
  const booking = useRef(false)
  const focusPage = useRef(false)

  const [eventsLoading, setEventsLoading] = useState(false)
  const showEventsLoader = useDelayedLoading(eventsLoading)
  const [bookingError, setBookingError] = useState<string | null>(null)

  const loadEvents = useCallback(async () => {
    setEventsLoading(true)
    try {
      const res = await eventsApi.list(1, 20)
      if (res?.items) {
        setEvents(
          res.items.map((item: EventItem) => ({
            id: item.id,
            title: item.title,
            kind: 'Talk' as EventKind,
            venue: item.venue,
            starts: +new Date(item.starts_at),
            capacity: item.capacity,
            baseBooked: Math.max(0, item.capacity - item.seats_left),
            description: item.description,
          })),
        )
      }
    } catch {
      // Keep local seed data when backend is unreachable (e.g. standalone Figma preview)
    } finally {
      setEventsLoading(false)
    }
  }, [])

  useEffect(() => {
    loadEvents()
  }, [loadEvents])

  useEffect(() => {
    if (!user || user.role !== 'student') return
    let active = true
    ticketsApi.mine().then(items => {
      if (!active || !Array.isArray(items)) return
      setTickets(
        items.map(t => ({
          code: t.ticket_code,
          eventId: t.event_id || '',
          email: user.email,
          name: user.name,
          cancelled: t.status === 'CANCELLED',
        })),
      )
    }).catch(() => {
      // Keep local tickets when backend is unreachable
    })
    return () => { active = false }
  }, [user])

  useEffect(() => {
    function sync() { setPath(hashPath()); setModal(null); setConfirmCancel(false); setBookingError(null); focusPage.current = true }
    window.addEventListener('hashchange', sync)
    const timer = window.setInterval(() => setTime(Date.now()), 15000)
    return () => { window.removeEventListener('hashchange', sync); window.clearInterval(timer) }
  }, [])
  useEffect(() => {
    booking.current = false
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
    go(next && (nextUser.role !== 'admin' || next !== '/tickets') ? next : nextUser.role === 'admin' ? '/admin' : nextUser.email === sample.email ? '/tickets' : '/events')
  }
  const mine = tickets.filter(ticket => ticket.email === user?.email)
  const left = (event: EventData) => Math.max(0, event.capacity - event.baseBooked - tickets.filter(ticket => !ticket.cancelled && ticket.eventId === event.id).length)
  async function doBook(event: EventData) {
    if (!user) return requestSignIn(`/event/${event.id}`)
    if (booking.current || user.role !== 'student' || !bookable(event, Date.now()) || left(event) === 0 || mine.some(ticket => ticket.eventId === event.id && !ticket.cancelled)) return
    booking.current = true
    setBookingError(null)
    try {
      const res = await eventsApi.book(event.id)
      const code = res.ticket_code
      setTickets(previous => [...previous, { code, eventId: event.id, email: user.email, name: user.name }])
      setPast(false)
      go(`/booked/${code}`)
    } catch (err) {
      if (err instanceof ApiError) {
        setBookingError(err.message)
      } else {
        let code: string
        do { code = `TCK-${crypto.randomUUID().replaceAll('-', '').slice(0, 6).toUpperCase()}` } while (tickets.some(ticket => ticket.code === code))
        setTickets(previous => [...previous, { code, eventId: event.id, email: user.email, name: user.name }])
        setPast(false)
        go(`/booked/${code}`)
      }
    } finally {
      booking.current = false
    }
  }
  const [, page, id] = path.split('/')
  const event = events.find(item => item.id === id)
  const existing = mine.find(item => item.eventId === id && !item.cancelled)
  const booked = mine.find(item => item.code === id && !item.cancelled)
  const bookedEvent = events.find(item => item.id === booked?.eventId)
  const selectedTicket = mine.find(item => item.code === modal)
  const selectedEvent = events.find(item => item.id === selectedTicket?.eventId)
  function closeModal() { setModal(null); setConfirmCancel(false) }
  const requiresSignIn = !user && (page === 'tickets' || page === 'booked' || page === 'admin')
  if (requiresSignIn || page === 'signin' || page === 'register') return <Auth mode={page === 'register' ? 'register' : 'signin'} signIn={nextUser => { if (requiresSignIn) afterSignIn.current = path; signIn(nextUser) }} accounts={accounts} addAccount={account => setAccounts(previous => [...previous, account])} needsLogin={requiresSignIn || Boolean(afterSignIn.current)} />

  return <div className="min-h-dvh">
    <Nav path={path} user={user} onAccount={() => setModal('account')} requestSignIn={requestSignIn} />
    {page === 'events' ? <Events events={events} left={left} time={time} filter={filter} setFilter={setFilter} query={query} setQuery={setQuery} />
      : page === 'event' && event ? <EventDetail event={event} user={user} ticket={existing} time={time} seats={left(event)} doBook={() => doBook(event)} goToTicket={() => existing && setModal(existing.code)} />
      : page === 'booked' && booked && bookedEvent ? <Booked ticket={booked} event={bookedEvent} go={go} />
      : page === 'tickets' ? <MyTickets tickets={mine} events={events} time={time} show={setModal} selected={past} select={setPast} />
      : page === 'status' ? <Status />
      : page === 'admin' && user?.role === 'admin' ? <AdminEvents events={events} tickets={tickets} save={changed => setEvents(previous => previous.some(item => item.id === changed.id) ? previous.map(item => item.id === changed.id ? changed : item) : [...previous, changed])} remove={id => setEvents(previous => previous.filter(item => item.id !== id))} />
      : <main className={`${narrow} space-y-5 py-12`}><Heading title={page === 'admin' ? 'Access restricted' : page === 'booked' ? 'Ticket not found' : 'Event not found'} description={page === 'admin' ? 'You do not have permission to manage events.' : page === 'booked' ? 'This ticket could not be found in your account.' : 'This event could not be found.'} /><Button secondary onClick={() => go('/events')}>Back to events</Button></main>}
    {modal === 'account' && user && <Modal title="Your account" onClose={closeModal}>
      <div className="space-y-1"><p className={`${medium} text-[17px]`}>{user.name}</p><p className="wrap-break-word text-sm text-muted">{user.email} · {user.role === 'admin' ? 'Administrator' : 'Student'}</p></div>
      <p className="text-sm leading-relaxed text-copy">This preview uses sample data. Accounts and bookings last until you reload this page.</p>
      <div className="flex flex-wrap gap-2">
        <Button secondary onClick={() => signIn(user.email === sample.email ? demo : sample)}>{user.email === sample.email ? 'Switch to demo student' : 'View sample tickets'}</Button>
        {user.role !== 'admin' && <Button secondary onClick={() => signIn(admin)}>Try admin view</Button>}
        <Button onClick={() => { clearToken(); setUser(null); closeModal(); go('/signin') }}>Sign out</Button>
      </div>
    </Modal>}
    {selectedTicket && selectedEvent && <Modal title={confirmCancel ? 'Cancel your ticket?' : 'Your ticket'} onClose={closeModal}>
      {confirmCancel ? <><p className="text-sm text-copy">Your seat for {selectedEvent.title} will be returned to the demo catalogue.</p><div className="flex flex-wrap gap-3"><Button secondary onClick={() => setConfirmCancel(false)}>Keep ticket</Button><Button onClick={() => {
        if (selectedEvent.starts <= Date.now()) { setTime(Date.now()); setConfirmCancel(false); return }
        setTickets(previous => previous.map(ticket => ticket.code === selectedTicket.code ? { ...ticket, cancelled: true } : ticket))
        setConfirmCancel(false)
      }}>Confirm cancellation</Button></div></> : <>
        <TicketPass key={selectedTicket.code} ticket={selectedTicket} event={selectedEvent} />
        {!selectedTicket.cancelled && bookable(selectedEvent, time) && <Button secondary onClick={() => setConfirmCancel(true)}>Cancel ticket</Button>}
      </>}
    </Modal>}
  </div>
}
