import { AWS_CONFIG_TYPE, CLOUD_LABEL } from '../../BaseUrls';
import { AUTH_COPY } from '../../constants/appConfig';
import { useAuthForm } from '../../hooks/useAuthForm';
import { BrandLogo } from '../../shared/components/BrandLogo';
import { Button } from '../../shared/components/Button';
import { InputField } from '../../shared/components/InputField';
import './LoginForm.css';

export function LoginForm({ onAuthenticated, ssoFeedback }) {
  const {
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
  } = useAuthForm({
    onAuthenticated,
    initialStatusMessage: ssoFeedback?.message || '',
    initialStatusType: ssoFeedback?.type || 'info',
  });

  const displayMessage = statusMessage || ssoFeedback?.message || '';
  const displayType = statusMessage ? statusType : ssoFeedback?.type || 'info';

  return (
    <div className="login-form-container">
      <div className="login-form__brand">
        <BrandLogo />
      </div>

      <header className="login-form__header">
        <div className="login-form__title-row">
          <h1 className="login-form__title">{AUTH_COPY.heading}</h1>
          <span className={`login-form__cloud-badge ${AWS_CONFIG_TYPE ? 'is-aws' : 'is-azure'}`}>
            {CLOUD_LABEL} · {AWS_CONFIG_TYPE ? 'Cognito' : 'Azure AD'}
          </span>
        </div>
        <p className="login-form__subtitle">{AUTH_COPY.subtitle}</p>
      </header>

      <Button
        type="button"
        variant="primary"
        fullWidth
        disabled={isSubmitting}
        onClick={handleSsoSignIn}
      >
        {isSubmitting ? 'Signing in…' : AUTH_COPY.ssoButtonLabel}
      </Button>

      <div className="login-form__divider" role="separator">
        <span>{AUTH_COPY.dividerLabel}</span>
      </div>

      <form className="login-form" onSubmit={handleCredentialsSubmit} noValidate>
        <InputField
          id="login-email"
          type="text"
          label={AUTH_COPY.emailLabel}
          placeholder={AUTH_COPY.emailPlaceholder}
          value={email}
          onChange={handleEmailChange}
          error={errors.email}
          autoComplete="username"
        />

        <InputField
          id="login-password"
          type="password"
          label={AUTH_COPY.passwordLabel}
          placeholder={AUTH_COPY.passwordPlaceholder}
          helperText={AUTH_COPY.passwordHelper}
          value={password}
          onChange={handlePasswordChange}
          error={errors.password}
          autoComplete="current-password"
        />

        {displayMessage && (
          <div
            className={`login-form__status ${displayType === 'error' ? 'login-form__status--error' : ''}`}
            role="status"
            aria-live="polite"
          >
            {displayMessage}
          </div>
        )}

        <div className="login-form__submit">
          <Button
            type="submit"
            variant="secondary"
            fullWidth
            disabled={isSubmitting}
          >
            {AUTH_COPY.submitButtonLabel}
          </Button>
        </div>
      </form>

      <p className="login-form__notice">{AUTH_COPY.securityNotice}</p>
    </div>
  );
}
