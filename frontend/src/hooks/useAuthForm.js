import { InteractionStatus } from '@azure/msal-browser';
import { useMsal } from '@azure/msal-react';
import { jwtDecode } from 'jwt-decode';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AWS_CONFIG_TYPE, CLOUD_LLM_ID, CLOUD_LLM_NAME } from '../BaseUrls';
import { apiRequest, loginRequest } from '../auth/authConfig';
import loginWithCognito from '../auth/cognitoAuth';
import { authService } from '../services/authService';
import { validateEmail, validatePassword } from '../utils/validators';
import { useAuth } from './useAuth';
import { useUI } from './useUI';

export function useAuthForm({
  onAuthenticated,
  initialStatusMessage = '',
  initialStatusType = 'info',
} = {}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState({ email: '', password: '' });
  const [statusMessage, setStatusMessage] = useState(initialStatusMessage);
  const [statusType, setStatusType] = useState(initialStatusType);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isCognitoRedirectPendingRef = useRef(false);
  const cognitoFallbackTimerRef = useRef(null);

  const { instance, inProgress } = useMsal();
  const { enqueueSnackbar, showLoader, hideLoader, withLoader } = useUI();

  const clearCognitoRedirectState = useCallback(() => {
    if (cognitoFallbackTimerRef.current) {
      clearTimeout(cognitoFallbackTimerRef.current);
      cognitoFallbackTimerRef.current = null;
    }
    if (isCognitoRedirectPendingRef.current) {
      isCognitoRedirectPendingRef.current = false;
      hideLoader();
      setIsSubmitting(false);
    }
  }, [hideLoader]);

  useEffect(() => {
    const handleResumeOrLeave = () => clearCognitoRedirectState();
    window.addEventListener('pagehide', handleResumeOrLeave);
    window.addEventListener('pageshow', handleResumeOrLeave);
    window.addEventListener('popstate', handleResumeOrLeave);
    return () => {
      window.removeEventListener('pagehide', handleResumeOrLeave);
      window.removeEventListener('pageshow', handleResumeOrLeave);
      window.removeEventListener('popstate', handleResumeOrLeave);
      if (cognitoFallbackTimerRef.current) {
        clearTimeout(cognitoFallbackTimerRef.current);
        cognitoFallbackTimerRef.current = null;
      }
    };
  }, [clearCognitoRedirectState]);
  const {
    setUser,
    setToken,
    setUserId,
    setUserGroup,
    setUserPermissions,
    setLLMId,
    setLLMName,
    setEmail: setAuthEmail,
  } = useAuth();

  const handleEmailChange = (event) => {
    const value = event.target.value;
    setEmail(value);
    if (errors.email) {
      setErrors((prev) => ({ ...prev, email: validateEmail(value) }));
    }
    if (statusMessage) {
      setStatusMessage('');
    }
  };

  const handlePasswordChange = (event) => {
    const value = event.target.value;
    setPassword(value);
    if (errors.password) {
      setErrors((prev) => ({ ...prev, password: validatePassword(value) }));
    }
    if (statusMessage) {
      setStatusMessage('');
    }
  };

  /* ================= AZURE LOGIN ================= */
  const handleAzureLogin = async () => {
    if (inProgress !== InteractionStatus.None) {
      return;
    }

    setIsSubmitting(true);
    setStatusMessage('');

    try {
      await withLoader(async () => {
        await instance.initialize();
        const loginResponse = await instance.loginPopup({
          ...loginRequest,
          overrideInteractionInProgress: true,
        });

        const account = loginResponse?.account || instance.getAllAccounts()[0];
        if (!account) {
          throw new Error('No Azure account found.');
        }
        instance.setActiveAccount(account);

        let tokenResponse = loginResponse;
        try {
          tokenResponse = await instance.acquireTokenSilent({
            ...apiRequest,
            account,
          });
        } catch {
          try {
            tokenResponse = await instance.acquireTokenPopup({
              ...apiRequest,
              account,
            });
          } catch (apiTokenErr) {
            if (!loginResponse?.idToken && !loginResponse?.accessToken) {
              throw apiTokenErr;
            }
            tokenResponse = loginResponse;
          }
        }

        const accessToken = tokenResponse?.accessToken || loginResponse?.accessToken;
        const idToken = tokenResponse?.idToken || loginResponse?.idToken;
        const idClaims =
          account.idTokenClaims || (idToken ? jwtDecode(idToken) : {});

        const result = await authService.completeSsoLogin({
          accessToken,
          idToken,
          claims: idClaims,
          authMethod: 'azure_msal',
        });

        setUser(result.displayName);
        setAuthEmail(result.email);
        setToken(accessToken || idToken);
        setUserId(result.userId);
        setUserGroup('Group1');
        setUserPermissions(result.userPermissions);
        setLLMId(CLOUD_LLM_ID);
        setLLMName(CLOUD_LLM_NAME);

        setStatusType('info');
        setStatusMessage('Successfully logged in!');
        enqueueSnackbar('Successfully logged in!', { variant: 'success' });
        if (onAuthenticated) {
          onAuthenticated(result.session);
        }
      }, 'Signing in with Azure AD...');
    } catch (err) {
      console.error('Azure Login Error:', err);
      const isCancelled = err?.errorCode === 'user_cancelled';
      const errMsg = isCancelled
        ? 'Azure AD sign-in was cancelled.'
        : err?.message
          ? `Azure AD login failed: ${err.message}`
          : 'Azure AD login failed.';
      setStatusType(isCancelled ? 'warning' : 'error');
      setStatusMessage(errMsg);
      enqueueSnackbar(errMsg, { variant: isCancelled ? 'warning' : 'error' });
    } finally {
      setIsSubmitting(false);
    }
  };

  /* ================= AWS COGNITO / AZURE SWITCH ================= */
  const handleSsoSignIn = async () => {
    setStatusMessage('');
    if (AWS_CONFIG_TYPE) {
      try {
        setIsSubmitting(true);
        isCognitoRedirectPendingRef.current = true;
        showLoader('Redirecting to AWS Cognito SSO...');
        cognitoFallbackTimerRef.current = setTimeout(() => {
          clearCognitoRedirectState();
        }, 4000);
        loginWithCognito();
      } catch (err) {
        clearCognitoRedirectState();
        const msg = err?.message || 'Unable to launch AWS Cognito SSO.';
        setStatusType('error');
        setStatusMessage(msg);
        enqueueSnackbar(msg, { variant: 'error' });
      }
    } else {
      await handleAzureLogin();
    }
  };

  const handleCredentialsSubmit = async (event) => {
    event.preventDefault();
    const emailError = validateEmail(email);
    const passwordError = validatePassword(password);

    if (emailError || passwordError) {
      setErrors({ email: emailError, password: passwordError });
      enqueueSnackbar('Please enter valid login credentials.', { variant: 'warning' });
      return;
    }

    setErrors({ email: '', password: '' });
    setIsSubmitting(true);
    setStatusMessage('');
    try {
      await withLoader(async () => {
        const result = await authService.signInWithCredentials({ email, password });
        if (result.status === 'authenticated') {
          setUser(result.session.displayName);
          setAuthEmail(result.session.username);
          setLLMId(CLOUD_LLM_ID);
          setLLMName(CLOUD_LLM_NAME);
          setStatusType('info');
          setStatusMessage(result.message);
          enqueueSnackbar('Successfully logged in!', { variant: 'success' });
          if (onAuthenticated) {
            onAuthenticated(result.session);
          }
        } else {
          setStatusType('error');
          setStatusMessage(result.message);
        }
      }, 'Signing in...');
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    email,
    password,
    errors,
    statusMessage,
    statusType,
    isSubmitting,
    handleEmailChange,
    handlePasswordChange,
    handleSsoSignIn,
    handleCredentialsSubmit,
  };
}
