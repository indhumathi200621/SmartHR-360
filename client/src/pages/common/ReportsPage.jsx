import { motion } from 'framer-motion';
import {
  Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { AlertCircle, BarChart3, CalendarDays, Download, Printer, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import useAuth from '../../context/useAuth';
import api from '../../lib/api';
import { PageHeading } from '../../components/DashboardUi';

const REPORT_OPTIONS = [
  ['daily', 'Daily Attendance'],
  ['monthly', 'Monthly Attendance'],
  ['late', 'Late Arrivals'],
  ['absent', 'Absences'],
  ['leave', 'Leave Utilization'],
  ['corrections', 'Attendance Corrections'],
  ['gps-failures', 'GPS Verification Failures'],
  ['face-failures', 'Face Verification Failures'],
  ['attendance-percentage', 'Monthly Attendance %'],
];

function getIstDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function rangeStart(date) {
  return `${date.slice(0, 7)}-01`;
}

function formatColumn(value) {
  return value.replaceAll(/([A-Z])/g, ' $1').replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function chartPresentation(type, report) {
  if (type === 'monthly' || type === 'attendance-percentage') {
    return {
      data: report.monthly.map((item) => ({ ...item, name: item.label })),
      line: type === 'attendance-percentage',
      bars: type === 'attendance-percentage' ? [] : [
        ['attendedDays', 'Attended', '#6366f1'],
        ['lateDays', 'Late', '#f59e0b'],
        ['absentDays', 'Absent', '#ef4444'],
      ],
    };
  }
  const metric = {
    daily: ['attendedDays', 'Attended days', '#6366f1'],
    late: ['lateDays', 'Late days', '#f59e0b'],
    absent: ['absentDays', 'Absent days', '#ef4444'],
    leave: ['leaveDays', 'Leave days', '#14b8a6'],
    corrections: ['correctionsCount', 'Corrections', '#8b5cf6'],
    'gps-failures': ['gpsFailures', 'GPS failures', '#ef4444'],
    'face-failures': ['faceFailures', 'Face failures', '#f97316'],
  }[type] || ['attendancePercentage', 'Attendance %', '#6366f1'];
  return {
    data: report.employees.slice().sort((a, b) => (b[metric[0]] || 0) - (a[metric[0]] || 0)).slice(0, 15).map((item) => ({ ...item, name: item.name.split(' ')[0] })),
    line: false,
    bars: [[...metric]],
  };
}

export default function ReportsPage() {
  const { user } = useAuth();
  const isHr = user.role === 'HR_MANAGER';
  const today = useMemo(() => getIstDate(), []);
  const [filters, setFilters] = useState({
    from: rangeStart(today),
    to: today,
    type: 'daily',
    teamId: '',
    departmentId: '',
  });
  const [report, setReport] = useState(null);
  const [teams, setTeams] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');

  const fetchReport = useCallback(async (nextFilters = filters) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/reports/summary', {
        params: {
          from: nextFilters.from,
          to: nextFilters.to,
          type: nextFilters.type,
          ...(nextFilters.teamId ? { teamId: nextFilters.teamId } : {}),
          ...(nextFilters.departmentId ? { departmentId: nextFilters.departmentId } : {}),
        },
      });
      setReport(data);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load the selected report.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    let active = true;
    api.get('/reports/summary', { params: { from: rangeStart(today), to: today, type: 'daily' } })
      .then(({ data }) => { if (active) setReport(data); })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load reports.'); })
      .finally(() => { if (active) setLoading(false); });
    if (isHr) {
      Promise.all([api.get('/teams'), api.get('/teams/departments')])
        .then(([teamResponse, departmentResponse]) => {
          if (!active) return;
          setTeams(teamResponse.data);
          setDepartments(departmentResponse.data);
        })
        .catch((requestError) => {
          if (active) setError(requestError.response?.data?.error || 'Unable to load report filters.');
        });
    }
    return () => { active = false; };
  }, [isHr, today]);

  const presentation = useMemo(() => report ? chartPresentation(filters.type, report) : { data: [], bars: [], line: false }, [filters.type, report]);
  const tableColumns = useMemo(() => report?.rows?.length ? Object.keys(report.rows[0]) : [], [report]);
  const reportTitle = REPORT_OPTIONS.find(([value]) => value === filters.type)?.[1] || 'Attendance report';

  async function exportCsv() {
    setExporting(true);
    setError('');
    try {
      const { data } = await api.get('/reports/export/csv', {
        params: {
          ...filters,
          ...(filters.teamId ? {} : { teamId: undefined }),
          ...(filters.departmentId ? {} : { departmentId: undefined }),
        },
        responseType: 'blob',
      });
      const url = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `smarthr-${filters.type}-${filters.from}-${filters.to}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to export CSV.');
    } finally {
      setExporting(false);
    }
  }

  function runReport(event) {
    event.preventDefault();
    fetchReport(filters);
  }

  return (
    <div className="dashboard-page-content common-page-content reports-page">
      <PageHeading eyebrow="SMART HR 360 / ANALYTICS" title="Reports & analytics" description="Explore attendance, leave, correction, and verification trends for your workforce." action={<span className="stage-ready-pill"><BarChart3 size={14} /> Reports</span>} />
      {error && <div className="reports-feedback" role="alert"><AlertCircle size={16} />{error}</div>}
      <form className="reports-filter-card" onSubmit={runReport}>
        <label>From<input type="date" required value={filters.from} max={filters.to} onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))} /></label>
        <label>To<input type="date" required value={filters.to} min={filters.from} onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))} /></label>
        <label>Report type<select value={filters.type} onChange={(event) => setFilters((current) => ({ ...current, type: event.target.value }))}>{REPORT_OPTIONS.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
        {isHr && <label>Team<select value={filters.teamId} onChange={(event) => setFilters((current) => ({ ...current, teamId: event.target.value }))}><option value="">All teams</option>{teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>}
        {isHr && <label>Department<select value={filters.departmentId} onChange={(event) => setFilters((current) => ({ ...current, departmentId: event.target.value }))}><option value="">All departments</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>}
        <button className="primary-button reports-run-button" type="submit" disabled={loading}><RefreshCw size={15} />{loading ? 'Loading…' : 'Run report'}</button>
      </form>

      {report && (
        <>
          <div className="reports-kpi-grid">
            <ReportKpi label="Attendance rate" value={`${report.totals.attendancePercentage}%`} note="Scheduled work days" />
            <ReportKpi label="Attended days" value={report.totals.attendedDays} note={`${report.totals.lateDays} late arrivals`} />
            <ReportKpi label="Absence days" value={report.totals.absentDays} note="Excludes holidays & weekly-offs" />
            <ReportKpi label="Leave days" value={report.totals.leaveDays} note={`${report.totals.corrections} corrections`} />
          </div>
          <motion.section className="reports-chart-panel" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <div className="reports-panel-heading"><div><h2>{reportTitle}</h2><p>{filters.from} to {filters.to} · {report.totals.employees} employees in scope</p></div><div className="reports-actions"><button className="secondary-button" type="button" onClick={exportCsv} disabled={exporting}><Download size={15} />{exporting ? 'Exporting…' : 'Export CSV'}</button><button className="secondary-button" type="button" onClick={() => window.print()}><Printer size={15} />Print / Save PDF</button></div></div>
            <div className="reports-chart-wrap">
              {presentation.data.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  {presentation.line ? (
                    <LineChart data={presentation.data} margin={{ top: 10, right: 12, bottom: 4, left: -16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                      <XAxis dataKey="name" tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <YAxis unit="%" domain={[0, 100]} tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Line type="monotone" dataKey="attendancePercentage" name="Attendance %" stroke="#6366f1" strokeWidth={3} activeDot={{ r: 5 }} />
                    </LineChart>
                  ) : (
                    <BarChart data={presentation.data} margin={{ top: 10, right: 12, bottom: 4, left: -16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" />
                      <XAxis dataKey="name" tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 9, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Legend />
                      {presentation.bars.map(([key, label, color]) => <Bar key={key} dataKey={key} name={label} fill={color} radius={[4, 4, 0, 0]} />)}
                    </BarChart>
                  )}
                </ResponsiveContainer>
              ) : <div className="reports-chart-empty"><CalendarDays size={21} /><span>No chart data for the selected range.</span></div>}
            </div>
          </motion.section>
          <section className="reports-table-panel">
            <div className="reports-panel-heading"><div><h2>Report details</h2><p>{report.rows.length} {report.rows.length === 1 ? 'row' : 'rows'} · CSV export includes this report type</p></div></div>
            <div className="reports-table-wrap">
              <table className="reports-table">
                <thead><tr>{tableColumns.map((column) => <th key={column}>{formatColumn(column)}</th>)}</tr></thead>
                <tbody>
                  {report.rows.slice(0, 200).map((row, index) => (
                    <tr key={`${row.employeeId || row.month || row.date || index}-${index}`}>
                      {tableColumns.map((column) => <td key={column}>{row[column] === true ? 'Pass' : row[column] === false ? 'Fail' : row[column] ?? '—'}</td>)}
                    </tr>
                  ))}
                  {!report.rows.length && <tr><td className="reports-empty-cell" colSpan={Math.max(1, tableColumns.length)}>No records match the selected report filters.</td></tr>}
                </tbody>
              </table>
            </div>
            {report.rows.length > 200 && <p className="reports-table-footnote">Showing first 200 rows; export the CSV for the complete result set.</p>}
          </section>
        </>
      )}
    </div>
  );
}

function ReportKpi({ label, value, note }) {
  return <article className="reports-kpi"><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}
