import * as React from "react"
import { ArrowLeft, BarChart3 } from "lucide-react"
import { Link } from "react-router-dom"

import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

import { ActivityChart } from "@/components/stats/activity-chart"
import { RegionMap } from "@/components/stats/region-map"
import { RegionRanking } from "@/components/stats/region-ranking"
import { SummaryCards } from "@/components/stats/summary-cards"
import { TopArtists } from "@/components/stats/top-artists"
import { TopListeners } from "@/components/stats/top-listeners"
import { TopSongs } from "@/components/stats/top-songs"
import { usePlayer } from "@/hooks/usePlayer"
import {
  useListenersByRegion,
  usePlaysPerDay,
  useUsersByRegion,
  useStatsSummary,
  useTopArtists,
  useTopListeners,
  useTopSongs,
  type StatsPeriod,
} from "@/hooks/useStats"
import { supabaseConfigured } from "@/lib/supabase"
import { PageTitle } from "@/components/common/page-title"

const SUMMARY_PERIODS: { value: StatsPeriod; label: string }[] = [
  { value: "week", label: "Esta semana" },
  { value: "month", label: "Este mês" },
  { value: "all", label: "Sempre" },
]

const ARTIST_RANGES: { value: number | null; label: string }[] = [
  { value: 30, label: "Últimos 30 dias" },
  { value: null, label: "Sempre" },
]

const ACTIVITY_RANGES: { value: number | null; label: string }[] = [
  { value: 30, label: "Últimos 30 dias" },
  { value: 90, label: "Últimos 90 dias" },
  { value: null, label: "Sempre" },
]

/**
 * /estatisticas — group-wide listening stats. Aggregates everyone's plays
 * (registered + anonymous) for songs/artists/activity, but the "top
 * listeners" leaderboard only counts registered users who haven't
 * disabled `share_activity` on their profile.
 */
export function StatsPage() {
  const { songs } = usePlayer()
  const songsById = React.useMemo(
    () => new Map(songs.map((s) => [s.id, s])),
    [songs]
  )

  const [summaryPeriod, setSummaryPeriod] = React.useState<StatsPeriod>("week")
  const [songsPeriod, setSongsPeriod] = React.useState<StatsPeriod>("week")
  const [listenersPeriod, setListenersPeriod] =
    React.useState<StatsPeriod>("week")
  const [regionPeriod, setRegionPeriod] = React.useState<StatsPeriod>("week")
  const [artistRange, setArtistRange] = React.useState<number | null>(30)
  const [activityRange, setActivityRange] = React.useState<number | null>(30)

  const summary = useStatsSummary(summaryPeriod)
  const topSongs = useTopSongs(songsPeriod, 10)
  const listeners = useTopListeners(listenersPeriod, 10)
  const artists = useTopArtists(artistRange, 10)
  // Every região/núcleo row, so the map's per-região totals are complete;
  // the list under it still shows the top 10.
  const regions = useListenersByRegion(regionPeriod, 300)
  const playsByRegiao = React.useMemo(() => {
    const totals = new Map<string, number>()
    for (const row of regions.data ?? []) {
      totals.set(row.regiao, (totals.get(row.regiao) ?? 0) + row.play_count)
    }
    return totals
  }, [regions.data])
  const topRegionPlays = React.useMemo(
    () =>
      regions.data
        ?.slice(0, 10)
        .map((row) => ({ regiao: row.regiao, nucleo: row.nucleo, value: row.play_count })) ??
      null,
    [regions.data]
  )
  const usersByRegion = useUsersByRegion(10)
  const regionUsers = React.useMemo(
    () =>
      usersByRegion.data?.map((row) => ({
        regiao: row.regiao,
        nucleo: row.nucleo,
        value: row.user_count,
      })) ?? null,
    [usersByRegion.data]
  )
  const activity = usePlaysPerDay(activityRange)

  if (!supabaseConfigured) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 py-10 text-center">
        <BarChart3 className="text-muted-foreground mx-auto size-10" />
        <h1 className="text-foreground text-xl font-semibold tracking-tight">
          Estatísticas indisponíveis
        </h1>
        <p className="text-muted-foreground text-sm">
          O Supabase não está configurado nesta instalação.
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-3 pt-3 pb-10 md:px-6 md:pt-4">
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Button
            asChild
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-foreground -ml-2 lg:hidden"
            aria-label="Voltar"
          >
            <Link to="/">
              <ArrowLeft />
            </Link>
          </Button>
          <PageTitle>Estatísticas</PageTitle>
        </div>
        <p className="text-muted-foreground text-sm leading-relaxed">
          O que o grupo tem andado a ouvir. Os totais incluem reproduções
          anónimas; o ranking de ouvintes só conta utilizadores registados
          que partilham a sua atividade.
        </p>
      </header>

      <Section
        title="Resumo"
        toolbar={
          <SegmentedControl
            value={summaryPeriod}
            options={SUMMARY_PERIODS}
            onChange={setSummaryPeriod}
            ariaLabel="Período do resumo"
          />
        }
      >
        <SummaryCards
          data={summary.data}
          loading={summary.loading}
          period={summaryPeriod}
        />
      </Section>

      <Section
        title="Músicas mais ouvidas"
        toolbar={
          <SegmentedControl
            value={songsPeriod}
            options={SUMMARY_PERIODS}
            onChange={setSongsPeriod}
            ariaLabel="Período das músicas"
          />
        }
      >
        <TopSongs
          rows={topSongs.data}
          loading={topSongs.loading}
          songsById={songsById}
        />
      </Section>

      <Section
        title="Maiores ouvintes"
        toolbar={
          <SegmentedControl
            value={listenersPeriod}
            options={SUMMARY_PERIODS}
            onChange={setListenersPeriod}
            ariaLabel="Período dos ouvintes"
          />
        }
      >
        <TopListeners rows={listeners.data} loading={listeners.loading} />
      </Section>

      <Section
        title="Artistas mais ouvidos"
        toolbar={
          <SegmentedControl
            value={artistRange}
            options={ARTIST_RANGES}
            onChange={setArtistRange}
            ariaLabel="Período dos artistas"
          />
        }
      >
        <TopArtists rows={artists.data} loading={artists.loading} />
      </Section>

      <Section
        title="Regiões / Núcleos"
        toolbar={
          <SegmentedControl
            value={regionPeriod}
            options={SUMMARY_PERIODS}
            onChange={setRegionPeriod}
            ariaLabel="Período das regiões"
          />
        }
      >
        {/* The map ranks regiões, the list núcleos: each says which, so
            "2" on the map isn't read as "2" in the list. */}
        <div className="grid items-start gap-6 md:grid-cols-[minmax(0,18rem)_1fr]">
          <div className="flex flex-col gap-2">
            <h3 className="text-muted-foreground text-xs font-medium">
              Por região
            </h3>
            <RegionMap
              totals={playsByRegiao}
              unit={["reprodução", "reproduções"]}
              loading={regions.loading && !regions.data}
            />
          </div>
          <div className="flex flex-col gap-2">
            <h3 className="text-muted-foreground text-xs font-medium">
              Top 10 núcleos
            </h3>
            <RegionRanking
              rows={topRegionPlays}
              loading={regions.loading}
              unit={["reprodução", "reproduções"]}
              emptyMessage="Sem dados de regiões neste período."
            />
          </div>
        </div>
      </Section>

      <Section
        title="Utilizadores por região / núcleo"
        subtitle="Utilizadores registados com região definida no perfil."
      >
        <RegionRanking
          rows={regionUsers}
          loading={usersByRegion.loading}
          unit={["utilizador", "utilizadores"]}
          emptyMessage="Sem utilizadores com região definida."
        />
      </Section>

      <Section
        title="Atividade"
        subtitle={
          activityRange === null
            ? "Reproduções por dia desde o início."
            : `Reproduções por dia nos últimos ${activityRange} dias.`
        }
        toolbar={
          <SegmentedControl
            value={activityRange}
            options={ACTIVITY_RANGES}
            onChange={setActivityRange}
            ariaLabel="Período da atividade"
          />
        }
      >
        <ActivityChart rows={activity.data} loading={activity.loading} />
      </Section>
    </div>
  )
}

interface SectionProps {
  title: string
  subtitle?: string
  toolbar?: React.ReactNode
  children: React.ReactNode
}

function Section({ title, subtitle, toolbar, children }: SectionProps) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-foreground text-lg font-semibold tracking-tight">
            {title}
          </h2>
          {subtitle ? (
            <p className="text-muted-foreground text-xs">{subtitle}</p>
          ) : null}
        </div>
        {toolbar}
      </div>
      {children}
    </section>
  )
}

interface SegmentedControlProps<T> {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  ariaLabel: string
}

function SegmentedControl<T extends string | number | null>({
  value,
  options,
  onChange,
  ariaLabel,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="border-border bg-card inline-flex rounded-md border p-0.5 text-xs"
    >
      {options.map((opt) => {
        const active = opt.value === value
        return (
          <button
            key={String(opt.value)}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(opt.value)}
            className={cn(
              "rounded px-2.5 py-1 font-medium transition-colors touch-manipulation",
              active
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

