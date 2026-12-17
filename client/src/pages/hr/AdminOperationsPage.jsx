import { motion } from 'framer-motion';
import {
  AlertCircle, CalendarDays, Check, Clock3, FileText, Plus, Search, ShieldCheck, Trash2, Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../../lib/api';
import { PageHeading } from '../../components/DashboardUi';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function todayString() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function formatDate(value) {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value));
}

function actorName(actor) {
  return actor ? `${actor.firstName} ${actor.lastName}` : 'System';
}

export default function AdminOperationsPage() {
  const [activeTab, setActiveTab] = useState('shifts');
  const [shifts, setShifts] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [weeklyOffs, setWeeklyOffs] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [shiftForm, setShiftForm] = useState({ name: '', startTime: '09:30', endTime: '18:30', graceMinutes: 15 });
  const [assignmentForm, setAssignmentForm] = useState({ shiftId: '', userIds: [], effectiveFrom: todayString(), effectiveTo: '' });
  const [employeeSearch, setEmployeeSearch] = useState('');
  const [holidayForm, setHolidayForm] = useState({ name: '', date: '', description: '' });
  const [weeklyDepartmentId, setWeeklyDepartmentId] = useState('');
  const [weeklyDays, setWeeklyDays] = useState([]);
  const [auditFilters, setAuditFilters] = useState({ action: '', user: '', from: '', to: '' });

  const loadBaseData = useCallback(async () => {
    try {
      const [shiftResponse, holidayResponse, weeklyResponse, employeeResponse, departmentResponse] = await Promise.all([
        api.get('/admin/shifts'),
        api.get('/admin/holidays'),
        api.get('/admin/weekly-offs'),
        api.get('/employees'),
        api.get('/teams/departments'),
      ]);
      setShifts(shiftResponse.data);
      setHolidays(holidayResponse.data);
      setWeeklyOffs(weeklyResponse.data);
      setEmployees(employeeResponse.data.filter((person) => person.role === 'EMPLOYEE' && person.isActive));
      setDepartments(departmentResponse.data);
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load operations data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get('/admin/shifts'),
      api.get('/admin/holidays'),
      api.get('/admin/weekly-offs'),
      api.get('/employees'),
      api.get('/teams/departments'),
    ])
      .then(([shiftResponse, holidayResponse, weeklyResponse, employeeResponse, departmentResponse]) => {
        if (!active) return;
        setShifts(shiftResponse.data);
        setHolidays(holidayResponse.data);
        setWeeklyOffs(weeklyResponse.data);
        setWeeklyDays(weeklyResponse.data.filter((item) => item.departmentId === null).map((item) => item.dayOfWeek));
        setEmployees(employeeResponse.data.filter((person) => person.role === 'EMPLOYEE' && person.isActive));
        setDepartments(departmentResponse.data);
      })
      .catch((requestError) => { if (active) setError(requestError.response?.data?.error || 'Unable to load operations data.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const visibleEmployees = useMemo(() => {
    const query = employeeSearch.trim().toLowerCase();
    return employees.filter((person) => !query || [
      person.firstName,
      person.lastName,
      person.employeeId,
      person.email,
      person.team?.name,
    ].some((value) => value?.toLowerCase().includes(query)));
  }, [employeeSearch, employees]);

  async function submitShift(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/admin/shifts', { ...shiftForm, graceMinutes: Number(shiftForm.graceMinutes) });
      setShiftForm({ name: '', startTime: '09:30', endTime: '18:30', graceMinutes: 15 });
      setNotice('Shift created.');
      await loadBaseData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to create shift.');
    } finally {
      setSaving(false);
    }
  }

  async function submitAssignment(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/admin/shifts/assign', {
        ...assignmentForm,
        effectiveTo: assignmentForm.effectiveTo || null,
      });
      setAssignmentForm((current) => ({ ...current, userIds: [] }));
      setNotice('Shift assigned to selected employees.');
      await loadBaseData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to assign shift.');
    } finally {
      setSaving(false);
    }
  }

  async function submitHoliday(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/admin/holidays', holidayForm);
      setHolidayForm({ name: '', date: '', description: '' });
      setNotice('Holiday added to the company calendar.');
      await loadBaseData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to create holiday.');
    } finally {
      setSaving(false);
    }
  }

  async function removeHoliday(holiday) {
    setSaving(true);
    setError('');
    try {
      await api.delete(`/admin/holidays/${holiday.id}`);
      setNotice(`${holiday.name} removed from the calendar.`);
      await loadBaseData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to delete holiday.');
    } finally {
      setSaving(false);
    }
  }

  async function saveWeeklyOffs(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put('/admin/weekly-offs', {
        daysOfWeek: weeklyDays,
        departmentId: weeklyDepartmentId || null,
      });
      setWeeklyOffs((current) => [
        ...current.filter((item) => item.departmentId !== (weeklyDepartmentId || null)),
        ...data,
      ]);
      setNotice('Weekly-off schedule saved.');
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save weekly-offs.');
    } finally {
      setSaving(false);
    }
  }

  async function loadAuditLogs(event) {
    if (event) event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const { data } = await api.get('/admin/audit-logs', { params: auditFilters });
      setAuditLogs(data.logs);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load audit logs.');
    } finally {
      setSaving(false);
    }
  }

  function toggleEmployee(userId) {
    setAssignmentForm((current) => ({
      ...current,
      userIds: current.userIds.includes(userId)
        ? current.userIds.filter((id) => id !== userId)
        : [...current.userIds, userId],
    }));
  }

  function toggleWeekday(day) {
    setWeeklyDays((current) => current.includes(day) ? current.filter((value) => value !== day) : [...current, day].sort());
  }

  return (
    <div className="dashboard-page-content common-page-content operations-page">
      <PageHeading eyebrow="SMART HR 360 / ADMIN" title="Operations" description="Configure employee shifts, manage non-working days, and review activity records." action={<span className="stage-ready-pill"><ShieldCheck size={14} /> HR operations</span>} />
      {error && <div className="operations-feedback error" role="alert"><AlertCircle size={16} />{error}</div>}
      {notice && <div className="operations-feedback success" role="status"><Check size={16} />{notice}<button type="button" onClick={() => setNotice('')} aria-label="Dismiss message">×</button></div>}
      <nav className="operations-tabs" aria-label="Admin operations sections">
        {[['shifts', 'Shifts', Clock3], ['calendar', 'Holidays & Weekly-Offs', CalendarDays], ['audit', 'Audit Logs', FileText]].map(([tab, label, Icon]) => (
          <button key={tab} type="button" className={activeTab === tab ? 'active' : ''} onClick={() => {
            setActiveTab(tab);
            if (tab === 'audit') loadAuditLogs();
          }}><Icon size={15} />{label}</button>
        ))}
      </nav>
      {loading ? <div className="operations-loading"><span className="loading-spinner" /> Loading operations…</div> : (
        <>
          {activeTab === 'shifts' && (
            <section className="operations-content">
              <div className="operations-form-grid">
                <section className="operations-panel">
                  <div className="operations-panel-heading"><div><h2>Create a shift</h2><p>Set regular start/end times and check-in grace.</p></div><Clock3 size={17} /></div>
                  <form className="operations-form" onSubmit={submitShift}>
                    <label>Shift name<input required maxLength="100" value={shiftForm.name} onChange={(event) => setShiftForm((current) => ({ ...current, name: event.target.value }))} placeholder="e.g. General Shift" /></label>
                    <div className="operations-inline-fields">
                      <label>Start time<input type="time" required value={shiftForm.startTime} onChange={(event) => setShiftForm((current) => ({ ...current, startTime: event.target.value }))} /></label>
                      <label>End time<input type="time" required value={shiftForm.endTime} onChange={(event) => setShiftForm((current) => ({ ...current, endTime: event.target.value }))} /></label>
                    </div>
                    <label>Grace minutes<input type="number" min="0" max="240" required value={shiftForm.graceMinutes} onChange={(event) => setShiftForm((current) => ({ ...current, graceMinutes: event.target.value }))} /></label>
                    <button className="primary-button" type="submit" disabled={saving}><Plus size={14} />{saving ? 'Saving…' : 'Create shift'}</button>
                  </form>
                </section>
                <section className="operations-panel">
                  <div className="operations-panel-heading"><div><h2>Assign a shift</h2><p>Assignments cannot overlap another active schedule.</p></div><Users size={17} /></div>
                  <form className="operations-form" onSubmit={submitAssignment}>
                    <label>Shift<select required value={assignmentForm.shiftId} onChange={(event) => setAssignmentForm((current) => ({ ...current, shiftId: event.target.value }))}><option value="">Select shift</option>{shifts.filter((shift) => shift.isActive).map((shift) => <option value={shift.id} key={shift.id}>{shift.name} · {shift.startTime}–{shift.endTime}</option>)}</select></label>
                    <div className="operations-inline-fields">
                      <label>Effective from<input type="date" required value={assignmentForm.effectiveFrom} onChange={(event) => setAssignmentForm((current) => ({ ...current, effectiveFrom: event.target.value }))} /></label>
                      <label>Effective to <small>(optional)</small><input type="date" min={assignmentForm.effectiveFrom} value={assignmentForm.effectiveTo} onChange={(event) => setAssignmentForm((current) => ({ ...current, effectiveTo: event.target.value }))} /></label>
                    </div>
                    <div className="operations-employee-picker">
                      <div className="operations-picker-heading"><strong>Employees</strong><span>{assignmentForm.userIds.length} selected</span></div>
                      <label className="operations-search"><Search size={14} /><input value={employeeSearch} onChange={(event) => setEmployeeSearch(event.target.value)} placeholder="Search employees" /></label>
                      <div className="operations-employee-list">
                        {visibleEmployees.map((person) => (
                          <label key={person.id} className={assignmentForm.userIds.includes(person.id) ? 'selected' : ''}>
                            <input type="checkbox" checked={assignmentForm.userIds.includes(person.id)} onChange={() => toggleEmployee(person.id)} />
                            <span><strong>{person.firstName} {person.lastName}</strong><small>{person.employeeId} · {person.team?.name || 'No team'}</small></span>
                          </label>
                        ))}
                        {!visibleEmployees.length && <small className="operations-empty-note">No active employees match.</small>}
                      </div>
                    </div>
                    <button className="primary-button" type="submit" disabled={saving || !assignmentForm.userIds.length}><Users size={14} />{saving ? 'Assigning…' : 'Assign shift'}</button>
                  </form>
                </section>
              </div>
              <section className="operations-panel">
                <div className="operations-panel-heading"><div><h2>Shift schedules</h2><p>{shifts.length} configured shift(s)</p></div><Clock3 size={17} /></div>
                <div className="operations-shift-grid">
                  {shifts.map((shift) => (
                    <motion.article key={shift.id} className={`operations-shift-card${shift.isActive ? '' : ' inactive'}`} whileHover={{ y: -2 }}>
                      <div><strong>{shift.name}</strong><span className={shift.isActive ? 'operations-active-tag' : 'operations-inactive-tag'}>{shift.isActive ? 'Active' : 'Inactive'}</span></div>
                      <p>{shift.startTime} – {shift.endTime}</p>
                      <small>{shift.graceMinutes} minute grace · {shift._count.employeeShifts} assignment(s)</small>
                    </motion.article>
                  ))}
                  {!shifts.length && <div className="operations-empty-note">No shifts have been configured yet.</div>}
                </div>
              </section>
            </section>
          )}

          {activeTab === 'calendar' && (
            <section className="operations-content">
              <div className="operations-form-grid">
                <section className="operations-panel">
                  <div className="operations-panel-heading"><div><h2>Add company holiday</h2><p>Holidays are excluded from attendance absence calculations.</p></div><CalendarDays size={17} /></div>
                  <form className="operations-form" onSubmit={submitHoliday}>
                    <label>Holiday name<input required maxLength="120" value={holidayForm.name} onChange={(event) => setHolidayForm((current) => ({ ...current, name: event.target.value }))} /></label>
                    <label>Date<input type="date" required value={holidayForm.date} onChange={(event) => setHolidayForm((current) => ({ ...current, date: event.target.value }))} /></label>
                    <label>Description<input maxLength="500" value={holidayForm.description} onChange={(event) => setHolidayForm((current) => ({ ...current, description: event.target.value }))} /></label>
                    <button className="primary-button" type="submit" disabled={saving}><Plus size={14} />Add holiday</button>
                  </form>
                  <div className="operations-holiday-list">
                    {holidays.map((holiday) => (
                      <article key={holiday.id}>
                        <span className="operations-holiday-date">{formatDate(holiday.date)}</span>
                        <div><strong>{holiday.name}</strong>{holiday.description && <small>{holiday.description}</small>}</div>
                        <button className="operations-delete-button" type="button" onClick={() => removeHoliday(holiday)} disabled={saving} aria-label={`Remove ${holiday.name}`}><Trash2 size={14} /></button>
                      </article>
                    ))}
                    {!holidays.length && <div className="operations-empty-note">No holidays on the company calendar.</div>}
                  </div>
                </section>
                <section className="operations-panel">
                  <div className="operations-panel-heading"><div><h2>Weekly-offs</h2><p>Choose recurring non-working weekdays for the company or a department.</p></div><CalendarDays size={17} /></div>
                  <form className="operations-form" onSubmit={saveWeeklyOffs}>
                    <label>Applies to<select value={weeklyDepartmentId} onChange={(event) => {
                      const departmentId = event.target.value || null;
                      setWeeklyDepartmentId(departmentId || '');
                      setWeeklyDays(weeklyOffs.filter((item) => item.departmentId === departmentId).map((item) => item.dayOfWeek));
                    }}><option value="">Entire company</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
                    <div className="operations-weekday-grid">
                      {WEEKDAYS.map((day, index) => <label key={day} className={weeklyDays.includes(index) ? 'selected' : ''}><input type="checkbox" checked={weeklyDays.includes(index)} onChange={() => toggleWeekday(index)} />{day}</label>)}
                    </div>
                    <button className="primary-button" type="submit" disabled={saving}><Check size={14} />Save weekly-offs</button>
                  </form>
                  <div className="operations-weekly-summary">
                    {weeklyOffs.map((weeklyOff) => <span key={weeklyOff.id}>{WEEKDAYS[weeklyOff.dayOfWeek]} <small>{weeklyOff.department?.name || 'Company-wide'}</small></span>)}
                    {!weeklyOffs.length && <div className="operations-empty-note">No weekly-offs configured yet.</div>}
                  </div>
                </section>
              </div>
            </section>
          )}

          {activeTab === 'audit' && (
            <section className="operations-content">
              <section className="operations-panel">
                <div className="operations-panel-heading"><div><h2>Audit log</h2><p>Newest activity first · results are limited to the latest 200 matches.</p></div><ShieldCheck size={17} /></div>
                <form className="audit-filter-form" onSubmit={loadAuditLogs}>
                  <label>Action<input value={auditFilters.action} onChange={(event) => setAuditFilters((current) => ({ ...current, action: event.target.value }))} placeholder="e.g. CREATE_SHIFT" /></label>
                  <label>User<input value={auditFilters.user} onChange={(event) => setAuditFilters((current) => ({ ...current, user: event.target.value }))} placeholder="Name, email or employee ID" /></label>
                  <label>From<input type="date" value={auditFilters.from} onChange={(event) => setAuditFilters((current) => ({ ...current, from: event.target.value }))} /></label>
                  <label>To<input type="date" value={auditFilters.to} onChange={(event) => setAuditFilters((current) => ({ ...current, to: event.target.value }))} /></label>
                  <button className="primary-button" type="submit" disabled={saving}><Search size={14} />Search logs</button>
                </form>
                <div className="audit-log-list">
                  {auditLogs.map((log) => (
                    <article key={log.id}>
                      <span className="audit-log-icon"><FileText size={14} /></span>
                      <div className="audit-log-copy"><div><strong>{log.action.replaceAll('_', ' ')}</strong><time>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(log.createdAt))}</time></div><small>{actorName(log.actor)}{log.actor?.employeeId ? ` · ${log.actor.employeeId}` : ''} · {log.actor?.role?.replaceAll('_', ' ') || 'System'}</small><span>{log.entityType}{log.entityId ? ` · ${log.entityId}` : ''}</span>{log.metadata && <pre>{JSON.stringify(log.metadata, null, 2)}</pre>}</div>
                    </article>
                  ))}
                  {!auditLogs.length && <div className="operations-empty-note">No audit records match the selected filters.</div>}
                </div>
              </section>
            </section>
          )}
        </>
      )}
    </div>
  );
}
