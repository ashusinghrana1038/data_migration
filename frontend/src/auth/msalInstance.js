import {
  BrowserAuthError,
  BrowserAuthErrorCodes,
  PublicClientApplication,
} from '@azure/msal-browser';
import { msalConfig } from './msalConfig';

/**
 * Extends PublicClientApplication so manually closing the Microsoft login popup
 * stops waiting on the BroadcastChannel bridge and rejects with `user_cancelled` promptly.
 */
class CloseAwarePublicClientApplication extends PublicClientApplication {
  async waitForPopupResponse(request, popupWindow, popupWindowParent) {
    const bridgePromise = super.waitForPopupResponse(request, popupWindow, popupWindowParent);
    if (!popupWindow) {
      return bridgePromise;
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      let closeGraceTimer = null;
      let pollTimer = null;

      const cleanup = () => {
        if (pollTimer) {
          window.clearInterval(pollTimer);
          pollTimer = null;
        }
        if (closeGraceTimer) {
          window.clearTimeout(closeGraceTimer);
          closeGraceTimer = null;
        }
      };

      pollTimer = window.setInterval(() => {
        if (settled || !popupWindow.closed) return;
        // Brief grace window so a successful BroadcastChannel callback right before close still wins.
        if (!closeGraceTimer) {
          closeGraceTimer = window.setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(
              new BrowserAuthError(
                BrowserAuthErrorCodes.userCancelled,
                request?.correlationId || '',
              ),
            );
          }, 500);
        }
      }, 200);

      bridgePromise.then(
        (response) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(response);
        },
        (error) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(error);
        },
      );
    });
  }
}

export const msalInstance = new CloseAwarePublicClientApplication(msalConfig);
