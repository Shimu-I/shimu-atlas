/** Placeholder shapes shown while data loads; they keep the layout steady so nothing jumps. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div data-skeleton aria-hidden className={`animate-pulse rounded-control bg-surface-2/70 ${className}`} />;
}

export function PageSkeleton() {
  return (
    <div role="status" aria-label="Loading" className="pt-2">
      <Skeleton className="mb-3 h-4 w-40" />
      <Skeleton className="mb-8 h-10 w-72" />
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="aspect-[3/4] w-full !rounded-panel" />)}
      </div>
    </div>
  );
}
