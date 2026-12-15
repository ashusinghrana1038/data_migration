export const AUTH_STORAGE_KEYS = {
  JWT_TOKEN: 'jwtToken',
  REFRESH_TOKEN: 'refreshToken',
  ID_TOKEN: 'idToken',
};

const inMemoryTokenCache = {
  [AUTH_STORAGE_KEYS.JWT_TOKEN]: null,
  [AUTH_STORAGE_KEYS.REFRESH_TOKEN]: null,
  [AUTH_STORAGE_KEYS.ID_TOKEN]: null,
};

export function getAuthTokenFromStorage(storageKey) {
  const cachedValue = inMemoryTokenCache[storageKey];
  if (cachedValue !== null) {
    return cachedValue;
  }

  const storedValue = localStorage.getItem(storageKey);
  if (!storedValue) {
    return null;
  }

  try {
    inMemoryTokenCache[storageKey] = JSON.parse(storedValue);
  } catch {
    inMemoryTokenCache[storageKey] = storedValue;
  }

  return inMemoryTokenCache[storageKey];
}

export function setAuthTokenInStorage(storageKey, storageValue) {
  inMemoryTokenCache[storageKey] = storageValue;

  const isEmptyValue = storageValue === null || storageValue === undefined;
  if (isEmptyValue) {
    localStorage.removeItem(storageKey);
  } else {
    localStorage.setItem(storageKey, JSON.stringify(storageValue));
  }
}

export function clearAuthTokenStorage() {
  inMemoryTokenCache[AUTH_STORAGE_KEYS.JWT_TOKEN] = null;
  inMemoryTokenCache[AUTH_STORAGE_KEYS.REFRESH_TOKEN] = null;
  inMemoryTokenCache[AUTH_STORAGE_KEYS.ID_TOKEN] = null;

  localStorage.removeItem(AUTH_STORAGE_KEYS.JWT_TOKEN);
  localStorage.removeItem(AUTH_STORAGE_KEYS.REFRESH_TOKEN);
  localStorage.removeItem(AUTH_STORAGE_KEYS.ID_TOKEN);
  localStorage.removeItem('waypoint_auth_session');
  localStorage.removeItem('email');
  localStorage.removeItem('full_name');
  localStorage.removeItem('version');
  localStorage.removeItem('userGroup');
  localStorage.removeItem('user');
  localStorage.removeItem('LLMId');
  localStorage.removeItem('LLMName');
  localStorage.removeItem('userPermissions');
  localStorage.removeItem('id');
}
