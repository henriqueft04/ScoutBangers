import { BarChart3, Upload } from "lucide-react"
import { Link, NavLink } from "react-router-dom"

import { cn } from "@workspace/ui/lib/utils"

import { useAuth } from "@/hooks/useAuth"

import { NAV_ITEMS } from "./nav-items"

const linkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
    isActive
      ? "bg-accent text-foreground"
      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground"
  )

/**
 * Persistent left rail at lg+. Replaces the bottom nav on desktop and
 * also hosts the brand mark so the top header can shed its logo and
 * keep just the user actions.
 */
export function DesktopSidebar() {
  const { user } = useAuth()
  return (
    <aside
      aria-label="Navegação"
      className="bg-background/60 sticky top-0 hidden h-svh w-56 shrink-0 flex-col gap-2 overflow-hidden border-r border-border px-3 py-4 pb-28 lg:flex"
    >
      <Link
        to="/"
        className="flex items-center gap-2 rounded-md px-2 py-1 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40"
      >
        <img
          src="/icon-header.png"
          alt=""
          width={36}
          height={36}
          className="h-9 w-auto rounded-md"
        />
        <span className="font-heading text-foreground text-base font-bold tracking-tight">
          ScoutBangers
        </span>
      </Link>

      <nav aria-label="Principal" className="mt-2 flex flex-col gap-1">
        {NAV_ITEMS.map(({ to, label, Icon, tourId }) => (
          <NavLink
            key={to}
            to={to}
            end={to === "/"}
            data-tour-id={tourId}
            className={linkClass}
          >
            <Icon className="size-5" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      {/* Reachable from Home and the header too, but on a wide screen
          they deserve a place in the rail. */}
      <nav
        aria-label="Mais"
        className="border-border mt-2 flex flex-col gap-1 border-t pt-3"
      >
        <NavLink to="/estatisticas" className={linkClass}>
          <BarChart3 className="size-5" />
          <span>Estatísticas</span>
        </NavLink>
        {user ? (
          <NavLink to="/submit" className={linkClass}>
            <Upload className="size-5" />
            <span>Submeter música</span>
          </NavLink>
        ) : null}
      </nav>
    </aside>
  )
}
