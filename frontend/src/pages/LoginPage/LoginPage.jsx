import { LoginForm } from '../../components/auth/LoginForm';
import { LoginShowcase } from '../../components/auth/LoginShowcase';
import './LoginPage.css';

export function LoginPage({ onAuthenticated, ssoFeedback }) {
  return (
    <main className="login-page">
      <section className="login-page__panel login-page__panel--form" aria-label="Sign in">
        <LoginForm onAuthenticated={onAuthenticated} ssoFeedback={ssoFeedback} />
      </section>

      <aside
        className="login-page__panel login-page__panel--showcase"
        aria-label="Platform capabilities"
      >
        <LoginShowcase />
      </aside>
    </main>
  );
}
