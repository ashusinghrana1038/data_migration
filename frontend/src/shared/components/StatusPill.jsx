import { cn } from '../../utils/classNames';

export function StatusPill({ variant = 'neutral', dot = false, children, className = '' }) {
  return (
    <span className={cn('wp-pill', `wp-pill--${variant}`, className)}>
      {dot && <span className="wp-pill-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}
