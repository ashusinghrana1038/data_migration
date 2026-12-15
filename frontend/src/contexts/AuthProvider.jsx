import { useState } from 'react';
import { AWS_CONFIG_TYPE, CLOUD_LLM_ID, CLOUD_LLM_NAME, CLOUD_PROVIDER } from '../BaseUrls';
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

  const logoutUser = () => {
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
  };

  return (
    <AuthContext.Provider
      value={{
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
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}
