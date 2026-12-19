import { AnimatePresence, motion } from 'framer-motion';
import {
  Bell, CalendarDays, Camera, ChevronLeft, ChevronRight, LayoutDashboard, LogOut, Settings, Users, X,
  BarChart3, ClipboardList, CheckCheck, AlertCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import useAuth from '../context/useAuth';
import ThemeToggle from './ThemeToggle';
import api from '../lib/api';

const roleHome = {
  HR_MANAGER: '/hr',
  TEAM_LEADER: '/tl',
  EMPLOYEE: '/employee',
};

const roleLabel = {
  HR_MANAGER: 'HR Manager',
  TEAM_LEADER: 'Team Leader',
  EMPLOYEE: 'Employee',
};

function NotificationPanel({ notifications, unreadCount, error, markRead, markAllRead, onClose }) {
  return (
    <div className="notification-panel">
      <div className="notification-panel-heading">
        <div><strong>Notifications</strong><small>{unreadCount ? `${unreadCount} unread` : 'You’re all caught up'}</small></div>
        {unreadCount > 0 && <button className="notification-read-all" type="button" onClick={markAllRead}><CheckCheck size={13} /> Mark all as read</button>}
        <button className="popover-close" type="button" onClick={onClose} aria-label="Close notifications"><X size={15} /></button>
      </div>
      {error && <p className="notification-error" role="alert"><AlertCircle size={13} />{error}</p>}
      <div className="notification-list">
        {notifications.map((notification) => (
          <button
            className={`notification-item${notification.readAt ? '' : ' unread'}`}
            key={notification.id}
            type="button"
            onClick={() => markRead(notification)}
          >
            <span className={`notification-type-icon type-${notification.type.toLowerCase()}`}><Bell size={14} /></span>
            <span className="notification-item-copy">
              <strong>{notification.title}</strong>
              <small>{notification.message}</small>
              <time dateTime={notification.createdAt}>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(notification.createdAt))}</time>
            </span>
            {!notification.readAt && <i aria-label="Unread" />}
          </button>
        ))}
        {!notifications.length && !error && <div className="notification-empty"><Bell size={19} /><span>No notifications yet.</span></div>}
      </div>
    </div>
  );
}

const navItems = [
  { label: 'Dashboard', icon: LayoutDashboard, pathKey: 'home' },
  { label: 'Mark Attendance', icon: Camera, path: '/attendance' },
  { label: 'Leave', icon: CalendarDays, path: '/leave' },
  { label: 'Employees', mobileLabel: 'Employees', icon: Users, path: '/employees', roles: ['HR_MANAGER'] },
  { label: 'My Team', mobileLabel: 'My Team', icon: Users, path: '/employees', roles: ['TEAM_LEADER'] },
  { label: 'Reports', mobileLabel: 'Reports', icon: BarChart3, path: '/reports', roles: ['HR_MANAGER', 'TEAM_LEADER'] },
  { label: 'Operations', mobileLabel: 'Shifts', icon: ClipboardList, path: '/operations', roles: ['HR_MANAGER'] },
  { label: 'Settings', icon: Settings, path: '/settings' },
];

export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [clock, setClock] = useState({ date: '', time: '' });
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [logoutError, setLogoutError] = useState('');
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationError, setNotificationError] = useState('');
  const home = roleHome[user.role] || '/employee';
  const initials = `${user.firstName?.[0] || ''}${user.lastName?.[0] || ''}`;

  useEffect(() => {
    const updateClock = () => {
      const current = new Date();
      const date = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(current);
      const time = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(current);
      setClock({ date, time });
    };
    updateClock();
    const timer = window.setInterval(updateClock, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    async function refreshNotifications() {
      try {
        const { data } = await api.get('/notifications');
        if (!active) return;
        setNotifications(data.notifications);
        setUnreadCount(data.unreadCount);
        setNotificationError('');
      } catch (error) {
        if (active) setNotificationError(error.response?.data?.error || 'Unable to load notifications.');
      }
    }
    refreshNotifications();
    const timer = window.setInterval(refreshNotifications, 30_000);
    window.addEventListener('focus', refreshNotifications);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', refreshNotifications);
    };
  }, []);

  async function handleLogout() {
    setLogoutError('');
    try {
      await logout();
      navigate('/login', { replace: true });
    } catch {
      setLogoutError('Could not sign out. Please try again.');
    }
  }

  async function markNotificationRead(notification) {
    if (notification.readAt) return;
    try {
      await api.patch(`/notifications/${notification.id}/read`);
      setNotifications((current) => current.map((item) => item.id === notification.id ? { ...item, readAt: new Date().toISOString() } : item));
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch (error) {
      setNotificationError(error.response?.data?.error || 'Unable to mark this notification as read.');
    }
  }

  async function markAllNotificationsRead() {
    try {
      await api.patch('/notifications/read-all');
      const readAt = new Date().toISOString();
      setNotifications((current) => current.map((item) => ({ ...item, readAt: item.readAt || readAt })));
      setUnreadCount(0);
      setNotificationError('');
    } catch (error) {
      setNotificationError(error.response?.data?.error || 'Unable to mark notifications as read.');
    }
  }

  function notificationPanel() {
    return (
      <NotificationPanel
        notifications={notifications}
        unreadCount={unreadCount}
        error={notificationError}
        markRead={markNotificationRead}
        markAllRead={markAllNotificationsRead}
        onClose={() => setNotificationsOpen(false)}
      />
    );
  }

  function renderNav(mobile = false) {
    return navItems.filter((item) => !item.roles || item.roles.includes(user.role)).map((item) => {
      const active = item.pathKey === 'home'
        ? location.pathname === home
        : location.pathname === item.path;
      const path = item.pathKey === 'home' ? home : item.path;
      return (
        <NavLink
          key={item.label}
          to={path}
          className={`app-nav-link${active ? ' active' : ''}${mobile ? ' mobile-nav-link' : ''}`}
          aria-label={item.label}
          title={item.label}
          onClick={() => setNotificationsOpen(false)}
        >
          <item.icon size={19} strokeWidth={1.8} />
          <span>{mobile ? item.mobileLabel || (item.label === 'Mark Attendance' ? 'Attend' : item.label) : item.label}</span>
          {item.label === 'Mark Attendance' && !mobile && <span className="nav-live-dot" />}
        </NavLink>
      );
    });
  }

  return (
    <div className="app-shell">
      <aside className={`app-sidebar${collapsed ? ' is-collapsed' : ''}`}>
        <div className="sidebar-brand">
          <img src="/logo.jpeg" alt="SmartHR 360" />
          {!collapsed && <div><strong>SmartHR 360</strong><span>Virtual Tech Services</span></div>}
        </div>
        <div className={`sidebar-role${collapsed ? ' collapsed-role' : ''}`}>
          <span className="role-indicator" />
          {!collapsed && <span>{roleLabel[user.role] || user.role}</span>}
        </div>
        <nav className="sidebar-nav" aria-label="Main navigation">{renderNav()}</nav>
        <button className="collapse-sidebar" type="button" onClick={() => setCollapsed((value) => !value)}>
          {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />}
          {!collapsed && <span>Collapse menu</span>}
        </button>
        <div className="sidebar-footer">
          <div className="sidebar-avatar">{initials}</div>
          {!collapsed && <div className="sidebar-user"><strong>{user.name}</strong><span>{user.designation || roleLabel[user.role]}</span></div>}
        </div>
      </aside>

      <div className="app-main">
        <header className="app-header desktop-header">
          <div><span className="header-date">{clock.date}</span><strong className="ist-clock">{clock.time} <span>IST</span></strong></div>
          <div className="header-actions">
            <button className="icon-button notification-button" type="button" onClick={() => setNotificationsOpen((value) => !value)} aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}>
              <Bell size={18} />{unreadCount > 0 && <i>{unreadCount > 9 ? '9+' : unreadCount}</i>}
            </button>
            <ThemeToggle />
            <div className="header-user"><span className="header-avatar">{initials}</span><div><strong>{user.name}</strong><span>{roleLabel[user.role]}</span></div></div>
            <button className="logout-button app-logout" onClick={handleLogout} type="button"><LogOut size={16} /> Logout</button>
          </div>
          <AnimatePresence>
            {notificationsOpen && (
              <motion.div className="notification-popover" initial={{ opacity: 0, y: -7 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -7 }}>
                {notificationPanel()}
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        <header className="mobile-header">
          <div className="mobile-brand"><img src="/logo.jpeg" alt="" /><span>SmartHR <b>360</b></span></div>
          <div className="mobile-header-actions">
            <ThemeToggle />
            <button className="icon-button notification-button" type="button" onClick={() => setNotificationsOpen((value) => !value)} aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}><Bell size={18} />{unreadCount > 0 && <i>{unreadCount > 9 ? '9+' : unreadCount}</i>}</button>
            <button className="icon-button mobile-logout-button" type="button" onClick={handleLogout} aria-label="Log out" title="Log out"><LogOut size={18} /></button>
          </div>
          <AnimatePresence>
            {notificationsOpen && <motion.div className="notification-popover mobile-notification" initial={{ opacity: 0, y: -7 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -7 }}>{notificationPanel()}</motion.div>}
          </AnimatePresence>
        </header>

        <main className="app-content">
          <AnimatePresence mode="wait">
            <motion.div
              key={location.pathname}
              className="route-transition"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
            >
              <Outlet />
            </motion.div>
          </AnimatePresence>
          {logoutError && <p className="layout-error" role="alert">{logoutError}</p>}
        </main>
        <nav className="mobile-bottom-nav" aria-label="Mobile navigation">{renderNav(true)}</nav>
      </div>
    </div>
  );
}
