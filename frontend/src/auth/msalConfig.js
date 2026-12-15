import { AZURE_AUTHORITY_BASE_URL, CLIENT_ID, REDIRECT_URI, TENANT_ID } from '../BaseUrls';

export const msalConfig = {
  auth: {
    clientId: CLIENT_ID || '00000000-0000-0000-0000-000000000000',
    authority: `${AZURE_AUTHORITY_BASE_URL}/${TENANT_ID || 'common'}`,
    redirectUri: REDIRECT_URI || window.location.origin,
    postLogoutRedirectUri: REDIRECT_URI || window.location.origin,
    navigateToLoginRequestUrl: false,
  },
  cache: {
    cacheLocation: 'localStorage',
    storeAuthStateInCookie: false,
  },
  system: {
    loggerOptions: {
      loggerCallback: () => {},
    },
  },
};
