import { Activity, CircleUser, ListMusic, Smartphone, TrendingUp, Users } from "lucide-react"

import type { StatsPeriod, SummaryRow } from "@/hooks/useStats"
import { formatCount, playsWord } from "@/lib/format"

interface SummaryCardsProps {
  data: SummaryRow | null
  loading: boolean
  period: StatsPeriod
}

const PERIOD_LABEL: Record<StatsPeriod, string> = {
  week: "Esta semana",
  month: "Este mês",
  all: "Desde o início",
}

function formatBiggestDay(iso: string | null): string {
  if (!iso) return "—"
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return "—"
  return new Intl.DateTimeFormat("pt-PT", {
    day: "numeric",
    month: "short",
  }).format(date)
}

export function SummaryCards({ data, loading, period }: SummaryCardsProps) {
  const cards = [
    {
      label: "Reproduções",
      value: data ? formatCount(data.total_plays) : "—",
      sub: PERIOD_LABEL[period],
      Icon: Activity,
    },
    {
      label: "Músicas únicas",
      value: data ? formatCount(data.unique_songs) : "—",
      sub: "diferentes",
      Icon: ListMusic,
    },
    {
      label: "Artistas únicos",
      value: data ? formatCount(data.unique_artists) : "—",
      sub: "diferentes",
      Icon: Users,
    },
    {
      label: "Utilizadores",
      value: data ? formatCount(data.total_users) : "—",
      sub: "registados",
      Icon: CircleUser,
    },
    {
      label: "Dispositivos",
      value: data ? formatCount(data.total_devices) : "—",
      sub: "a tocar agora",
      Icon: Smartphone,
    },
    {
      label: "Maior dia",
      value: data ? formatBiggestDay(data.biggest_day) : "—",
      sub: data?.biggest_day_count
        ? `${formatCount(data.biggest_day_count)} ${playsWord(data.biggest_day_count)}`
        : "—",
      Icon: TrendingUp,
    },
  ]

  return (
    // By the room there is, not the window: the side panels take some of it.
    <div className="@container">
      <div className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @[60rem]:grid-cols-6">
        {cards.map(({ label, value, sub, Icon }) => (
          <div
            key={label}
            // Subgrid: a label on two lines moves the whole row's figures down
            // together, so they stay aligned.
            className="border-border bg-card row-span-3 grid grid-rows-subgrid gap-2 rounded-lg border p-4"
          >
            <div className="text-muted-foreground flex items-start justify-between gap-2 text-xs font-medium">
              <span>{label}</span>
              <Icon className="size-4 shrink-0 opacity-70" aria-hidden />
            </div>
            {loading && !data ? (
              <div className="bg-muted h-8 w-20 animate-pulse rounded" />
            ) : (
              <p className="font-heading text-foreground text-2xl font-bold tracking-tight tabular-nums">
                {value}
              </p>
            )}
            <p className="text-muted-foreground text-xs">{sub}</p>
          </div>
        ))}
      </div>
    </div>
  )
}
