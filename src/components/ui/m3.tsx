import type {
  ButtonHTMLAttributes,
  CSSProperties,
  ReactNode,
  SelectHTMLAttributes,
} from 'react';
import { ChevronDown } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

/* ------------------------------------------------------------------------- */
/* Botones                                                                    */
/* ------------------------------------------------------------------------- */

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
  filled: 'bg-md-primary text-md-on-primary disabled:bg-md-surface-container-highest disabled:text-md-on-surface-variant/55',
  tonal:
    'bg-md-secondary-container text-md-on-secondary-container disabled:bg-md-surface-container-highest disabled:text-md-on-surface-variant/55',
  outlined:
    'border border-md-outline bg-transparent text-md-primary disabled:border-md-outline-variant disabled:text-md-on-surface-variant/55',
  text: 'bg-transparent text-md-primary disabled:text-md-on-surface-variant/55',
  danger: 'bg-md-error text-md-on-error disabled:bg-md-surface-container-highest disabled:text-md-on-surface-variant/55',
  'danger-tonal':
    'bg-md-error-container text-md-on-error-container disabled:bg-md-surface-container-highest disabled:text-md-on-surface-variant/55',
};

const BUTTON_SIZE_CLASSES: Record<M3ButtonSize, string> = {
  sm: 'min-h-[36px] px-3.5 py-1.5 text-[13px] gap-1.5',
  md: 'min-h-[44px] px-4 py-2 text-sm gap-2 md:min-h-[40px]',
  lg: 'min-h-[48px] px-6 py-2.5 text-sm gap-2',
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
      className={`m3-state md-typescale-label-large inline-flex items-center justify-center rounded-[var(--radius-md-full)] whitespace-nowrap shrink-0 transition-colors duration-[var(--duration-md-short)] disabled:cursor-not-allowed ${BUTTON_VARIANT_CLASSES[variant]} ${BUTTON_SIZE_CLASSES[size]} ${fullWidth ? 'w-full' : ''} ${className}`}
      {...props}
    />
  );
}

interface M3IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: LucideIcon;
  label: string;
  variant?: 'standard' | 'filled' | 'tonal' | 'outlined';
  size?: 'sm' | 'md' | 'lg';
}

const ICON_BUTTON_VARIANTS: Record<NonNullable<M3IconButtonProps['variant']>, string> = {
  standard:
    'bg-transparent text-md-on-surface-variant disabled:text-md-on-surface-variant/40',
  filled: 'bg-md-primary text-md-on-primary',
  tonal: 'bg-md-secondary-container text-md-on-secondary-container',
  outlined:
    'border border-md-outline bg-transparent text-md-on-surface-variant disabled:border-md-outline-variant disabled:text-md-on-surface-variant/40',
};

const ICON_BUTTON_SIZES: Record<NonNullable<M3IconButtonProps['size']>, string> = {
  sm: 'h-9 w-9 [&>svg]:h-4 [&>svg]:w-4',
  md: 'h-10 w-10 [&>svg]:h-[18px] [&>svg]:w-[18px]',
  lg: 'h-12 w-12 [&>svg]:h-5 [&>svg]:w-5',
};

export function M3IconButton({
  icon: Icon,
  label,
  variant = 'standard',
  size = 'md',
  className = '',
  type = 'button',
  ...props
}: M3IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={`m3-state inline-flex shrink-0 items-center justify-center rounded-[var(--radius-md-full)] transition-colors duration-[var(--duration-md-short)] disabled:cursor-not-allowed ${ICON_BUTTON_VARIANTS[variant]} ${ICON_BUTTON_SIZES[size]} ${className}`}
      {...props}
    >
      <Icon aria-hidden="true" />
    </button>
  );
}

/* ------------------------------------------------------------------------- */
/* Superficies                                                                */
/* ------------------------------------------------------------------------- */

type SurfaceTone = 'surface' | 'lowest' | 'low' | 'container';

interface M3SurfaceProps {
  tone?: SurfaceTone;
  variant?: 'outlined' | 'filled';
  className?: string;
  children: ReactNode;
}

const SURFACE_TONES: Record<SurfaceTone, string> = {
  surface: 'bg-md-surface',
  lowest: 'bg-md-surface-container-lowest',
  low: 'bg-md-surface-container-low',
  container: 'bg-md-surface-container',
};

export function M3Surface({
  tone = 'lowest',
  variant = 'outlined',
  className = '',
  children,
}: M3SurfaceProps) {
  const edge =
    variant === 'outlined' ? 'border border-md-outline-variant' : 'border border-transparent';
  return (
    <div className={`rounded-[var(--radius-md-lg)] ${SURFACE_TONES[tone]} ${edge} ${className}`}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Controles de formulario                                                    */
/* ------------------------------------------------------------------------- */

interface M3SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
  id: string;
  action?: ReactNode;
  hint?: string;
}

export function M3SelectField({
  label,
  id,
  action,
  hint,
  className = '',
  children,
  ...props
}: M3SelectFieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <label
          htmlFor={id}
          className="text-[13px] font-medium leading-5 tracking-[0.01em] text-md-on-surface-variant"
        >
          {label}
        </label>
        {action}
      </div>
      <div className="relative">
        <select
          id={id}
          aria-describedby={hintId}
          className={`min-h-[44px] w-full appearance-none rounded-[var(--radius-md-md)] border border-md-outline bg-md-surface-container-lowest py-2 pl-3.5 pr-10 text-sm text-md-on-surface transition-colors duration-[var(--duration-md-short)] hover:border-md-on-surface-variant focus:border-md-primary focus:outline-none disabled:cursor-not-allowed disabled:border-md-outline-variant disabled:bg-md-surface-container disabled:text-md-on-surface-variant/60 md:min-h-[48px] ${className}`}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-md-on-surface-variant"
        />
      </div>
      {hint && (
        <p id={hintId} className="mt-1.5 text-xs leading-relaxed text-md-on-surface-variant">
          {hint}
        </p>
      )}
    </div>
  );
}

interface M3SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}

export function M3Switch({ checked, onChange, label, disabled = false, className = '' }: M3SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`group inline-flex min-h-[40px] items-center gap-3 text-left text-sm text-md-on-surface disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
    >
      <span
        aria-hidden="true"
        className={`relative flex h-8 w-[52px] shrink-0 items-center rounded-[var(--radius-md-full)] border-2 px-0.5 transition-colors duration-[var(--duration-md-short)] ${
          checked
            ? 'border-md-primary bg-md-primary'
            : 'border-md-outline bg-md-surface-container-highest'
        }`}
      >
        <span
          className={`block rounded-[var(--radius-md-full)] transition-all duration-[var(--duration-md-medium)] ease-[var(--ease-md-emphasized)] ${
            checked
              ? 'h-6 w-6 translate-x-[20px] bg-md-on-primary'
              : 'h-4 w-4 translate-x-[3px] bg-md-outline'
          }`}
        />
      </span>
      <span className="min-w-0">{label}</span>
    </button>
  );
}

interface M3SliderProps {
  id: string;
  label: string;
  valueLabel: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  hint?: string;
}

export function M3Slider({
  id,
  label,
  valueLabel,
  min,
  max,
  step,
  value,
  disabled = false,
  onChange,
  hint,
}: M3SliderProps) {
  const ratio = max === min ? 0 : (value - min) / (max - min);
  const percent = Math.max(0, Math.min(100, ratio * 100));
  const fillStyle = { '--m3-slider-fill': `${percent}%` } as CSSProperties;

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-medium leading-5 text-md-on-surface-variant">
          {label}
        </label>
        <span className="font-mono text-xs tabular-nums text-md-on-surface">{valueLabel}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={fillStyle}
        className="m3-slider mt-1"
      />
      {hint && <p className="text-xs leading-relaxed text-md-on-surface-variant">{hint}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Selección y chips                                                          */
/* ------------------------------------------------------------------------- */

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
  const itemSize = size === 'sm' ? 'min-h-[34px] px-3.5 text-[13px]' : 'min-h-[40px] px-4 text-sm';
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="inline-flex shrink-0 items-center overflow-hidden rounded-[var(--radius-md-full)] border border-md-outline bg-md-surface-container-lowest"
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
            className={`m3-state md-typescale-label-large ${itemSize} ${
              index > 0 ? 'border-l border-md-outline' : ''
            } whitespace-nowrap transition-colors duration-[var(--duration-md-short)] disabled:cursor-not-allowed disabled:text-md-on-surface-variant/45 ${
              selected
                ? 'border-l-transparent bg-md-secondary-container text-md-on-secondary-container'
                : 'text-md-on-surface-variant'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface M3ChipProps {
  selected?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}

export function M3Chip({
  selected = false,
  disabled = false,
  onClick,
  children,
  className = '',
}: M3ChipProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={selected}
      onClick={onClick}
      className={`m3-state md-typescale-label-large inline-flex min-h-[32px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[var(--radius-md-sm)] px-3 py-1 transition-colors duration-[var(--duration-md-short)] disabled:cursor-not-allowed disabled:text-md-on-surface-variant/45 ${
        selected
          ? 'bg-md-secondary-container text-md-on-secondary-container'
          : 'border border-md-outline text-md-on-surface-variant'
      } ${className}`}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------------- */
/* Progreso y avisos                                                          */
/* ------------------------------------------------------------------------- */

interface M3LinearProgressProps {
  value: number | null;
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
  const indeterminate = value === null;
  const clamped = indeterminate ? 0 : Math.max(0, Math.min(100, value));

  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={indeterminate ? undefined : 0}
      aria-valuemax={indeterminate ? undefined : 100}
      aria-valuenow={indeterminate ? undefined : Math.round(clamped)}
      className="h-1.5 w-full overflow-hidden rounded-[var(--radius-md-full)] bg-md-surface-container-highest"
    >
      {indeterminate ? (
        <div className={`m3-indeterminate h-full rounded-[var(--radius-md-full)] ${PROGRESS_TONES[tone]}`} />
      ) : (
        <div
          className={`h-full rounded-[var(--radius-md-full)] transition-[width] duration-[var(--duration-md-medium)] ${PROGRESS_TONES[tone]}`}
          style={{ width: `${clamped > 0 ? Math.max(4, clamped) : 0}%` }}
        />
      )}
    </div>
  );
}

interface M3BannerProps {
  tone?: 'error' | 'warning' | 'info' | 'success';
  role?: 'alert' | 'status';
  icon?: LucideIcon;
  className?: string;
  children: ReactNode;
}

const BANNER_TONES: Record<'error' | 'warning' | 'info' | 'success', string> = {
  error: 'bg-md-error-container text-md-on-error-container',
  warning: 'bg-md-tertiary-container text-md-on-tertiary-container',
  info: 'bg-md-primary-container text-md-on-primary-container',
  success: 'bg-md-success-container text-md-on-success-container',
};

export function M3Banner({
  tone = 'info',
  role = 'status',
  icon: Icon,
  className = '',
  children,
}: M3BannerProps) {
  return (
    <div
      role={role}
      className={`flex items-start gap-2.5 rounded-[var(--radius-md-md)] px-3.5 py-2.5 text-xs leading-relaxed ${BANNER_TONES[tone]} ${className}`}
    >
      {Icon && <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------------- */
/* Tarjeta de paso (panel de configuración)                                   */
/* ------------------------------------------------------------------------- */

interface M3StepCardProps {
  step: string;
  title: string;
  trailing?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function M3StepCard({ step, title, trailing, className = '', children }: M3StepCardProps) {
  return (
    <section className={`rounded-[var(--radius-md-lg)] bg-md-surface-container-low p-4 sm:p-5 ${className}`}>
      <header className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2.5">
          <span className="md-overline text-md-primary">{step}</span>
          <h2 className="md-typescale-title-medium text-md-on-surface">{title}</h2>
        </div>
        {trailing}
      </header>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------------- */
/* Estado vacío                                                               */
/* ------------------------------------------------------------------------- */

interface M3EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  className?: string;
}

export function M3EmptyState({
  icon: Icon,
  title,
  description,
  children,
  className = '',
}: M3EmptyStateProps) {
  return (
    <div
      className={`flex flex-1 flex-col items-center justify-center px-6 py-16 text-center ${className}`}
    >
      <div className="flex h-14 w-14 items-center justify-center rounded-[var(--radius-md-lg)] bg-md-surface-container text-md-on-surface-variant">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <p className="md-typescale-title-medium mt-4 text-md-on-surface">{title}</p>
      {description && (
        <p className="md-typescale-body-medium mt-1.5 max-w-sm text-balance text-md-on-surface-variant">
          {description}
        </p>
      )}
      {children && <div className="mt-5 flex flex-wrap items-center justify-center gap-2">{children}</div>}
    </div>
  );
}
