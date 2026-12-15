import axios from 'axios';
import BASEURL, { AWS_CONFIG_TYPE } from '../BaseUrls';
import { logoutApi, refreshAwsTokenApi, refreshAzureTokenApi } from './authApi';
import { getRequestLoadingMessage, loadingTracker } from './loadingTracker';

const HTTP_STATUS_UNAUTHORIZED = 401;

const axiosInstance = axios.create({
  baseURL: BASEURL,
  headers: {
    'Content-Type': 'application/json',
  },
});

let isTokenRefreshInProgress = false;
let pendingTokenRefreshRequests = [];

const processPendingRequests = (requestError, refreshedAccessToken = null) => {
  pendingTokenRefreshRequests.forEach((pendingRequest) => {
    if (requestError) {
      pendingRequest.reject(requestError);
    } else {
      pendingRequest.resolve(refreshedAccessToken);
    }
  });
  pendingTokenRefreshRequests = [];
};

const finishTracking = (config) => {
  if (config?._loaderTracked) {
    config._loaderTracked = false;
    loadingTracker.stop(config._loaderMessage);
  }
};

axiosInstance.interceptors.request.use(
  (requestConfig) => {
    if (!requestConfig._loaderTracked) {
      requestConfig._loaderTracked = true;
      requestConfig._loaderMessage = getRequestLoadingMessage(requestConfig);
      loadingTracker.start(requestConfig._loaderMessage);
    }

    const storedToken = localStorage.getItem('jwtToken');
    let accessToken = null;
    try {
      accessToken = storedToken ? JSON.parse(storedToken) : null;
    } catch {
      accessToken = storedToken;
    }

    if (accessToken) {
      requestConfig.headers.Authorization = `Bearer ${accessToken}`;
    }
    return requestConfig;
  },
  (requestError) => {
    finishTracking(requestError?.config);
    return Promise.reject(requestError);
  },
);

axiosInstance.interceptors.response.use(
  (response) => {
    finishTracking(response.config);
    return response;
  },
  async (requestError) => {
    const failedRequest = requestError.config;
    finishTracking(failedRequest);

    const hasUnauthorizedStatus = requestError.response?.status === HTTP_STATUS_UNAUTHORIZED;
    const isAuthenticationEndpoint =
      failedRequest?.url?.includes('cognito-idp.us-east-1.amazonaws.com') ||
      failedRequest?.url?.includes('/oauth2/token');

    if (hasUnauthorizedStatus && !failedRequest?._retry && !isAuthenticationEndpoint) {
      if (isTokenRefreshInProgress) {
        return new Promise((resolve, reject) => {
          pendingTokenRefreshRequests.push({ resolve, reject });
        }).then((refreshedAccessToken) => {
          failedRequest.headers.Authorization = `Bearer ${refreshedAccessToken}`;
          return axiosInstance(failedRequest);
        });
      }

      failedRequest._retry = true;
      isTokenRefreshInProgress = true;

      try {
        const refreshedAccessToken = AWS_CONFIG_TYPE
          ? await refreshAwsTokenApi()
          : await refreshAzureTokenApi();

        processPendingRequests(null, refreshedAccessToken);
        failedRequest.headers = failedRequest.headers || {};
        failedRequest.headers.Authorization = `Bearer ${refreshedAccessToken}`;
        return axiosInstance(failedRequest);
      } catch (tokenRefreshError) {
        processPendingRequests(tokenRefreshError, null);
        logoutApi();
        throw tokenRefreshError;
      } finally {
        isTokenRefreshInProgress = false;
      }
    }

    throw requestError;
  },
);

export default axiosInstance;
