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
    <header className="mb-4 flex min-w-0 flex-wrap items-end justify-between gap-x-5 gap-y-2.5">
      <div className="min-w-0 flex-[1_1_17rem]">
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
      {action && <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">{action}</div>}
    </header>
  );
}
