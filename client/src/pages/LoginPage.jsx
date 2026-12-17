import { useState } from 'react';
import { Eye, EyeOff, LockKeyhole, Mail, MapPin, Sparkles, UserRound } from 'lucide-react';
import { Navigate, useNavigate } from 'react-router-dom';
import useAuth from '../context/useAuth';

const demoAccounts = [
  { title: 'HR Manager', email: 'priya.hr@virtualtechservices.com', initials: 'HR' },
  { title: 'Team Leader', email: 'karthik.tl@virtualtechservices.com', initials: 'TL' },
  { title: 'Employee', email: 'divya.emp@virtualtechservices.com', initials: 'EM' },
];

const destinations = {
  HR_MANAGER: '/hr',
  TEAM_LEADER: '/tl',
  EMPLOYEE: '/employee',
};
const CURRENT_YEAR = new Date().getFullYear();

function getErrorMessage(error) {
  return error.response?.data?.error || 'Unable to complete your request. Please try again.';
}

export default function LoginPage() {
  const { user, loading, login, activate } = useAuth();
  const navigate = useNavigate();
  const [isActivation, setIsActivation] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({ email: '', password: '', employeeId: '' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (loading) {
    return <main className="route-loading" aria-label="Loading account">Loading your workspace…</main>;
  }
  if (user) return <Navigate to={destinations[user.role] || '/login'} replace />;

  function updateField(event) {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
  }

  function fillDemo(account) {
    setForm((current) => ({ ...current, email: account.email, password: 'Password@123' }));
    setIsActivation(false);
    setError('');
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const currentUser = isActivation
        ? await activate({ employeeId: form.employeeId, email: form.email, password: form.password })
        : await login({ email: form.email, password: form.password });
      navigate(destinations[currentUser.role] || '/login', { replace: true });
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <div className={`auth-card${isActivation ? ' is-activation' : ''}`}>
        <section className="auth-form-panel">
          <div className="login-brand">
            <span className="login-logo-badge">
              <img src="/logo.jpeg" alt="SmartHR 360 logo" />
            </span>
            <span className="login-brand-name">SmartHR <strong>360</strong></span>
          </div>
          <p className="eyebrow">{isActivation ? 'YOUR WORKSPACE STARTS HERE' : 'WELCOME BACK'}</p>
          <h1>{isActivation ? 'Activate your account' : 'Sign in to SmartHR 360'}</h1>
          <p className="form-intro">
            {isActivation
              ? 'Use the employee details provided by your HR team.'
              : 'Manage your workday with confidence.'}
          </p>

          <form onSubmit={handleSubmit} className="auth-form">
            {isActivation && (
              <label className="field-label">
                Employee ID
                <span className="input-wrap">
                  <UserRound size={18} aria-hidden="true" />
                  <input
                    name="employeeId"
                    value={form.employeeId}
                    onChange={updateField}
                    placeholder="e.g. EMP004"
                    autoComplete="username"
                    required
                  />
                </span>
              </label>
            )}
            <label className="field-label">
              Corporate Email
              <span className="input-wrap">
                <Mail size={18} aria-hidden="true" />
                <input
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={updateField}
                  placeholder="you@virtualtechservices.com"
                  autoComplete="email"
                  required
                />
              </span>
            </label>
            <label className="field-label">
              {isActivation ? 'Set Password' : 'Password'}
              <span className="input-wrap">
                <LockKeyhole size={18} aria-hidden="true" />
                <input
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={form.password}
                  onChange={updateField}
                  placeholder={isActivation ? 'At least 8 characters' : 'Enter your password'}
                  autoComplete={isActivation ? 'new-password' : 'current-password'}
                  minLength={isActivation ? 8 : undefined}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </span>
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button type="submit" className="primary-button" disabled={submitting}>
              {submitting ? 'Please wait…' : isActivation ? 'Activate Account' : 'Sign In'}
            </button>
          </form>

          {!isActivation && (
            <div className="demo-section">
              <div className="demo-heading"><Sparkles size={15} /> Quick Demo Role Fill</div>
              <div className="demo-pills">
                {demoAccounts.map((account) => (
                  <button
                    type="button"
                    className="demo-pill"
                    key={account.email}
                    onClick={() => fillDemo(account)}
                    aria-label={`Fill ${account.title} demo credentials`}
                  >
                    <span>{account.initials}</span>{account.title}
                  </button>
                ))}
              </div>
              <p className="demo-password">Demo password: <strong>Password@123</strong></p>
            </div>
          )}

          <p className="office-note"><MapPin size={15} /> Virtual Tech Services • Ambattur, Chennai</p>
        </section>

        <aside className="auth-visual">
          <div className="visual-content">
            <div className="visual-icon"><Sparkles size={24} /></div>
            <p className="visual-kicker">SMART PEOPLE. SMARTER WORK.</p>
            <h2>{isActivation ? 'Already activated?' : 'New to SmartHR 360?'}</h2>
            <p>
              {isActivation
                ? 'Welcome back. Sign in to continue to your team workspace.'
                : 'Activate your employee account to get started with your workspace.'}
            </p>
            <button
              type="button"
              className="outline-button"
              onClick={() => {
                setIsActivation((value) => !value);
                setError('');
              }}
            >
              {isActivation ? 'Go to Sign In' : 'Activate Account'}
            </button>
            <div className="visual-dots" aria-hidden="true"><i /><i /><i /></div>
          </div>
        </aside>
      </div>
      <footer className="login-footer">© {CURRENT_YEAR} Virtual Tech Services <span>•</span> People-first, always.</footer>
    </main>
  );
}
