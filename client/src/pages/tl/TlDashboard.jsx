import { Activity, CalendarCheck, Clock3, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../../lib/api';
import { AttendanceDonut, TrendBars } from '../../components/DashboardCharts';
import { DashboardError, KpiCard, LoadingDashboard, PageHeading, Panel, StatusChip } from '../../components/DashboardUi';

export default function TlDashboard() {
  const [data, setData] = useState(null);
  const [own, setOwn] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([api.get('/dashboard/tl'), api.get('/dashboard/employee')])
      .then(([teamResult, ownResult]) => {
        if (active) {
          setData(teamResult.data);
          setOwn(ownResult.data);
        }
      })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load team dashboard.'); });
    return () => { active = false; };
  }, []);

  if (error) return <DashboardError message={error} />;
  if (!data || !own) return <LoadingDashboard />;

  return (
    <div className="dashboard-page-content">
      <PageHeading eyebrow="SMART HR 360 / TEAM OVERVIEW" title="Your team, at a glance" description="Keep an eye on attendance, check-ins, and reviews across your team." action={<span className="live-date-pill"><span /> Live team view</span>} />
      <div className="kpi-grid">
        <KpiCard label="Assigned team members" value={data.teamSize} note={data.teams.map((team) => team.name).join(' · ') || 'No active team assigned'} icon={Users} />
        <KpiCard label="Present today" value={data.attendance.present} note={`${data.attendance.late} late · ${data.attendance.onLeave} on leave`} icon={CalendarCheck} tone="green" delay={0.06} />
        <KpiCard label="Leave reviews" value={data.pendingTlReviews} note="Waiting for your review" icon={Clock3} tone="amber" delay={0.12} />
      </div>
      <div className="bento-grid tl-bento">
        <Panel title="Team attendance" subtitle="Assigned members only · today" className="panel-attendance">
          <AttendanceDonut summary={data.attendance} />
        </Panel>
        <Panel title="My check-in" subtitle="Your own attendance status" className="panel-own-checkin">
          <div className="own-checkin-card">
            <div className="own-checkin-icon"><Activity size={21} /></div>
            <div><strong>{own.today?.checkInTime ? new Date(own.today.checkInTime).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : 'Not checked in'}</strong><span>{own.today?.checkOutTime ? 'Checked out' : own.today?.checkInTime ? 'You’re currently checked in' : 'Start your day when you’re ready'}</span></div>
            <StatusChip status={own.today?.status} />
          </div>
          <Link className="inline-link" to="/attendance">Open attendance workspace <span>→</span></Link>
        </Panel>
        <Panel title="Team members today" subtitle={`${data.members.length} assigned members`} className="panel-team-list">
          <div className="team-member-list">
            {data.members.slice(0, 6).map((member) => (
              <div className="team-member-row" key={member.id}>
                <span className="member-avatar">{member.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span>
                <div className="member-details"><strong>{member.name}</strong><span>{member.designation || 'Team member'}</span></div>
                <StatusChip status={member.attendance?.status} />
              </div>
            ))}
            {!data.members.length && <p className="empty-state">No active team members are assigned yet.</p>}
            {data.members.length > 6 && <span className="list-footnote">Showing 6 of {data.members.length} assigned members</span>}
          </div>
        </Panel>
        <Panel title="Team weekly trend" subtitle="Daily attendance · last 7 days" className="panel-team-trend">
          <TrendBars data={data.trend} />
        </Panel>
        <Panel title="Leave reviews" subtitle="Requests from your assigned team" className="panel-team-approvals">
          <div className="approval-count">{data.pendingTlReviews}<span>requests waiting for a recommendation</span></div>
          <Link className="approval-link" to="/leave">Open leave overview <span>→</span></Link>
        </Panel>
      </div>
    </div>
  );
}
