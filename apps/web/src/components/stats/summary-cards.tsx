import type { StatsPeriod, SummaryRow } from "@/hooks/useStats"
import { formatCount } from "@/lib/format"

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

/**
 * The period in one sentence ("Esta semana, o grupo ouviu 12 345 músicas:
 * 312 diferentes, de 85 artistas."), then the three facts that don't fit
 * it, small. Reads as a headline instead of a grid of same-size tiles.
 */
export function SummaryCards({ data, loading, period }: SummaryCardsProps) {
  const strong = (value: string) => (
    <strong className="text-foreground font-semibold tabular-nums">
      {value}
    </strong>
  )
  const facts = [
    {
      label: "Utilizadores registados",
      value: data ? formatCount(data.total_users) : "—",
    },
    {
      label: "Dispositivos a tocar agora",
      value: data ? formatCount(data.total_devices) : "—",
    },
    {
      label: "Maior dia",
      value: data
        ? `${formatBiggestDay(data.biggest_day)}${
            data.biggest_day_count
              ? ` · ${formatCount(data.biggest_day_count)}`
              : ""
          }`
        : "—",
    },
  ]

  return (
    <div className="flex flex-col gap-4">
      {loading && !data ? (
        <div className="flex flex-col gap-2" aria-busy aria-label="A carregar">
          <div className="bg-muted h-7 w-full max-w-md animate-pulse rounded" />
          <div className="bg-muted h-7 w-2/3 max-w-xs animate-pulse rounded" />
        </div>
      ) : (
        <p className="text-muted-foreground max-w-2xl text-xl leading-snug text-balance md:text-2xl">
          {PERIOD_LABEL[period]}, o grupo ouviu{" "}
          {strong(data ? formatCount(data.total_plays) : "0")}{" "}
          {data?.total_plays === 1 ? "música" : "músicas"}:{" "}
          {strong(data ? formatCount(data.unique_songs) : "0")} diferentes, de{" "}
          {strong(data ? formatCount(data.unique_artists) : "0")}{" "}
          {data?.unique_artists === 1 ? "artista" : "artistas"}.
        </p>
      )}
      <dl className="border-border grid grid-cols-3 divide-x rounded-lg border">
        {facts.map((fact) => (
          <div key={fact.label} className="flex flex-col gap-1 px-3 py-2.5">
            <dt className="text-muted-foreground text-[11px] leading-tight">
              {fact.label}
            </dt>
            <dd className="text-foreground text-base font-semibold tabular-nums">
              {loading && !data ? (
                <span className="bg-muted block h-5 w-10 animate-pulse rounded" />
              ) : (
                fact.value
              )}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
