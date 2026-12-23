import { CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, KeyRound, LogOut, MapPin, Moon, Save, ShieldCheck, Sun, UserRound, LocateFixed, Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import useTheme from '../../context/useTheme';
import useAuth from '../../context/useAuth';
import api from '../../lib/api';
import { DashboardError, PageHeading } from '../../components/DashboardUi';
import MonthlyCalendarGrid, { toDateKey } from '../../components/MonthlyCalendarGrid';

const settingsTabs = [
  { id: 'profile', label: 'Profile', icon: UserRound },
  { id: 'security', label: 'Security', icon: KeyRound },
  { id: 'holidays', label: 'Holiday Calendar', icon: CalendarDays },
];

async function fetchHolidays() {
  const { data } = await api.get('/admin/holidays');
  return data;
}

export default function SettingsPage() {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isHr = user.role === 'HR_MANAGER';
  const tabs = isHr ? [...settingsTabs, { id: 'geofence', label: 'Office GPS & Geofence', icon: MapPin }] : settingsTabs;
  const currentTab = tabs.some((tab) => tab.id === searchParams.get('tab')) ? searchParams.get('tab') : 'profile';
  const [password, setPassword] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [passwordMessage, setPasswordMessage] = useState({ type: '', text: '' });
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [geofence, setGeofence] = useState(null);
  const [geofenceError, setGeofenceError] = useState('');
  const [officeForm, setOfficeForm] = useState({ latitude: '', longitude: '', geofenceRadiusMeters: '50' });
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [officeBusy, setOfficeBusy] = useState(false);
  const [officeMessage, setOfficeMessage] = useState({ type: '', text: '' });
  const [holidays, setHolidays] = useState([]);
  const [holidayError, setHolidayError] = useState('');
  const [holidaysLoading, setHolidaysLoading] = useState(true);
  const [holidayForm, setHolidayForm] = useState({ name: '', date: '', type: 'COMPANY' });
  const [holidayBusy, setHolidayBusy] = useState(false);
  const [holidayMessage, setHolidayMessage] = useState({ type: '', text: '' });
  const [monthDate, setMonthDate] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [logoutBusy, setLogoutBusy] = useState(false);
  const [logoutError, setLogoutError] = useState('');

  useEffect(() => {
    if (!isHr || currentTab !== 'geofence') return undefined;
    let active = true;
    api.get('/office')
      .then(({ data }) => {
        if (!active) return;
        setGeofence(data);
        setOfficeForm({
          latitude: data.latitude === null ? '' : String(data.latitude),
          longitude: data.longitude === null ? '' : String(data.longitude),
          geofenceRadiusMeters: String(data.geofenceRadiusMeters ?? 50),
        });
      })
      .catch((error) => { if (active) setGeofenceError(error.response?.data?.error || 'Unable to load office geofence details.'); });
    return () => { active = false; };
  }, [currentTab, isHr]);

  useEffect(() => {
    if (currentTab !== 'holidays') return undefined;
    let active = true;
    fetchHolidays()
      .then((data) => {
        if (!active) return;
        setHolidayError('');
        setHolidays(data);
      })
      .catch((error) => { if (active) setHolidayError(error.response?.data?.error || 'Unable to load the holiday calendar.'); })
      .finally(() => { if (active) setHolidaysLoading(false); });
    return () => { active = false; };
  }, [currentTab]);

  async function reloadHolidays() {
    const data = await fetchHolidays();
    setHolidays(data);
  }

  async function createHoliday(event) {
    event.preventDefault();
    setHolidayBusy(true);
    setHolidayMessage({ type: '', text: '' });
    try {
      await api.post('/admin/holidays', holidayForm);
      await reloadHolidays();
      setHolidayForm({ name: '', date: '', type: 'COMPANY' });
      setHolidayMessage({ type: 'success', text: 'Holiday added to the calendar.' });
    } catch (error) {
      setHolidayMessage({ type: 'error', text: error.response?.data?.error || 'Unable to add this holiday.' });
    } finally {
      setHolidayBusy(false);
    }
  }

  async function removeHoliday(holiday) {
    if (!window.confirm(`Remove ${holiday.name} from the holiday calendar?`)) return;
    setHolidayBusy(true);
    setHolidayMessage({ type: '', text: '' });
    try {
      await api.delete(`/admin/holidays/${holiday.id}`);
      await reloadHolidays();
      setHolidayMessage({ type: 'success', text: 'Holiday removed from the calendar.' });
    } catch (error) {
      setHolidayMessage({ type: 'error', text: error.response?.data?.error || 'Unable to remove this holiday.' });
    } finally {
      setHolidayBusy(false);
    }
  }

  async function loadTnHolidays() {
    setHolidayBusy(true);
    setHolidayMessage({ type: '', text: '' });
    try {
      const { data } = await api.post('/admin/holidays/seed-tn');
      await reloadHolidays();
      setHolidayMessage({ type: 'success', text: data.message });
    } catch (error) {
      setHolidayMessage({ type: 'error', text: error.response?.data?.error || 'Unable to load Tamil Nadu government holidays.' });
    } finally {
      setHolidayBusy(false);
    }
  }

  function changeTab(tab) {
    setSearchParams(tab === 'profile' ? {} : { tab });
  }

  async function handleLogout() {
    setLogoutError('');
    setLogoutBusy(true);
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch {
      setLogoutError('Could not sign out. Please try again.');
    } finally {
      setLogoutBusy(false);
    }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setPasswordMessage({ type: '', text: '' });
    if (password.newPassword !== password.confirmPassword) {
      setPasswordMessage({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    setPasswordBusy(true);
    try {
      const { data } = await api.put('/auth/change-password', {
        currentPassword: password.currentPassword,
        newPassword: password.newPassword,
      });
      setPasswordMessage({ type: 'success', text: data.message });
      setPassword({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (error) {
      setPasswordMessage({ type: 'error', text: error.response?.data?.error || 'Unable to update password. Please try again.' });
    } finally {
      setPasswordBusy(false);
    }
  }

  function useCurrentLocation() {
    setOfficeMessage({ type: '', text: '' });
    if (!navigator.geolocation) {
      setOfficeMessage({ type: 'error', text: 'GPS location is not available in this browser.' });
      return;
    }
    setOfficeBusy(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setOfficeForm((form) => ({
          ...form,
          latitude: coords.latitude.toFixed(7),
          longitude: coords.longitude.toFixed(7),
        }));
        setGpsAccuracy(coords.accuracy);
        setOfficeBusy(false);
      },
      (error) => {
        const messages = {
          1: 'Location permission was denied. Allow location access and try again.',
          2: 'Your current location could not be determined. Try again outdoors.',
          3: 'GPS lookup timed out. Please try again.',
        };
        setOfficeMessage({ type: 'error', text: messages[error.code] || 'Unable to retrieve your current GPS location.' });
        setOfficeBusy(false);
      },
      { enableHighAccuracy: true },
    );
  }

  async function saveOffice(event) {
    event.preventDefault();
    setOfficeMessage({ type: '', text: '' });
    const latitude = Number(officeForm.latitude);
    const longitude = Number(officeForm.longitude);
    const geofenceRadiusMeters = Number(officeForm.geofenceRadiusMeters);
    if (!officeForm.latitude.trim() || !officeForm.longitude.trim()) {
      setOfficeMessage({ type: 'error', text: 'Enter the office latitude and longitude.' });
      return;
    }
    setOfficeBusy(true);
    try {
      const { data } = await api.put('/office', { latitude, longitude, geofenceRadiusMeters });
      setGeofence(data);
      setOfficeForm({
        latitude: String(data.latitude),
        longitude: String(data.longitude),
        geofenceRadiusMeters: String(data.geofenceRadiusMeters),
      });
      setOfficeMessage({ type: 'success', text: 'Office geofence saved successfully.' });
    } catch (error) {
      setOfficeMessage({ type: 'error', text: error.response?.data?.error || 'Unable to save office geofence.' });
    } finally {
      setOfficeBusy(false);
    }
  }

  const mapUrl = geofence?.isConfigured
    ? `https://www.openstreetmap.org/?mlat=${geofence.latitude}&mlon=${geofence.longitude}#map=17/${geofence.latitude}/${geofence.longitude}`
    : '';
  const mapEmbedUrl = geofence?.isConfigured
    ? `https://www.openstreetmap.org/export/embed.html?bbox=${Number(geofence.longitude) - 0.006}%2C${Number(geofence.latitude) - 0.004}%2C${Number(geofence.longitude) + 0.006}%2C${Number(geofence.latitude) + 0.004}&layer=mapnik&marker=${geofence.latitude}%2C${geofence.longitude}`
    : '';
  const monthKey = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;
  const monthHolidays = holidays.filter((holiday) => toDateKey(holiday.date).startsWith(`${monthKey}-`));

  return (
    <div className="dashboard-page-content common-page-content">
      <PageHeading eyebrow="SMART HR 360 / PREFERENCES" title="Settings" description="Manage your profile, workspace appearance, and account security." />
      <div className="settings-layout">
        <nav className="settings-tabs" aria-label="Settings sections">
          {tabs.map(({ id, label, icon: Icon }) => <button key={id} type="button" className={`settings-tab${currentTab === id ? ' selected' : ''}`} onClick={() => changeTab(id)}><Icon size={17} /><span>{label}</span></button>)}
        </nav>
        <section className="settings-panel">
          {currentTab === 'profile' && (
            <div className="settings-section">
              <div className="settings-section-heading"><div><h2>Profile details</h2><p>Your account information and display preferences.</p></div></div>
              <div className="profile-details-grid">
                <ProfileField label="Full name" value={user.name} />
                <ProfileField label="Employee ID" value={user.employeeId} />
                <ProfileField label="Work email" value={user.email?.toLowerCase() || ''} className="profile-email-field" />
                <ProfileField label="Designation" value={user.designation || 'Not specified'} />
                <ProfileField label="Phone" value={user.phone || 'Not specified'} />
                <ProfileField label="Role" value={user.role.replaceAll('_', ' ')} />
              </div>
              <div className="theme-setting-row"><span className="theme-setting-icon">{theme === 'dark' ? <Moon size={18} /> : <Sun size={18} />}</span><div><strong>Appearance</strong><span>Choose the theme for your workspace.</span></div><div className="theme-segment"><button type="button" className={theme === 'light' ? 'selected' : ''} onClick={() => setTheme('light')}><Sun size={14} /> Light</button><button type="button" className={theme === 'dark' ? 'selected' : ''} onClick={() => setTheme('dark')}><Moon size={14} /> Dark</button></div></div>
              <div className="profile-signout-row">
                <div><strong>Sign out</strong><span>End your SmartHR 360 session on this device.</span></div>
                <button className="settings-signout-button" type="button" onClick={handleLogout} disabled={logoutBusy}><LogOut size={16} />{logoutBusy ? 'Signing out…' : 'Sign Out / Logout'}</button>
              </div>
              {logoutError && <p className="form-feedback error" role="alert">{logoutError}</p>}
            </div>
          )}
          {currentTab === 'security' && (
            <div className="settings-section">
              <div className="settings-section-heading"><div><h2>Change password</h2><p>Keep your account protected with a strong password.</p></div><span className="security-badge"><ShieldCheck size={14} /> Secure</span></div>
              <form className="password-form" onSubmit={handlePasswordSubmit}>
                <label className="settings-field">Current password<input type="password" autoComplete="current-password" required value={password.currentPassword} onChange={(event) => setPassword({ ...password, currentPassword: event.target.value })} /></label>
                <label className="settings-field">New password<input type="password" autoComplete="new-password" minLength={8} required value={password.newPassword} onChange={(event) => setPassword({ ...password, newPassword: event.target.value })} /><small>Use at least 8 characters.</small></label>
                <label className="settings-field">Confirm new password<input type="password" autoComplete="new-password" minLength={8} required value={password.confirmPassword} onChange={(event) => setPassword({ ...password, confirmPassword: event.target.value })} /></label>
                {passwordMessage.text && <p className={`form-feedback ${passwordMessage.type}`} role={passwordMessage.type === 'error' ? 'alert' : 'status'}>{passwordMessage.type === 'success' && <CheckCircle2 size={15} />}{passwordMessage.text}</p>}
                <button className="primary-button password-submit" type="submit" disabled={passwordBusy}>{passwordBusy ? 'Updating…' : 'Update password'}</button>
              </form>
            </div>
          )}
          {currentTab === 'holidays' && (
            <div className="settings-section">
              <div className="settings-section-heading"><div><h2>Holiday calendar</h2><p>View government and company holidays. Holiday dates are excluded from attendance absence calculations.</p></div><CalendarDays size={18} /></div>
              {isHr && <div className="holiday-admin-actions">
                <form className="holiday-create-form" onSubmit={createHoliday}>
                  <label className="settings-field">Title<input required maxLength={120} value={holidayForm.name} onChange={(event) => setHolidayForm({ ...holidayForm, name: event.target.value })} placeholder="Holiday name" /></label>
                  <label className="settings-field">Date<input required type="date" value={holidayForm.date} onChange={(event) => setHolidayForm({ ...holidayForm, date: event.target.value })} /></label>
                  <label className="settings-field">Type<select value={holidayForm.type} onChange={(event) => setHolidayForm({ ...holidayForm, type: event.target.value })}><option value="COMPANY">Company</option><option value="GOVT">Govt</option></select></label>
                  <button className="primary-button" type="submit" disabled={holidayBusy}><Plus size={15} />{holidayBusy ? 'Saving…' : 'Add Holiday'}</button>
                </form>
                <button className="secondary-button holiday-seed-button" type="button" onClick={loadTnHolidays} disabled={holidayBusy}><CalendarDays size={15} />Load TN Govt Holidays (2026)</button>
              </div>}
              {holidayMessage.text && <p className={`form-feedback ${holidayMessage.type}`} role={holidayMessage.type === 'error' ? 'alert' : 'status'}>{holidayMessage.text}</p>}
              {holidayError ? <DashboardError message={holidayError} /> : holidaysLoading ? <div className="settings-loading">Loading holiday calendar…</div> : (
                <div className="holiday-calendar-content">
                  <div className="holiday-month-heading">
                    <button className="employee-icon-button" type="button" aria-label="Previous month" onClick={() => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1))}><ChevronLeft size={17} /></button>
                    <div><h3>{new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric' }).format(monthDate)}</h3><span>Sunday weekly off</span></div>
                    <button className="employee-icon-button" type="button" aria-label="Next month" onClick={() => setMonthDate(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1))}><ChevronRight size={17} /></button>
                  </div>
                  <MonthlyCalendarGrid month={monthDate} holidays={holidays} />
                  <div className="holiday-calendar-legend"><span><i className="holiday-govt" />Govt holiday</span><span><i className="holiday-company" />Company holiday</span><span><i className="holiday-weekly-off" />Weekly off</span></div>
                  <div className="public-holiday-list">
                    <h3>{new Intl.DateTimeFormat('en-IN', { month: 'long' }).format(monthDate)} holidays</h3>
                    {monthHolidays.map((holiday) => (
                      <article key={holiday.id}>
                        <span className={`public-holiday-date holiday-${holiday.type === 'GOVT' ? 'govt' : 'company'}`}>{new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(holiday.date))}</span>
                        <div><strong>{holiday.name}</strong><small>{new Intl.DateTimeFormat('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(holiday.date))}</small>{holiday.description && <p>{holiday.description}</p>}</div>
                        <span className={`holiday-type-badge holiday-${holiday.type === 'GOVT' ? 'govt' : 'company'}`}>{holiday.type === 'GOVT' ? 'Govt' : 'Company'}</span>
                        {isHr && <button className="holiday-delete-button" type="button" onClick={() => removeHoliday(holiday)} disabled={holidayBusy} aria-label={`Delete ${holiday.name}`} title="Delete holiday"><Trash2 size={15} /></button>}
                      </article>
                    ))}
                    {!monthHolidays.length && <div className="settings-loading">No holidays this month.</div>}
                  </div>
                </div>
              )}
            </div>
          )}
          {currentTab === 'geofence' && isHr && (
            <div className="settings-section">
              <div className="settings-section-heading"><div><h2>Office GPS & geofence</h2><p>Configure the attendance boundary for your Virtual Tech Services office.</p><small className="office-reference-note">Ram Nagar, Thirumoorthy Street (behind Rakki Cinemas), Ambattur, Chennai - 600053, Tamil Nadu · Coordinate reference: 13.1241128, 80.1469252</small></div><span className="security-badge"><MapPin size={14} /> HR only</span></div>
              {geofenceError ? <DashboardError message={geofenceError} /> : !geofence ? <div className="settings-loading">Loading office configuration…</div> : (
                <div className="office-configuration">
                  <div className="office-summary-card">
                    <span className="geofence-settings-icon"><MapPin size={20} /></span>
                  <div className="office-summary-copy"><strong>Virtual Tech Services</strong><span>Ram Nagar, Thirumoorthy Street (behind Rakki Cinemas), Ambattur, Chennai - 600053, Tamil Nadu</span></div>
                    <span className={`office-status-badge${geofence.isConfigured ? ' configured' : ''}`}>
                      <i />{geofence.isConfigured ? `Configured • ${geofence.geofenceRadiusMeters}m Strict Geofence` : 'Not Configured Yet'}
                    </span>
                  </div>
                  <form className="office-config-form" onSubmit={saveOffice}>
                    <div className="office-form-heading"><div><h3>Office coordinates</h3><p>Use your current GPS location or enter coordinates manually.</p></div><button className="secondary-button" type="button" onClick={useCurrentLocation} disabled={officeBusy}><LocateFixed size={15} />{officeBusy ? 'Getting location…' : 'Use My Current GPS Location'}</button></div>
                    <div className="office-coordinate-grid">
                      <label className="settings-field">Latitude<input type="number" step="any" min="-90" max="90" required value={officeForm.latitude} onChange={(event) => { setOfficeForm({ ...officeForm, latitude: event.target.value }); setGpsAccuracy(null); }} placeholder="e.g. 13.1143" /></label>
                      <label className="settings-field">Longitude<input type="number" step="any" min="-180" max="180" required value={officeForm.longitude} onChange={(event) => { setOfficeForm({ ...officeForm, longitude: event.target.value }); setGpsAccuracy(null); }} placeholder="e.g. 80.1548" /></label>
                      <label className="settings-field">Geofence radius (meters)<input type="number" min="1" step="1" required value={officeForm.geofenceRadiusMeters} onChange={(event) => setOfficeForm({ ...officeForm, geofenceRadiusMeters: event.target.value })} /></label>
                    </div>
                    {gpsAccuracy !== null && <p className="gps-accuracy">GPS accuracy: <strong>±{Math.round(gpsAccuracy)} m</strong></p>}
                    {officeMessage.text && <p className={`form-feedback ${officeMessage.type}`} role={officeMessage.type === 'error' ? 'alert' : 'status'}>{officeMessage.type === 'success' && <CheckCircle2 size={15} />}{officeMessage.text}</p>}
                    <button className="primary-button office-save-button" type="submit" disabled={officeBusy}><Save size={15} />{officeBusy ? 'Saving…' : 'Save office geofence'}</button>
                  </form>
                  {geofence.isConfigured && <div className="office-map-preview"><div className="office-map-heading"><div><h3>Location preview</h3><p>{geofence.latitude}, {geofence.longitude}</p></div><a href={mapUrl} target="_blank" rel="noreferrer">OpenStreetMap <MapPin size={13} /></a></div><iframe title="Virtual Tech Services office location map" src={mapEmbedUrl} loading="lazy" /></div>}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function ProfileField({ label, value, className = '' }) {
  return <div className={`profile-field${className ? ` ${className}` : ''}`}><span>{label}</span><strong>{value}</strong></div>;
}
