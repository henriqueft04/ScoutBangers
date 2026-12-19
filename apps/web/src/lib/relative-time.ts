/**
 * Short pt-PT relative time for activity feeds: "agora", "há 4 min",
 * "há 2 h", "ontem", "há 3 dias", then a short date ("12 dez").
 *
 * Hand-written rather than Intl.RelativeTimeFormat: the Intl output is
 * long ("há 4 minutos") and, with an undefined locale, follows the
 * browser language — English on most desktops — so a Portuguese UI was
 * showing "4 minutes ago".
 */
const MINUTE = 60
const HOUR = MINUTE * 60
const DAY = HOUR * 24

const MONTHS_SHORT = [
  "jan", "fev", "mar", "abr", "mai", "jun",
  "jul", "ago", "set", "out", "nov", "dez",
]

export function relativeTime(iso: string, now: number = Date.now()): string {
  const then = Date.parse(iso)
  if (Number.isNaN(then)) return ""
  const diff = Math.max(0, Math.round((now - then) / 1000))

  if (diff < MINUTE) return "agora"
  if (diff < HOUR) return `há ${Math.floor(diff / MINUTE)} min`
  if (diff < DAY) return `há ${Math.floor(diff / HOUR)} h`

  const date = new Date(then)
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const days = Math.ceil((today.getTime() - date.getTime()) / (DAY * 1000))
  if (days <= 1) return "ontem"
  if (days < 7) return `há ${days} dias`
  return `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`
}

/** True when the timestamp is recent enough to read as "a ouvir agora". */
export function isLive(iso: string, now: number = Date.now(), windowMin = 5): boolean {
  const then = Date.parse(iso)
  return !Number.isNaN(then) && now - then < windowMin * 60_000
}
