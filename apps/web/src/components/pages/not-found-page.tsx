import { Compass } from "lucide-react"
import { Link } from "react-router-dom"

import { EmptyState } from "@/components/library/empty-state"

export function NotFoundPage() {
  return (
    <EmptyState
      variant="empty"
      asPage
      icon={Compass}
      title="Esta página não existe"
      message="O link pode estar errado ou a página pode ter mudado de sítio."
      action={
        <Link
          to="/"
          className="text-primary touch-target text-sm font-medium underline underline-offset-4"
        >
          Ir para o início
        </Link>
      }
    />
  )
}
