import type { ReactNode } from "react";

export function ChannelSplit({
  controls,
  preview,
}: {
  controls: ReactNode;
  preview: ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)] lg:gap-12">
      <div className="min-w-0 space-y-6">{controls}</div>
      <div className="min-w-0 lg:sticky lg:top-20">{preview}</div>
    </div>
  );
}
