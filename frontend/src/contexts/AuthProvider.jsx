import { jwtDecode } from 'jwt-decode';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AWS_CONFIG_TYPE, CLOUD_LLM_ID, CLOUD_LLM_NAME, CLOUD_PROVIDER } from '../BaseUrls';
import { exchangeCognitoCode } from '../auth/cognitoToken';
import { useUI } from '../hooks/useUI';
import { authService } from '../services/authService';
import { clearAuthTokenStorage } from '../services/authTokenStorage';
import { AuthContext } from './AuthContext';

function safeJsonParse(key) {
  const raw = localStorage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const { enqueueSnackbar, showLoader, hideLoader } = useUI();

  const [session, setSession] = useState(() => authService.getSession());
  const [ssoFeedback, setSsoFeedback] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('error')
      ? { type: 'error', message: 'SSO login failed. Please try again.' }
      : null;
  });
  const [isProcessingCognito, setIsProcessingCognito] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return Boolean(params.get('code')) && !params.get('error');
  });

  const [user, setUser] = useState(() => safeJsonParse('user'));
  const [userGroup, setUserGroup] = useState(() => safeJsonParse('userGroup'));
  const [userId, setUserId] = useState(() => safeJsonParse('id'));
  const [email, setEmail] = useState(() => localStorage.getItem('email') || null);
  const [LLMName, setLLMName] = useState(() => localStorage.getItem('LLMName') || CLOUD_LLM_NAME);
  const [LLMId, setLLMId] = useState(() => localStorage.getItem('LLMId') || CLOUD_LLM_ID);
  const [token, setToken] = useState(() => safeJsonParse('jwtToken'));
  const [userPermissions, setUserPermissions] = useState(
    () => safeJsonParse('userPermissions') || [],
  );

  const logoutUser = useCallback(() => {
    setUser(null);
    setEmail(null);
    setUserId(null);
    setUserGroup(null);
    setUserPermissions([]);
    setToken(null);
    setLLMId(CLOUD_LLM_ID);
    setLLMName(CLOUD_LLM_NAME);
    clearAuthTokenStorage();
    sessionStorage.clear();
  }, []);

  const signOut = useCallback(() => {
    logoutUser();
    setSession(null);
    setSsoFeedback(null);
    navigate('/', { replace: true });
    enqueueSnackbar('Signed out successfully.', { variant: 'info' });
  }, [enqueueSnackbar, logoutUser, navigate]);

  // Handle AWS Cognito OAuth2 authorization code redirect callback
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const authError = params.get('error');

    if (authError) {
      hideLoader();
      enqueueSnackbar('SSO login failed or was cancelled. Please try again.', { variant: 'error' });
      navigate('/', { replace: true });
      return undefined;
    }

    if (!code) return undefined;

    let cancelled = false;
    (async () => {
      showLoader('Completing AWS Cognito SSO sign-in...');
      try {
        const tokens = await exchangeCognitoCode(code);
        const claims = tokens.id_token ? jwtDecode(tokens.id_token) : {};

        const result = await authService.completeSsoLogin({
          accessToken: tokens.access_token,
          idToken: tokens.id_token,
          refreshToken: tokens.refresh_token,
          claims,
          authMethod: AWS_CONFIG_TYPE ? 'aws_cognito' : 'sso',
        });

        if (cancelled) return;

        setUser(result.displayName);
        setEmail(result.email);
        setToken(tokens.id_token || tokens.access_token);
        setUserId(result.userId);
        setUserGroup('Group1');
        setUserPermissions(result.userPermissions);
        setLLMId(CLOUD_LLM_ID);
        setLLMName(CLOUD_LLM_NAME);

        setSession(result.session);
        navigate('/dashboard', { replace: true });
        enqueueSnackbar('Successfully logged in!', { variant: 'success' });
      } catch (err) {
        console.error('Cognito login failed:', err);
        if (!cancelled) {
          const msg = 'Cognito login failed. Please check your Cognito configuration and try again.';
          setSsoFeedback({ type: 'error', message: msg });
          enqueueSnackbar(msg, { variant: 'error' });
          navigate('/', { replace: true });
        }
      } finally {
        hideLoader();
        if (!cancelled) {
          setIsProcessingCognito(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [enqueueSnackbar, hideLoader, navigate, showLoader]);

  const value = useMemo(
    () => ({
      session,
      setSession,
      ssoFeedback,
      setSsoFeedback,
      isProcessingCognito,
      user,
      setUser,
      userGroup,
      setUserGroup,
      userId,
      setUserId,
      email,
      setEmail,
      userPermissions,
      setUserPermissions,
      LLMId,
      setLLMId,
      LLMName,
      setLLMName,
      token,
      setToken,
      cloudProvider: CLOUD_PROVIDER,
      isAws: AWS_CONFIG_TYPE,
      logoutUser,
      signOut,
    }),
    [
      session,
      ssoFeedback,
      isProcessingCognito,
      user,
      userGroup,
      userId,
      email,
      userPermissions,
      LLMId,
      LLMName,
      token,
      logoutUser,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
