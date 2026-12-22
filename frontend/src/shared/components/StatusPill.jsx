import { Children } from 'react';
import { cn } from '../../utils/classNames';

function toTitleCase(value) {
  if (typeof value !== 'string') return value;
  const upper = value.trim().toUpperCase();
  if (upper === 'COMPLETED_WITH_WARNINGS') return 'Completed with warning';
  if (upper === 'COMPLETED') return 'Completed';
  return value.toLowerCase().replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

export function StatusPill({ variant = 'neutral', dot = false, children, className = '', style }) {
  const formattedChildren = Children.map(children, (child) =>
    typeof child === 'string' ? toTitleCase(child) : child,
  );
  return (
    <span
      className={cn('wp-pill', `wp-pill--${variant}`, className)}
      style={style}
    >
      {dot && <span className="wp-pill-dot" aria-hidden="true" />}
      {formattedChildren}
    </span>
  );
}
