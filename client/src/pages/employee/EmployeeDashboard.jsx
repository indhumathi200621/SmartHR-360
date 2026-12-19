import { Activity, CalendarCheck, Clock3, Fingerprint, LogIn, LogOut, Timer, Umbrella } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../lib/api';
import { AttendanceDonut, TrendArea } from '../../components/DashboardCharts';
import { DashboardError, LoadingDashboard, PageHeading, Panel } from '../../components/DashboardUi';

function time(value) {
  return value ? new Date(value).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : '—';
}

export default function EmployeeDashboard() {
  const [data, setData] = useState(null);
  const [faceEnrolled, setFaceEnrolled] = useState(null);
  const [faceStatusError, setFaceStatusError] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get('/dashboard/employee')
      .then(({ data: result }) => { if (active) setData(result); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load your dashboard.'); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    api.get('/attendance/face/status')
      .then(({ data: status }) => { if (active) setFaceEnrolled(status.isEnrolled); })
      .catch(() => { if (active) setFaceStatusError('Unable to verify face enrollment status. Visit Attendance before checking in or out.'); });
    return () => { active = false; };
  }, []);

  const weeklyHours = useMemo(() => {
    if (!data) return [];
    return [...data.recentAttendance].reverse().map((row) => ({
      date: row.dateString,
      hours: Math.round((row.totalWorkingMinutes / 60) * 10) / 10,
    }));
  }, [data]);

  if (error) return <DashboardError message={error} />;
  if (!data) return <LoadingDashboard />;
  const monthly = data.monthlyAttendance;

  return (
    <div className="dashboard-page-content">
      <PageHeading eyebrow="SMART HR 360 / MY WORKSPACE" title="Your workday, in focus" description="A personal snapshot of attendance, shifts, and time off." action={<span className="live-date-pill"><span /> Personal overview</span>} />
      {(faceEnrolled === false || faceStatusError) && <div className="attendance-enrollment-required dashboard-face-enrollment-required" role="alert">
        <Fingerprint size={19} />
        <div><strong>{faceStatusError ? 'Face enrollment status unavailable' : 'Face enrollment required before attendance'}</strong><span>{faceStatusError || 'Complete face enrollment before your next check-in or check-out.'}</span></div>
        <Link className="inline-link" to="/attendance">{faceStatusError ? 'Check status' : 'Enroll now'} <span>→</span></Link>
      </div>}
      <div className="bento-grid employee-bento">
        <Panel title="Today’s attendance" subtitle="Check-in, check-out, and shift details" className="panel-shift-card">
          <div className="shift-time-grid">
            <div className="shift-time-card"><span><LogIn size={15} /> Check-in</span><strong>{time(data.today?.checkInTime)}</strong></div>
            <div className="shift-time-card"><span><LogOut size={15} /> Check-out</span><strong>{time(data.today?.checkOutTime)}</strong></div>
          </div>
          <div className="shift-summary"><span className="shift-icon"><Clock3 size={18} /></span><div><strong>{data.shift?.name || 'Shift not assigned'}</strong><span>{data.shift ? `${data.shift.startTime} – ${data.shift.endTime} · ${data.shift.graceMinutes} min grace` : 'Contact HR to confirm your shift'}</span></div><span className={`shift-status${data.today?.checkInTime ? ' checked-in' : ''}`}>{data.today?.checkOutTime ? 'Complete' : data.today?.checkInTime ? 'In progress' : 'Not started'}</span></div>
          <Link className="inline-link" to="/attendance">Go to attendance workspace <span>→</span></Link>
        </Panel>
        <Panel title="Leave balances" subtitle="Available days this year" className="panel-leave-balances">
          <div className="leave-balance-list">
            {data.leaveBalances.map((balance, index) => {
              const percentage = balance.allocated ? Math.min(100, (balance.remaining / balance.allocated) * 100) : 0;
              return <div className="leave-balance-row" key={balance.code}><div className="balance-title"><span className={`leave-code code-${balance.code.toLowerCase()}`}>{balance.code}</span><strong>{balance.name}</strong><span>{balance.remaining} <small>left</small></span></div><div className="balance-track"><span style={{ width: `${percentage}%`, transitionDelay: `${index * 100}ms` }} /></div><div className="balance-foot"><span>{balance.used} used</span><span>{balance.allocated} allocated</span></div></div>;
            })}
          </div>
          <Link className="inline-link" to="/leave">View leave overview <Umbrella size={14} /></Link>
        </Panel>
        <Panel title="Monthly attendance" subtitle={`${monthly.daysRecorded} days recorded this month`} className="panel-monthly-donut">
          <AttendanceDonut summary={monthly} compact />
        </Panel>
        <Panel title="Weekly working hours" subtitle="Recorded hours · recent days" className="panel-working-hours">
          <div className="hours-summary"><strong>{(monthly.workingMinutes / 60).toFixed(1)}<small>h</small></strong><span><Activity size={14} /> This month so far</span></div>
          <TrendArea data={weeklyHours} dataKey="hours" color="#14b8a6" label="Hours" />
        </Panel>
        <Panel title="Attendance summary" subtitle="This month" className="panel-attendance-stats">
          <div className="monthly-stats">
            <div><CalendarCheck size={17} /><strong>{monthly.present}</strong><span>Present</span></div>
            <div><Clock3 size={17} /><strong>{monthly.late}</strong><span>Late</span></div>
            <div><Timer size={17} /><strong>{monthly.onLeave}</strong><span>On leave</span></div>
          </div>
          <Link className="inline-link" to="/attendance">View attendance details <span>→</span></Link>
        </Panel>
      </div>
    </div>
  );
}
