import { forwardRef, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Interruptor (checkbox nativo oculto: conserva teclado, foco y lectores de pantalla). */
export const Switch = forwardRef<HTMLInputElement, Omit<ComponentProps<'input'>, 'type' | 'children'> & { children?: ReactNode }>(function Switch({ className, children, disabled, ...props }, ref) {
  return (
    <label className={cn('group inline-flex h-10 cursor-pointer select-none items-center gap-2.5 rounded-control border border-line-strong bg-surface px-3 text-sm font-medium text-ink transition-colors hover:border-ink-subtle has-[:checked]:border-teal/60 has-[:checked]:bg-teal-soft/60 has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-teal/30', disabled && 'cursor-not-allowed opacity-60', className)}>
      <input ref={ref} type="checkbox" role="checkbox" disabled={disabled} className="peer sr-only" {...props} />
      <span aria-hidden className="relative h-5 w-9 shrink-0 rounded-full bg-line-strong transition-colors peer-checked:bg-teal">
        <span className="absolute left-0.5 top-0.5 size-4 rounded-full bg-white shadow transition-transform duration-200 peer-checked:translate-x-4" />
      </span>
      {children}
    </label>
  );
});
