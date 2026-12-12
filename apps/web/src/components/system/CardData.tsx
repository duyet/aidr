import { Skeleton } from "@aidr/ui";
import type { ReactNode } from "react";
import type { SystemDataState } from "../../lib/use-system-stats";

export function CardSkeleton({ tall }: { tall?: boolean }) {
  return <Skeleton className={`w-full rounded-md ${tall ? "h-52" : "h-44"}`} />;
}

export function CardData<T>({
  state,
  skeleton,
  className,
  children,
}: {
  state: SystemDataState<T>;
  skeleton: ReactNode;
  className?: string;
  children: (data: T) => ReactNode;
}) {
  const content = state.data ? (
    children(state.data)
  ) : state.error ? (
    <p className="text-sm text-muted-foreground">Couldn't load.</p>
  ) : (
    skeleton
  );
  if (!className) return <>{content}</>;
  return <div className={className}>{content}</div>;
}
