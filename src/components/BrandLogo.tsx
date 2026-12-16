export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 shrink-0 select-none">
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="2" y="4" width="20" height="15" rx="3" stroke="var(--rd-accent)" strokeWidth="2.4" />
        <rect x="10" y="13" width="20" height="15" rx="3" fill="var(--rd-accent)" fillOpacity="0.14" stroke="var(--rd-accent)" strokeWidth="2.4" />
        <circle cx="20" cy="20.5" r="2.2" fill="var(--rd-accent)" />
      </svg>
      {!compact && (
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
          RemoteDesk
        </span>
      )}
    </div>
  );
}
