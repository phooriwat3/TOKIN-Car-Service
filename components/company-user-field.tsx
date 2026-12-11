'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Field, Input } from './ui';
import { Loader2 } from 'lucide-react';
import { departmentCode } from '@/lib/department-code';

export type CompanyUser = {
  displayName: string;
  mail: string;
  department: string;
  jobTitle: string;
};

export function CompanyUserField({
  invalid = false,
  label,
  inputId,
  describedBy,
  value,
  onChange,
  onSelectUser,
  placeholder,
  required = false,
  disabled = false,
  sqlServerMode = false,
  searchMode = 'email',
}: {
  label: React.ReactNode;
  inputId?: string;
  invalid?: boolean;
  describedBy?: string;
  value: string;
  onChange: (val: string) => void;
  onSelectUser: (user: CompanyUser) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  sqlServerMode?: boolean;
  searchMode?: 'email' | 'nameOrEmail';
}) {
  const [results, setResults] = useState<CompanyUser[]>([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectedUserNameRef = useRef<string | null>(null);
  const loadingNextPageRef = useRef(false);
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 0 });

  useEffect(() => {
    const updatePosition = () => {
      if (showDropdown && containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setCoords({
          top: rect.bottom + window.scrollY + 4,
          left: rect.left + window.scrollX,
          width: rect.width,
        });
      }
    };
    if (showDropdown) {
      updatePosition();
      window.addEventListener('scroll', updatePosition, true);
      window.addEventListener('resize', updatePosition);
    }
    return () => {
      window.removeEventListener('scroll', updatePosition, true);
      window.removeEventListener('resize', updatePosition);
    };
  }, [showDropdown]);

  useEffect(() => {
    if (!showDropdown || disabled || value.trim().length < 1) {
      loadingNextPageRef.current = false;
      setResults([]);
      setHasMore(false);
      setSearching(false);
      return;
    }

    // Do not repeat a search for the email that was just selected.
    if (selectedUserNameRef.current === value.trim()) {
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
      if (!sqlServerMode && (!supabaseUrl || !publishableKey)) return;
      setSearching(true);
      try {
        const modes = searchMode === 'nameOrEmail' ? ['displayName', 'email'] : ['email'];
        const responses = await Promise.all(modes.map(async searchBy => {
          const response = await fetch(sqlServerMode ? '/api/transport/reference/company-users' : `${supabaseUrl}/functions/v1/search-company-users`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(sqlServerMode ? {} : { apikey: publishableKey! }) },
            body: JSON.stringify({ query: value.trim(), page, searchBy }),
            signal: controller.signal,
          });
          return { response, result: await response.json(), searchBy };
        }));
        if (controller.signal.aborted) return;
        if (responses.every(({response, result}) => response.ok && Array.isArray(result.users) && typeof result.hasMore === 'boolean')) {
          const matches: CompanyUser[] = responses.flatMap(({result, searchBy}) => result.users.filter((person: CompanyUser) => typeof person.mail === 'string' && typeof person.displayName === 'string' && (searchBy === 'email' ? person.mail : person.displayName).toLowerCase().startsWith(value.trim().toLowerCase())));
          setResults(previous => {
            const combined = page === 1 ? matches : [...previous, ...matches];
            return combined.filter((person, index) => combined.findIndex(other => other.mail.toLowerCase() === person.mail.toLowerCase()) === index);
          });
          setHasMore(responses.some(({result}) => result.hasMore));
        } else {
          if (page === 1) setResults([]);
          setHasMore(false);
        }
      } catch {
        if (!controller.signal.aborted) {
          if (page === 1) setResults([]);
          setHasMore(false);
        }
      } finally {
        if (!controller.signal.aborted) {
          loadingNextPageRef.current = false;
          setSearching(false);
        }
      }
    }, page === 1 ? 250 : 0);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      setSearching(false);
    };
  }, [value, disabled, showDropdown, sqlServerMode, page, searchMode]);


  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        !dropdownRef.current?.contains(target)
      ) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const inputContent = (
    <div className="relative [--field-end:40px]">
      <Input
        id={inputId}
        aria-invalid={invalid || undefined}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={showDropdown && (results.length > 0 || hasMore)}
        aria-controls={inputId ? `${inputId}-results` : undefined}
        aria-describedby={describedBy}
        required={required}
        disabled={disabled}
        value={value}
        placeholder={placeholder}
        onChange={(e) => {
          if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
          selectedUserNameRef.current = null; // Clear lock when user types
          loadingNextPageRef.current = false;
          setPage(1);
          setResults([]);
          setHasMore(false);
          onChange(e.target.value);
          setShowDropdown(true);
        }}
        onFocus={() => {
          if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
          selectedUserNameRef.current = null; // Clear lock when user focuses to search again
          if (value.trim().length >= 1) {
            setShowDropdown(true);
          }
        }}
        onBlur={() => {
          // A brief delay to allow onClick of dropdown item to fire before unmounting
          blurTimerRef.current = setTimeout(() => {
            setShowDropdown(false);
          }, 200);
        }}
      />
      {searching && (
        <div className="pointer-events-none absolute bottom-0 right-3 top-[7px] flex items-center">
          <Loader2 className="h-4 w-4 animate-spin text-brand" />
        </div>
      )}
    </div>
  );

  return (
    <div ref={containerRef} className="relative">
      {label ? <Field label={label}>{inputContent}</Field> : inputContent}

      {showDropdown && (results.length > 0 || hasMore) && coords.width > 0 && typeof document !== 'undefined' && createPortal(
        <div
          ref={dropdownRef}
          id={inputId ? `${inputId}-results` : undefined}
          role="listbox"
          aria-label="Company directory results"
          style={{
            position: 'absolute',
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            minWidth: `${coords.width}px`,
          }}
          onScroll={(event) => {
            const node = event.currentTarget;
            if (hasMore && !searching && !loadingNextPageRef.current && node.scrollTop + node.clientHeight >= node.scrollHeight - 32) {
              loadingNextPageRef.current = true;
              setPage(current => current + 1);
            }
          }}
          className="z-[9999] w-max max-h-[322px] max-w-[calc(100vw-2rem)] sm:max-w-[480px] overflow-y-auto rounded-lg border border-line bg-white shadow-modal animate-fade-in"
        >
          {results.map((person) => (
            <button
              type="button"
              role="option"
              aria-selected="false"
              key={person.mail}
              onClick={() => {
                selectedUserNameRef.current = searchMode === 'email' ? person.mail.trim() : person.displayName.trim();
                onSelectUser(person);
                setShowDropdown(false);
                setResults([]);
                setSearching(false);
              }}
              className="block h-16 w-full border-b border-line px-4 py-2 text-left last:border-0 hover:bg-brand-light transition"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-ink truncate">{person.displayName}</span>
                {person.department && (
                  <span className="flex-shrink-0 rounded bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600">
                    {departmentCode(person.department)}
                  </span>
                )}
              </div>
              <span className="mt-0.5 block text-xs text-gray-500 truncate">
                {person.mail} {person.jobTitle ? `• ${person.jobTitle}` : ''}
              </span>
            </button>
          ))}
          {hasMore && (
            <button type="button" disabled={searching} onMouseDown={event => event.preventDefault()} onClick={() => {
              if (!loadingNextPageRef.current) {
                loadingNextPageRef.current = true;
                setPage(current => current + 1);
              }
            }} className="block w-full px-4 py-2 text-left text-sm font-semibold text-brand hover:bg-brand-light disabled:opacity-50">
              {searching ? 'Loading…' : 'Load more results'}
            </button>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
