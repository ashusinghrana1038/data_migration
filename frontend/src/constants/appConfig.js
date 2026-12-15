export const APP_CONFIG = {
  brandName: 'Nagarro',
  brandTagline: 'Data migration platform',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || '/api/v1',
};

export const AUTH_COPY = {
  heading: 'Sign in',
  subtitle:
    "Use your organization's single sign-on. Your role decides what you can configure, approve or run.",
  ssoButtonLabel: 'Continue with company SSO',
  dividerLabel: 'or use a platform account',
  emailLabel: 'Username or work email',
  emailPlaceholder: 'admin or priya.nair@example.com',
  passwordLabel: 'Password',
  passwordPlaceholder: '•••••••••••',
  passwordHelper: 'Platform accounts require a second factor',
  submitButtonLabel: 'Sign in',
  securityNotice:
    'Connection credentials are never shown here. They are held in the secrets manager and resolved at run time.',
  showcaseEyebrow: 'ONE WORKFLOW · EVERY PATHWAY',
  showcaseHeading: 'Migrate data and metadata with a plan a human approved.',
};
