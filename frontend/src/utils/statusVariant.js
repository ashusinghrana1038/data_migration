export function getMigrationStatusVariant(status) {
  const s = (status || '').toLowerCase();
  if (s.includes('running') || s.includes('loading') || s.includes('validating')) return 'info';
  if (s.includes('warning') || s.includes('completed_with_warnings')) return 'warning';
  if (
    s.includes('completed') ||
    s.includes('approved') ||
    s.includes('applied') ||
    s.includes('exact') ||
    s.includes('pass') ||
    s.includes('loaded') ||
    s.includes('staged') ||
    s.includes('extracted') ||
    s.includes('promoted') ||
    s.includes('active') ||
    s.includes('connected')
  ) {
    return 'success';
  }
  if (
    s.includes('planning') ||
    s.includes('awaiting') ||
    s.includes('needs_review') ||
    s.includes('review') ||
    s.includes('warning') ||
    s.includes('converted') ||
    s.includes('changes') ||
    s.includes('pending') ||
    s.includes('held')
  ) {
    return 'warning';
  }
  if (s.includes('cancelled') || s.includes('canceled')) {
    return 'orange';
  }
  if (
    s.includes('failed') ||
    s.includes('fail') ||
    s.includes('unsupported') ||
    s.includes('rejected') ||
    s.includes('manual') ||
    s.includes('needs a person')
  ) {
    return 'error';
  }
  if (s.includes('discovering') || s.includes('masking')) {
    return 'purple';
  }
  return 'neutral';
}
