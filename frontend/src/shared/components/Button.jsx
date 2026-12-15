import { cn } from '../../utils/classNames';
import './Button.css';

export function Button({
  children,
  type = 'button',
  variant = 'primary',
  fullWidth = false,
  className = '',
  disabled = false,
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={cn(
        'btn',
        `btn--${variant}`,
        fullWidth && 'btn--full',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}
