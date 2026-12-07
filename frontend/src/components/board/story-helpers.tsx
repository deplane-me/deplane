import type { ReactNode } from 'react';

// Layout for the stories only (*.stories.tsx): what the reference previews
// laid their states out with.

export function Row({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-wrap items-center gap-md ${className ?? ''}`}>{children}</div>;
}

export function Stack({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={`flex flex-col gap-md ${className ?? ''}`}>{children}</div>;
}

/**
 * Something for glass to frost: a stand-in for the Overview's globe, which
 * sits behind the sidebar and the toolbar.
 */
export function GlobeBackdrop({ children }: { children: ReactNode }) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-[radial-gradient(circle_at_30%_120%,#2a6aa8_0%,#174a7d_25%,#0c2846_45%,var(--color-bg)_70%)] p-xl">
      {children}
    </div>
  );
}
