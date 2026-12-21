import { MsalProvider } from '@azure/msal-react';
import { msalInstance } from './auth/msalInstance';
import { AuthProvider } from './contexts/AuthProvider';
import { MigrationProvider } from './contexts/MigrationProvider';
import { UIProvider } from './contexts/UIProvider';
import AppRoutes from './utils/Routes';

function App() {
  return (
    <UIProvider>
      <AuthProvider>
        <MsalProvider instance={msalInstance}>
          <MigrationProvider>
            <AppRoutes />
          </MigrationProvider>
        </MsalProvider>
      </AuthProvider>
    </UIProvider>
  );
}

export default App;
