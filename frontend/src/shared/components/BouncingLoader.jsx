import './BouncingLoader.css';

/**
 * Animated three-circle bouncing loader.
 */
export function BouncingLoader({ size = 'md', label }) {
  const isSmall = size === 'sm';

  return (
    <span
      className={`bouncing-loader-container${isSmall ? ' bouncing-loader-container--sm' : ''}`}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : 'true'}
    >
      <div className="bouncing-loader__wrapper">
        <div className="bouncing-loader__circle" />
        <div className="bouncing-loader__circle" />
        <div className="bouncing-loader__circle" />
        <div className="bouncing-loader__shadow" />
        <div className="bouncing-loader__shadow" />
        <div className="bouncing-loader__shadow" />
      </div>
    </span>
  );
}
