'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  CarFront,
  ChevronRight,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings2,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useApp } from './app-provider';
import { Button, Field, Select } from './ui';
import { cn } from '@/lib/utils';
import { Role } from '@/lib/types';
import { BrandLogo } from './brand';
import { NotificationCount } from './ga-notifications';

const links: Record<Role, { href: string; label: string; icon: LucideIcon }[]> = {
  requester: [
    { href: '/bookings/new', label: 'Request transport', icon: Plus },
    { href: '/bookings', label: 'My requests', icon: ClipboardList },
  ],
  approver: [],
  admin: [
    { href: '/admin/bookings', label: 'Bookings', icon: ClipboardList },
    { href: '/admin/planning', label: 'Transport Planning', icon: ClipboardList },
    { href: '/admin/calendar', label: 'Schedule', icon: CalendarDays },
    { href: '/admin/vehicles', label: 'Vehicles', icon: CarFront },
    { href: '/admin/service-providers', label: 'Service Providers', icon: Building2 },
    { href: '/admin/notifications', label: 'Notifications', icon: Bell },
  ],
  driver: [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/driver/trips', label: 'Assigned trips', icon: CarFront },
  ],
  finance: [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/admin/reports', label: 'Billing & Reports', icon: BarChart3 },
  ],
  executive: [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/bookings', label: 'All bookings', icon: ClipboardList },
  ],
  auditor: [
    { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { href: '/admin/advanced', label: 'Audit & Compliance', icon: Settings2 },
  ],
};

const portalLabel: Record<Role, string> = {
  requester: 'Request Portal',
  approver: 'Approval by secure link',
  admin: 'Administration',
  driver: 'Driver Portal',
  finance: 'Finance Portal',
  executive: 'Executive Portal',
  auditor: 'Audit & Compliance',
};

function getInitials(name: string) {
  return name
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

function getPageLabel(path: string, role: Role) {
  const matchingLink = [...links[role]]
    .sort((a, b) => b.href.length - a.href.length)
    .find((link) => path === link.href || (link.href !== '/dashboard' && path.startsWith(`${link.href}/`)));

  if (matchingLink) return matchingLink.label;

  const segment = path.split('/').filter(Boolean).at(-1);
  if (!segment) return 'Dashboard';

  return segment
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const iconButtonClass =
  'grid size-11 shrink-0 place-items-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand';

function WorkspaceNavigation({
  role,
  sqlServer,
  activeHref,
  collapsed = false,
  onNavigate,
}: {
  role: Role;
  sqlServer: boolean;
  activeHref?: string;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  return (
    <nav aria-label="Workspace navigation" className="min-h-0 flex-1 space-y-1.5 overflow-y-auto px-2.5 py-4">
      {links[role].map(({ href, label, icon: Icon }) => {
        const active = activeHref === href;
        return (
          <div key={href}>
            <Link
              href={href}
              aria-current={active ? 'page' : undefined}
              title={collapsed ? label : undefined}
              onClick={onNavigate}
              className={cn(
                'flex min-h-11 items-center gap-3 rounded-md text-sm font-medium focus-visible:outline-2 focus-visible:outline-brand',
                collapsed ? 'justify-center px-0' : 'px-3',
                active ? 'bg-brand-50 font-semibold text-brand-800' : 'text-slate-700 hover:bg-surface-2',
              )}
            >
              <Icon size={18} className="shrink-0" aria-hidden="true" />
              <span className={collapsed ? 'sr-only' : undefined}>{label}</span>
              {href === '/admin/notifications' && !collapsed && <NotificationCount sqlServer={sqlServer} />}
            </Link>
          </div>
        );
      })}
    </nav>
  );
}

export function AppShell({ children, sqlServer }: { children: React.ReactNode; sqlServer: boolean }) {
  const { role, user, configured, authenticated, loading, dataReady, error, setRole, signOut } = useApp();
  const path = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const drawerRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeDrawerOnDesktop = () => {
      if (desktop.matches) drawerRef.current?.close();
    };
    desktop.addEventListener('change', closeDrawerOnDesktop);
    return () => desktop.removeEventListener('change', closeDrawerOnDesktop);
  }, []);

  useEffect(() => {
    if (configured && !loading && !authenticated) {
      if (
        path !== '/' &&
        path !== '/login' &&
        path !== '/admin/login' &&
        path !== '/admin/recover' &&
        path !== '/access-denied' &&
        !path.startsWith('/request')
      ) {
        router.replace('/admin/login');
      }
    }
  }, [configured, loading, authenticated, path, router]);

  if (
    path === '/' ||
    path === '/login' ||
    path === '/admin/login' ||
    path === '/admin/recover' ||
    path === '/admin/reset-password' ||
    path === '/access-denied' ||
    path.startsWith('/request')
  ) return <>{children}</>;
  const loginPath = role === 'admin' ? '/admin/login' : '/request';

  if (configured && loading)
    return (
      <div className="grid min-h-screen place-items-center bg-canvas text-sm text-slate-600">
        <div className="flex flex-col items-center gap-3 rounded-xl border border-slate-200 bg-white px-8 py-7 shadow-card">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand-600 border-t-transparent" />
          <span className="font-semibold">Loading workspace...</span>
        </div>
      </div>
    );

  if (configured && error)
    return (
      <div className="grid min-h-screen place-items-center bg-canvas p-6">
        <div className="max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-card">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-danger-light text-danger">
            <X size={24} />
          </div>
          <h1 className="text-xl font-bold">Unable to load workspace</h1>
          <p className="mt-2 text-sm text-danger">{error}</p>
          <Button
            className="mt-5"
            onClick={async () => { await signOut(); router.push(loginPath); router.refresh(); }}
          >
            Return to sign in
          </Button>
        </div>
      </div>
    );

  if (configured && !authenticated) return null;

  const rolePath: Record<Role, string> = {
    requester: '/bookings',
    approver: '/__retired_approver_portal__',
    admin: '/admin',
    driver: '/driver',
    finance: '/admin/reports',
    executive: '/bookings',
    auditor: '/admin/advanced',
  };

  const allowed = role !== 'approver' && (path === '/' || path === '/dashboard' || path.startsWith(rolePath[role]));
  if (configured && !allowed)
    return (
      <div className="grid min-h-screen place-items-center bg-canvas p-6">
        <div className="max-w-lg rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-card">
          <h1 className="text-xl font-bold">{role === 'approver' ? 'Approver account access has been retired' : 'Access denied'}</h1>
          <p className="mt-2 text-sm text-gray-500">{role === 'approver' ? 'Open the secure approval link in Microsoft Teams to review a request.' : 'Your account cannot open this workspace.'}</p>
          <Link className="mt-4 inline-block font-semibold text-brand hover:text-brand-dark" href={role === 'approver' ? '/request' : '/dashboard'}>
            {role === 'approver' ? 'Return to request form' : 'Return to dashboard'}
          </Link>
        </div>
      </div>
    );

  const currentPageLabel = getPageLabel(path, role);
  const sectionPath = role === 'admin' && path === '/admin/drivers' ? '/admin/calendar'
    : role === 'admin' && ['/admin/ot-assignments', '/admin/ot-verification'].includes(path) ? '/admin/bookings' : path;
  const activeHref = [...links[role]]
    .sort((a, b) => b.href.length - a.href.length)
    .find((link) => sectionPath === link.href || (link.href !== '/dashboard' && sectionPath.startsWith(`${link.href}/`)))
    ?.href;

  const handleSignOut = async () => {
    await signOut();
    router.push(loginPath);
    router.refresh();
  };

  function account(showName: boolean) {
    return (
      <div className={cn('flex shrink-0 items-center gap-2 border-t border-slate-200 p-2.5', !showName && 'justify-center')}>
        {showName && (
          <>
            <span className="grid size-8 shrink-0 place-items-center rounded-md bg-brand-50 text-xs font-semibold text-brand-800">
              {getInitials(user.fullName)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">{user.fullName}</p>
              <p className="truncate text-xs text-slate-600">{user.department}</p>
            </div>
          </>
        )}
        <button type="button" title="Sign out" aria-label="Sign out" onClick={handleSignOut} className={iconButtonClass}>
          <LogOut size={17} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className={cn("min-h-screen", role === "admin" ? "bg-gray-50" : "bg-canvas")}>
      <aside
        aria-label={portalLabel[role]}
        className={cn('fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-gray-200 bg-white lg:flex', collapsed ? 'w-16' : role === 'admin' ? 'w-48' : 'w-60')}
      >
        <div className={cn('flex h-14 shrink-0 items-center border-b border-slate-200', collapsed ? 'justify-center' : 'px-4')}>
          <BrandLogo compact collapsed={collapsed} />
        </div>
        <WorkspaceNavigation role={role} activeHref={activeHref} collapsed={collapsed} sqlServer={sqlServer} />
        {account(!collapsed)}
      </aside>

      <dialog
        ref={drawerRef}
        aria-labelledby="workspace-drawer-title"
        onClick={(event) => {
          if (event.target === event.currentTarget) drawerRef.current?.close();
        }}
        className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-[min(18rem,calc(100%-2rem))] max-w-none bg-white p-0 text-ink backdrop:bg-slate-900/45 lg:hidden"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-line px-3">
            <BrandLogo collapsed />
            <h2 id="workspace-drawer-title" className="min-w-0 flex-1 truncate text-sm font-semibold">{portalLabel[role]}</h2>
            <button type="button" aria-label="Close navigation menu" className={iconButtonClass}
              onClick={() => drawerRef.current?.close()}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
          <WorkspaceNavigation role={role} activeHref={activeHref} sqlServer={sqlServer} onNavigate={() => drawerRef.current?.close()} />
          {account(true)}
        </div>
      </dialog>

      <div className={cn('min-w-0', collapsed ? 'lg:pl-16' : role === 'admin' ? 'lg:pl-48' : 'lg:pl-60')}>
        <header className="sticky top-0 z-30 flex h-14 min-w-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              aria-label="Open navigation menu"
              disabled={!dataReady}
              className={cn(iconButtonClass, 'lg:hidden')}
              onClick={() => drawerRef.current?.showModal()}
            >
              <Menu size={20} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={cn(iconButtonClass, 'hidden lg:grid')}
              onClick={() => setCollapsed((current) => !current)}
            >
              {collapsed ? <PanelLeftOpen size={18} aria-hidden="true" /> : <PanelLeftClose size={18} aria-hidden="true" />}
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden shrink-0 text-slate-600 sm:inline">{portalLabel[role]}</span>
              <ChevronRight size={14} className="hidden shrink-0 text-slate-500 sm:block" aria-hidden="true" />
              <span className="truncate font-semibold text-ink">{currentPageLabel}</span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!configured && (
              <>
                <span className="hidden text-xs font-medium text-slate-600 sm:inline">Demo mode</span>
                <Field label="Demo role" compact className="w-28">
                  <Select
                    aria-label="Switch demo role"
                    value={role}
                    onChange={(e) => {
                      setRole(e.target.value as Role);
                      router.push('/dashboard');
                    }}
                    className="font-semibold capitalize"
                  >
                    {(['requester', 'admin', 'driver'] as Role[]).map((r) => <option key={r}>{r}</option>)}
                  </Select>
                </Field>
              </>
            )}
            <span title={user.fullName} className="grid size-8 place-items-center rounded-md bg-brand-50 text-xs font-semibold text-brand-800">
              {getInitials(user.fullName)}
            </span>
          </div>
        </header>
        <main className="mx-auto min-w-0 max-w-[1440px] px-4 py-5 sm:px-6 lg:py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
