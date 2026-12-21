import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';

/**
 * Guards authenticated routes; redirects unauthenticated visitors to sign-in.
 */
export function PrivateRoute() {
  const { session, isProcessingCognito } = useAuth();
  const location = useLocation();

  if (session) {
    return <Outlet />;
  }

  if (isProcessingCognito) {
    return null;
  }

  return (
    <Navigate
      to={location.search ? `/${location.search}` : '/'}
      replace
      state={{ from: location }}
    />
  );
}
