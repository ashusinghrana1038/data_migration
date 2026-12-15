const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateEmail(identifier) {
  const trimmed = (identifier || '').trim();
  if (!trimmed) {
    return 'Username or work email is required.';
  }
  if (trimmed.toLowerCase() === 'admin') {
    return '';
  }
  if (!EMAIL_REGEX.test(trimmed)) {
    return 'Enter "admin" or a valid work email address.';
  }
  return '';
}

export function validatePassword(password) {
  if (!password) {
    return 'Password is required.';
  }
  if (password.length < 8) {
    return 'Password must be at least 8 characters.';
  }
  return '';
}
