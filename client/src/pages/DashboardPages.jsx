import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useAuth from '../context/useAuth';

export default function DashboardPage({ title }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  async function handleLogout() {
    setError('');
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch {
      setError('Could not sign out. Please try again.');
    }
  }

  return (
    <main className="dashboard-page">
      <header className="dashboard-topbar">
        <div className="brand-mark">V<span>360</span></div>
        <span className="dashboard-company">Virtual Tech Services</span>
        <button className="logout-button" onClick={handleLogout} type="button">
          <LogOut size={17} /> Logout
        </button>
      </header>
      <section className="dashboard-content">
        <p className="eyebrow">SMART HR 360 / {title.toUpperCase()}</p>
        <h1>Welcome, {user.name}</h1>
        <p className="dashboard-subtitle">Your {title.toLowerCase()} workspace is ready.</p>
        <div className="profile-card">
          <div className="avatar">{user.firstName?.[0]}{user.lastName?.[0]}</div>
          <div>
            <h2>{user.name}</h2>
            <p>{user.email} <span>·</span> {user.employeeId}</p>
          </div>
          <span className="role-badge">{user.role.replace('_', ' ')}</span>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="coming-soon">
          <div className="coming-soon-dot" />
          <div><strong>{title} dashboard</strong><p>More tools for your day-to-day work are coming soon.</p></div>
        </div>
      </section>
    </main>
  );
}
