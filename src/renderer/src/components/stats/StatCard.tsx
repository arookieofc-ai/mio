type StatCardProps = {
  label: string
  value: string
  icon: React.ReactNode
  detail?: React.ReactNode
}

export function StatCard({ label, value, icon, detail }: StatCardProps): React.JSX.Element {
  return (
    <div className="rounded-lg border border-border/60 bg-card/40 px-4 py-3">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 break-words">{label}</span>
        <span className="shrink-0 text-muted-foreground/80 [&>svg]:size-3.5" aria-hidden>
          {icon}
        </span>
      </div>
      <p className="mt-1.5 break-words font-mono text-2xl font-semibold leading-tight tracking-tight tabular-nums text-foreground">
        {value}
      </p>
      {detail ? (
        <div className="mt-1 text-xs tabular-nums text-muted-foreground">{detail}</div>
      ) : null}
    </div>
  )
}
