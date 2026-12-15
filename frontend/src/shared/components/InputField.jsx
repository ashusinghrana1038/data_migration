import { cn } from '../../utils/classNames';
import './InputField.css';

export function InputField({
  id,
  label,
  type = 'text',
  value,
  onChange,
  placeholder,
  helperText,
  error,
  autoComplete,
  ...props
}) {
  const describedById = error
    ? `${id}-error`
    : helperText
      ? `${id}-helper`
      : undefined;

  return (
    <div className="input-field">
      {label && (
        <label htmlFor={id} className="input-field__label">
          {label}
        </label>
      )}
      <input
        id={id}
        type={type}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={describedById}
        className={cn(
          'input-field__control',
          error && 'input-field__control--error',
        )}
        {...props}
      />
      {error ? (
        <p id={`${id}-error`} className="input-field__error" role="alert">
          {error}
        </p>
      ) : helperText ? (
        <p id={`${id}-helper`} className="input-field__helper">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
