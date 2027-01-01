import type {
  ButtonHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from 'react';

export type M3ButtonVariant =
  | 'filled'
  | 'tonal'
  | 'outlined'
  | 'text'
  | 'danger'
  | 'danger-tonal';

export type M3ButtonSize = 'sm' | 'md' | 'lg';

interface M3ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: M3ButtonVariant;
  size?: M3ButtonSize;
  fullWidth?: boolean;
}

const BUTTON_VARIANT_CLASSES: Record<M3ButtonVariant, string> = {
  filled:
    'bg-md-primary text-md-on-primary hover:brightness-95 active:brightness-90 disabled:bg-md-surface-container-highest disabled:text-md-on-surface-variant/60',
  tonal:
    'bg-md-primary-container text-md-on-primary-container hover:bg-[#cfddf8] active:bg-[#c2d4f5] disabled:bg-md-surface-container-high disabled:text-md-on-surface-variant/60',
  outlined:
    'border border-md-outline-variant bg-transparent text-md-on-surface hover:bg-md-surface-container active:bg-md-surface-container-high disabled:border-md-outline-variant/60 disabled:text-md-on-surface-variant/50',
  text:
    'bg-transparent text-md-on-surface-variant hover:bg-md-surface-container hover:text-md-on-surface active:bg-md-surface-container-high disabled:text-md-on-surface-variant/45',
  danger:
    'bg-md-error text-md-on-error hover:brightness-95 active:brightness-90 disabled:bg-md-surface-container-highest disabled:text-md-on-surface-variant/60',
  'danger-tonal':
    'bg-md-error-container text-md-on-error-container hover:bg-[#f2cbc8] active:bg-[#ecb9b5] disabled:bg-md-surface-container-high disabled:text-md-on-surface-variant/60',
};

const BUTTON_SIZE_CLASSES: Record<M3ButtonSize, string> = {
  sm: 'min-h-[36px] px-3 py-1.5 text-xs gap-1.5',
  md: 'min-h-[42px] px-4 py-2 text-xs font-medium gap-1.5 sm:min-h-[40px]',
  lg: 'min-h-[48px] px-5 py-2.5 text-sm font-medium gap-2',
};

export function M3Button({
  variant = 'outlined',
  size = 'md',
  fullWidth = false,
  className = '',
  type = 'button',
  ...props
}: M3ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center rounded-full font-medium transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed ${BUTTON_VARIANT_CLASSES[variant]} ${BUTTON_SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    />
  );
}

interface M3SurfaceProps {
  tone?: 'lowest' | 'low' | 'container';
  className?: string;
  children: ReactNode;
}

const SURFACE_CLASSES: Record<'lowest' | 'low' | 'container', string> = {
  lowest: 'bg-md-surface-container-lowest border border-md-outline-variant/80',
  low: 'bg-md-surface-container-low border border-md-outline-variant/70',
  container: 'bg-md-surface-container border border-md-outline-variant/70',
};

export function M3Surface({ tone = 'lowest', className = '', children }: M3SurfaceProps) {
  return (
    <div className={`rounded-[var(--radius-md-lg)] ${SURFACE_CLASSES[tone]} ${className}`}>
      {children}
    </div>
  );
}

interface M3SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  id: string;
  action?: ReactNode;
}

export function M3SelectField({
  label,
  id,
  action,
  className = '',
  children,
  ...props
}: M3SelectFieldProps) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium tracking-[0.01em] text-md-on-surface-variant">
          {label}
        </label>
        {action}
      </div>
      <select
        id={id}
        className={`min-h-[44px] w-full rounded-[var(--radius-md-md)] border border-md-outline-variant bg-md-surface-container-lowest px-3.5 py-2 text-sm text-md-on-surface transition-colors hover:border-md-outline focus:border-md-primary focus:outline-none disabled:cursor-not-allowed disabled:bg-md-surface-container disabled:opacity-65 sm:min-h-[42px] ${className}`}
        {...props}
      >
        {children}
      </select>
    </div>
  );
}

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface M3SegmentedButtonsProps<T extends string | number> {
  ariaLabel: string;
  options: readonly SegmentedOption<T>[];
  value: T;
  onChange: (next: T) => void;
  size?: 'sm' | 'md';
}

export function M3SegmentedButtons<T extends string | number>({
  ariaLabel,
  options,
  value,
  onChange,
  size = 'sm',
}: M3SegmentedButtonsProps<T>) {
  const itemPadding = size === 'sm' ? 'min-h-[32px] px-3 py-1 text-xs' : 'min-h-[38px] px-3.5 py-1.5 text-xs';
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex items-center overflow-hidden rounded-full border border-md-outline-variant bg-md-surface-container-lowest"
    >
      {options.map((opt, index) => {
        const selected = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            aria-pressed={selected}
            disabled={opt.disabled}
            onClick={() => onChange(opt.value)}
            className={`${itemPadding} ${index > 0 ? 'border-l border-md-outline-variant' : ''} font-medium transition-colors whitespace-nowrap shrink-0 disabled:cursor-not-allowed disabled:opacity-45 ${
              selected
                ? 'bg-md-primary-container text-md-on-primary-container'
                : 'bg-transparent text-md-on-surface-variant hover:bg-md-surface-container hover:text-md-on-surface'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface M3LinearProgressProps {
  value: number;
  tone?: 'primary' | 'success' | 'tertiary';
  ariaLabel?: string;
}

const PROGRESS_TONES: Record<'primary' | 'success' | 'tertiary', string> = {
  primary: 'bg-md-primary',
  success: 'bg-md-success',
  tertiary: 'bg-md-tertiary',
};

export function M3LinearProgress({
  value,
  tone = 'primary',
  ariaLabel = 'Progreso',
}: M3LinearProgressProps) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
      className="h-1.5 w-full overflow-hidden rounded-full bg-md-surface-container-high"
    >
      <div
        className={`h-full rounded-full transition-[width] duration-200 ${PROGRESS_TONES[tone]}`}
        style={{ width: `${clamped > 0 ? Math.max(4, clamped) : 0}%` }}
      />
    </div>
  );
}

interface M3BannerProps {
  tone?: 'error' | 'warning' | 'info' | 'success';
  role?: 'alert' | 'status';
  className?: string;
  children: ReactNode;
}

const BANNER_TONES: Record<'error' | 'warning' | 'info' | 'success', string> = {
  error: 'bg-md-error-container text-md-on-error-container border-md-error/20',
  warning: 'bg-md-tertiary-container text-md-on-tertiary-container border-md-tertiary/20',
  info: 'bg-md-primary-container text-md-on-primary-container border-md-primary/20',
  success: 'bg-md-success-container text-md-on-success-container border-md-success/20',
};

export function M3Banner({
  tone = 'info',
  role = 'status',
  className = '',
  children,
}: M3BannerProps) {
  return (
    <div
      role={role}
      className={`rounded-[var(--radius-md-md)] border px-3.5 py-2.5 text-xs leading-relaxed ${BANNER_TONES[tone]} ${className}`}
    >
      {children}
    </div>
  );
}
