import * as React from "react"

import { Button } from "@workspace/ui/components/button"

import { EmptyState } from "@/components/library/empty-state"

interface PageBoundaryProps {
  /** Opening another page leaves the error behind. */
  pathname: string
  children: React.ReactNode
}

interface PageBoundaryState {
  failed: boolean
  pathname: string
}

/** A page that breaks says so in its own place; the player keeps going. */
export class PageBoundary extends React.Component<
  PageBoundaryProps,
  PageBoundaryState
> {
  state: PageBoundaryState = { failed: false, pathname: this.props.pathname }

  static getDerivedStateFromProps(
    { pathname }: PageBoundaryProps,
    state: PageBoundaryState
  ) {
    return state.pathname === pathname ? null : { failed: false, pathname }
  }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error("[page]", error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <EmptyState
        variant="error"
        asPage
        title="Não foi possível abrir esta página"
        message={
          navigator.onLine
            ? "Recarrega para tentar outra vez."
            : "Estás sem rede. Tenta outra vez quando voltares a ter ligação."
        }
        action={
          <Button type="button" onClick={() => window.location.reload()}>
            Recarregar
          </Button>
        }
      />
    )
  }
}
