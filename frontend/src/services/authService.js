import { APP_CONFIG } from '../constants/appConfig';
import {
  AWS_CONFIG_TYPE,
  CLOUD_LABEL,
  CLOUD_LLM_ID,
  CLOUD_LLM_NAME,
} from '../BaseUrls';
import { clearAuthTokenStorage } from './authTokenStorage';
import { getUserPermissions } from './managementApi';

const SESSION_KEY = 'waypoint_auth_session';

function deriveInitials(nameOrEmail) {
  const clean = (nameOrEmail || 'PN').trim();
  const parts = clean.split(/[\s.@]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

/**
 * Auth service aligned with DEP AI SSO (AWS Cognito / Azure MSAL) and local demo credentials.
 */
export const authService = {
  getSession() {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  clearSession() {
    clearAuthTokenStorage();
  },

  async completeSsoLogin({ accessToken, idToken, refreshToken, claims = {}, authMethod }) {
    const email = claims.email || claims.preferred_username || '';
    const displayName = claims.name || email || 'SSO User';

    localStorage.setItem('jwtToken', JSON.stringify(accessToken || idToken));
    if (idToken) {
      localStorage.setItem('idToken', JSON.stringify(idToken));
    }
    if (refreshToken) {
      localStorage.setItem('refreshToken', JSON.stringify(refreshToken));
    }
    localStorage.setItem('email', email);
    localStorage.setItem('full_name', JSON.stringify(displayName));
    localStorage.setItem('version', JSON.stringify('2.0'));
    localStorage.setItem('userGroup', JSON.stringify('Group1'));
    localStorage.setItem('user', JSON.stringify(displayName));
    localStorage.setItem('LLMId', CLOUD_LLM_ID);
    localStorage.setItem('LLMName', CLOUD_LLM_NAME);

    let userPermissions = [];
    let userId = '';

    if (email) {
      try {
        const permissionsResponse = await getUserPermissions(email);
        userPermissions = permissionsResponse?.result?.permissions || [];
        userId = permissionsResponse?.result?.userId || '';
        localStorage.setItem('userPermissions', JSON.stringify(userPermissions));
        localStorage.setItem('id', JSON.stringify(userId));
      } catch (permError) {
        console.error('Failed to fetch user permissions:', permError);
      }
    }

    const session = {
      username: email || displayName,
      displayName,
      initials: deriveInitials(displayName),
      role: `SSO (${CLOUD_LABEL}) · Group1`,
      authMethod,
      cloud: AWS_CONFIG_TYPE ? 'aws' : 'azure',
      userId,
      userPermissions,
      signedInAt: new Date().toISOString(),
    };

    try {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // ignore storage errors
    }

    return {
      status: 'authenticated',
      session,
      userPermissions,
      userId,
      displayName,
      email,
    };
  },

  async signInWithCredentials({ email, password }) {
    const normalizedUser = (email || '').trim().toLowerCase();

    if (normalizedUser === 'admin' && password === 'admin@123') {
      localStorage.setItem('LLMId', CLOUD_LLM_ID);
      localStorage.setItem('LLMName', CLOUD_LLM_NAME);
      localStorage.setItem('user', JSON.stringify('Ayush Rana (Admin)'));
      localStorage.setItem('userGroup', JSON.stringify('Group1'));

      const session = {
        username: 'admin',
        displayName: 'Ayush Rana (Admin)',
        initials: 'AR',
        role: `Platform Admin · Approver (${CLOUD_LABEL})`,
        authMethod: 'credentials',
        cloud: AWS_CONFIG_TYPE ? 'aws' : 'azure',
        signedInAt: new Date().toISOString(),
      };

      try {
        window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
      } catch {
        // ignore storage errors
      }

      return {
        status: 'authenticated',
        endpoint: `${APP_CONFIG.apiBaseUrl}/auth/login`,
        session,
        message: 'Authenticated as admin.',
      };
    }

    return {
      status: 'invalid_credentials',
      endpoint: `${APP_CONFIG.apiBaseUrl}/auth/login`,
      message: 'Invalid username or password. Please check your credentials and try again.',
    };
  },
};
