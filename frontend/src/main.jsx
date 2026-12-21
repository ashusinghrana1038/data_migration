import { broadcastResponseToMainFrame } from '@azure/msal-browser/redirect-bridge';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { msalInstance } from './auth/msalInstance';
import './styles/global.css';
import './styles/tokens.css';

const hasAuthStateInUrl =
  typeof window !== 'undefined' &&
  (window.location.hash.includes('state=') || window.location.search.includes('state='));

const isMsalPopupCallback =
  typeof window !== 'undefined' &&
  hasAuthStateInUrl &&
  (window.name?.startsWith('msal.') || (window.opener && window.opener !== window));

async function bootstrap() {
  if (isMsalPopupCallback) {
    try {
      await broadcastResponseToMainFrame();
      return;
    } catch {
      // Fall through if URL did not contain an MSAL response
    }
  }

  await msalInstance.initialize();

  createRoot(document.getElementById('root')).render(
    <StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </StrictMode>,
  );
}

bootstrap();
