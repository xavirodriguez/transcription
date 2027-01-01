import type { ReactNode } from 'react';

interface WorkspaceHeaderProps {
  overline: string;
  title: string;
  description: string;
  className?: string;
  children?: ReactNode;
}

export function WorkspaceHeader({
  overline,
  title,
  description,
  className = '',
  children,
}: WorkspaceHeaderProps) {
  return (
    <div className={`flex flex-wrap items-end justify-between gap-x-6 gap-y-3 ${className}`}>
      <div className="min-w-0 max-w-2xl">
        <p className="md-overline text-md-primary">{overline}</p>
        <h1 className="md-typescale-headline-medium mt-1 text-balance text-md-on-surface">{title}</h1>
        <p className="md-typescale-body-medium mt-1.5 text-pretty text-md-on-surface-variant">
          {description}
        </p>
      </div>
      {children}
    </div>
  );
}
