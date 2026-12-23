import { Activity, ArrowUpRight, CalendarCheck, CalendarDays, Clock3, MapPin, ShieldCheck, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../lib/api';
import { AttendanceDonut, TrendArea } from '../../components/DashboardCharts';
import { DashboardError, KpiCard, LoadingDashboard, PageHeading, Panel, QuickAction } from '../../components/DashboardUi';
import MonthlyCalendarGrid, { toDateKey } from '../../components/MonthlyCalendarGrid';

export default function HrDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [holidays, setHolidays] = useState([]);
  const [holidayError, setHolidayError] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/dashboard/hr')
      .then(({ data: result }) => { if (active) setData(result); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load HR dashboard.'); });
    api.get('/admin/holidays')
      .then(({ data: result }) => { if (active) setHolidays(result); })
      .catch((requestError) => { if (active) setHolidayError(requestError.response?.data?.error || 'Unable to load upcoming holidays.'); });
    return () => { active = false; };
  }, []);

  if (error) return <DashboardError message={error} />;
  if (!data) return <LoadingDashboard />;
  const today = toDateKey(new Date());
  const month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const upcomingHolidays = holidays.filter((holiday) => toDateKey(holiday.date) >= today).slice(0, 4);
  const officeLabel = data.geofence.officeAddress?.toLowerCase().includes('ambattur')
    ? 'Ambattur office'
    : data.geofence.officeName || 'Office location';

  return (
    <div className="dashboard-page-content">
      <PageHeading eyebrow="SMART HR 360 / PEOPLE ANALYTICS" title="Good morning, HR" description="A clear view of your people, attendance, and approvals." action={<span className="live-date-pill"><span /> Today · Chennai, India</span>} />
      <div className="kpi-grid">
        <KpiCard label="Active staff" value={data.totalActiveStaff} note="HR, team leaders & employees" icon={Users} tone="indigo" />
        <KpiCard label="Present today" value={data.attendance.present} note={`${data.attendance.late} arrived late`} icon={CalendarCheck} tone="green" delay={0.06} />
        <KpiCard label="On leave" value={data.attendance.onLeave} note={`${data.attendance.absent} unaccounted today`} icon={Clock3} tone="amber" delay={0.12} />
      </div>
      <div className="bento-grid hr-bento">
        <Panel title="Today’s attendance" subtitle="Company-wide · active employees" className="panel-attendance">
          <AttendanceDonut summary={data.attendance} />
        </Panel>
        <Panel title="Office geofence" subtitle="Attendance location verification" className="panel-geofence">
          <div className="geofence-card">
            <div className={`geofence-symbol${data.geofence.isConfigured ? '' : ' is-unconfigured'}`}><MapPin size={22} /></div>
            <div className="geofence-status"><strong>{officeLabel}</strong><span>{data.geofence.isConfigured ? 'Coordinates verified' : 'Coordinates not configured'}</span></div>
            <span className={`geofence-badge${data.geofence.isConfigured ? ' configured' : ''}`}><ShieldCheck size={14} />{data.geofence.isConfigured ? 'Active' : 'Setup needed'}</span>
          </div>
          <div className="geofence-meta"><span>Allowed radius</span><strong>{data.geofence.geofenceRadiusMeters ?? '—'} m</strong></div>
          <Link className="inline-link" to="/settings?tab=geofence">Manage office GPS <ArrowUpRight size={14} /></Link>
        </Panel>
        <Panel title="Attendance trend" subtitle="Present employees · last 7 days" className="panel-trend">
          <TrendArea data={data.trend} />
        </Panel>
        <Panel title="Pending HR approvals" subtitle="Leave requests recommended by team leads" className="panel-approvals">
          <div className="approval-count">{data.pendingHrApprovals}<span>requests need your review</span></div>
          <Link className="approval-link" to="/leave">Review leave requests <ArrowUpRight size={16} /></Link>
        </Panel>
        <Panel title="Quick actions" subtitle="Frequently used tools" className="panel-quick-actions">
          <div className="quick-action-list">
            <QuickAction href="/attendance" icon={Activity} label="Attendance workspace" detail="Camera & GPS check" />
            <QuickAction href="/leave" icon={CalendarCheck} label="Leave overview" detail="Review team requests" />
            <QuickAction href="/settings" icon={ShieldCheck} label="Workspace settings" detail="Profile & security" />
          </div>
        </Panel>
        <Panel title="Monthly calendar" subtitle="Today and upcoming holidays" className="panel-hr-calendar" action={<Link className="inline-link" to="/settings?tab=holidays">Manage <ArrowUpRight size={13} /></Link>}>
          {holidayError ? <p className="hr-calendar-error" role="alert">{holidayError}</p> : (
            <>
              <MonthlyCalendarGrid month={month} holidays={holidays} compact />
              <div className="hr-upcoming-holidays">
                <strong>Upcoming holidays</strong>
                {upcomingHolidays.length ? upcomingHolidays.map((holiday) => (
                  <div key={holiday.id}>
                    <span>{new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', timeZone: 'UTC' }).format(new Date(holiday.date))}</span>
                    <strong>{holiday.name}</strong>
                    <i className={`holiday-${holiday.type === 'GOVT' ? 'govt' : 'company'}`}>{holiday.type === 'GOVT' ? 'Govt' : 'Company'}</i>
                  </div>
                )) : <p>No upcoming holidays.</p>}
              </div>
            </>
          )}
        </Panel>
      </div>
    </div>
  );
}
