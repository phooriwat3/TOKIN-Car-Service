import type { ReactNode } from 'react';

export function PageHeader({
  title,
  description,
  eyebrow,
  action,
}: {
  title: string;
  description: string;
  eyebrow?: string;
  action?: ReactNode;
}) {
  return (
    <header className="mb-5 flex min-w-0 flex-col items-start gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
      <div className="min-w-0">
        {eyebrow && (
          <p className="mb-1 text-xs font-semibold text-brand-700">
            {eyebrow}
          </p>
        )}
        <h1 className="break-words text-2xl font-bold leading-tight tracking-tight text-ink sm:text-[30px]">
          {title}
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm leading-5 text-slate-600">{description}</p>
      </div>
      {action && <div className="flex max-w-full flex-wrap items-center gap-2 sm:shrink-0">{action}</div>}
    </header>
  );
}
