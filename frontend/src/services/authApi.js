import axios from 'axios';
import { COGNITO_AUTH_URL, COGNITO_CLIENT_ID } from '../BaseUrls';
import { apiRequest } from '../auth/authConfig';
import { msalInstance } from '../auth/msalInstance';
import {
  AUTH_STORAGE_KEYS,
  clearAuthTokenStorage,
  getAuthTokenFromStorage,
  setAuthTokenInStorage,
} from './authTokenStorage';

const COGNITO_REFRESH_AUTH_FLOW = 'REFRESH_TOKEN_AUTH';
const COGNITO_INITIATE_AUTH_TARGET = 'AWSCognitoIdentityProviderService.InitiateAuth';
const COGNITO_JSON_CONTENT_TYPE = 'application/x-amz-json-1.1';

export const logoutApi = async () => {
  clearAuthTokenStorage();
  window.location.replace('/');
};

export const refreshAwsTokenApi = async () => {
  const storedRefreshToken = getAuthTokenFromStorage(AUTH_STORAGE_KEYS.REFRESH_TOKEN);
  if (!storedRefreshToken) {
    throw new Error('Refresh token not found');
  }

  const cognitoRefreshPayload = {
    AuthFlow: COGNITO_REFRESH_AUTH_FLOW,
    ClientId: COGNITO_CLIENT_ID,
    AuthParameters: {
      REFRESH_TOKEN: storedRefreshToken,
    },
  };

  const cognitoResponse = await axios.post(COGNITO_AUTH_URL, cognitoRefreshPayload, {
    headers: {
      'Content-Type': COGNITO_JSON_CONTENT_TYPE,
      'X-Amz-Target': COGNITO_INITIATE_AUTH_TARGET,
    },
  });

  const authenticationResult = cognitoResponse.data?.AuthenticationResult || {};
  const accessToken = authenticationResult.AccessToken;
  const identityToken = authenticationResult.IdToken;

  if (!accessToken) {
    throw new Error('Cognito refresh did not return access token');
  }

  setAuthTokenInStorage(AUTH_STORAGE_KEYS.JWT_TOKEN, accessToken);
  if (identityToken) {
    setAuthTokenInStorage(AUTH_STORAGE_KEYS.ID_TOKEN, identityToken);
  }

  return accessToken;
};

export const refreshAzureTokenApi = async () => {
  const activeAccount = msalInstance.getActiveAccount();
  const fallbackAccount = msalInstance.getAllAccounts()[0];
  const azureAccount = activeAccount || fallbackAccount;

  if (!azureAccount) {
    throw new Error('No Azure account found');
  }

  const tokenResponse = await msalInstance.acquireTokenSilent({
    ...apiRequest,
    account: azureAccount,
    forceRefresh: true,
  });

  setAuthTokenInStorage(AUTH_STORAGE_KEYS.JWT_TOKEN, tokenResponse.accessToken);
  return tokenResponse.accessToken;
};
