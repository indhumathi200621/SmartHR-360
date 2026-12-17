import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle, CalendarDays, Check, CheckCircle2, Clock3, FileText, HeartPulse, History, Palmtree,
  Plus, Send, ShieldCheck, X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import useAuth from '../../context/useAuth';
import api from '../../lib/api';
import { PageHeading } from '../../components/DashboardUi';

const LEAVE_TABS = [
  { id: 'my-leave', label: 'My Leave & Balance', roles: ['EMPLOYEE', 'TEAM_LEADER', 'HR_MANAGER'] },
  { id: 'approvals', label: 'Approvals Queue', roles: ['TEAM_LEADER', 'HR_MANAGER'] },
  { id: 'corrections', label: 'Attendance Corrections', roles: ['EMPLOYEE', 'TEAM_LEADER', 'HR_MANAGER'] },
  { id: 'policies', label: 'Leave Policies', roles: ['HR_MANAGER'] },
];

const LEAVE_ICONS = { CL: Palmtree, SL: HeartPulse, EL: CalendarDays };

function personName(person) {
  return `${person?.firstName || ''} ${person?.lastName || ''}`.trim() || 'Employee';
}

function dateLabel(value) {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(new Date(value));
}

function statusLabel(status) {
  return status.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function requestedDays(request) {
  if (request.duration === 'HALF_DAY') return 0.5;
  const start = new Date(request.startDate);
  const end = new Date(request.endDate);
  return Math.round((end - start) / 86400000) + 1;
}

function requestRange(request) {
  return request.startDate === request.endDate
    ? dateLabel(request.startDate)
    : `${dateLabel(request.startDate)} – ${dateLabel(request.endDate)}`;
}

async function fileAsDataUrl(file) {
  if (file.size > 1024 * 1024) throw new Error('Supporting document must be no larger than 1 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read the selected supporting document.'));
    reader.readAsDataURL(file);
  });
}

function fetchPageData(canReview) {
  return Promise.all([
    api.get('/leave/my'),
    api.get('/leave/types'),
    api.get('/attendance/corrections'),
    canReview ? api.get('/leave/approvals') : Promise.resolve({ data: { queue: [], history: [] } }),
  ]);
}

function policyDraftsFromTypes(types) {
  return Object.fromEntries(types.map((type) => [type.id, {
    daysAllowedPerYear: type.daysAllowedPerYear,
    requiresDocument: type.requiresDocument,
    isPaid: type.isPaid,
    description: type.description || '',
  }]));
}

function Modal({ title, description, onClose, children, wide = false }) {
  return (
    <motion.div
      className="employee-modal-backdrop leave-modal-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <motion.section
        className={`employee-modal leave-modal${wide ? ' wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ duration: 0.18 }}
      >
        <div className="employee-modal-heading">
          <div><h2>{title}</h2><p>{description}</p></div>
          <button className="employee-icon-button" type="button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
        </div>
        {children}
      </motion.section>
    </motion.div>
  );
}

export default function LeavePage() {
  const { user } = useAuth();
  const isHr = user.role === 'HR_MANAGER';
  const isTl = user.role === 'TEAM_LEADER';
  const canReview = isHr || isTl;
  const [activeTab, setActiveTab] = useState('my-leave');
  const [leaveData, setLeaveData] = useState({ balances: [], requests: [] });
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [approvalData, setApprovalData] = useState({ queue: [], history: [] });
  const [corrections, setCorrections] = useState([]);
  const [loading, setLoading] = useState(true);
  const [currentYear] = useState(() => new Date().getFullYear());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [modal, setModal] = useState('');
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState('ALL');
  const [leaveForm, setLeaveForm] = useState({
    leaveTypeId: '',
    duration: 'FULL_DAY',
    startDate: '',
    endDate: '',
    reason: '',
    document: null,
    documentName: '',
  });
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewKind, setReviewKind] = useState('');
  const [reviewAction, setReviewAction] = useState('');
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [correctionForm, setCorrectionForm] = useState({ date: '', requestedCheckIn: '', requestedCheckOut: '', reason: '' });
  const [policyDrafts, setPolicyDrafts] = useState({});

  const applyPageData = useCallback((responses) => {
    setLeaveData(responses[0].data);
    setLeaveTypes(responses[1].data);
    setCorrections(responses[2].data);
    setApprovalData(responses[3].data);
    setPolicyDrafts(policyDraftsFromTypes(responses[1].data));
  }, []);

  const loadData = useCallback(async () => {
    try {
      const responses = await fetchPageData(canReview);
      applyPageData(responses);
      setError('');
    } catch (requestError) {
      setError(requestError.response?.data?.error || requestError.message || 'Unable to load leave workspace.');
    } finally {
      setLoading(false);
    }
  }, [applyPageData, canReview]);

  useEffect(() => {
    let active = true;
    fetchPageData(canReview)
      .then((responses) => {
        if (!active) return;
        applyPageData(responses);
        setError('');
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || requestError.message || 'Unable to load leave workspace.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [applyPageData, canReview]);

  const visibleApprovals = useMemo(() => approvalData.queue.filter((request) => (
    filter === 'ALL' || request.status === filter || request.leaveType?.code === filter
  )), [approvalData.queue, filter]);
  const visibleCorrections = useMemo(() => corrections.filter((correction) => {
    if (filter === 'ALL') return true;
    return correction.status === filter;
  }), [corrections, filter]);

  function openApplyModal() {
    setLeaveForm({
      leaveTypeId: leaveTypes[0]?.id || '',
      duration: 'FULL_DAY',
      startDate: '',
      endDate: '',
      reason: '',
      document: null,
      documentName: '',
    });
    setError('');
    setModal('apply');
    setNotice(null);
  }

  async function submitLeave(event) {
    event.preventDefault();
    setError('');
    setSaving(true);
    try {
      await api.post('/leave/apply', {
        leaveTypeId: leaveForm.leaveTypeId,
        duration: leaveForm.duration,
        startDate: leaveForm.startDate,
        endDate: leaveForm.duration === 'MULTI_DAY' ? leaveForm.endDate : leaveForm.startDate,
        reason: leaveForm.reason,
        ...(leaveForm.document ? { supportingDocument: leaveForm.document } : {}),
      });
      setModal('');
      setNotice({ type: 'success', text: 'Leave request submitted and routed to the next reviewer.' });
      await loadData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to submit leave request.');
    } finally {
      setSaving(false);
    }
  }

  async function cancelLeave(request) {
    setError('');
    try {
      await api.post(`/leave/${request.id}/cancel`);
      setNotice({ type: 'success', text: 'Pending leave request cancelled.' });
      await loadData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to cancel leave request.');
    }
  }

  function openReview(kind, target) {
    setReviewKind(kind);
    setReviewTarget(target);
    setReviewAction(kind === 'leave' ? (isTl ? 'RECOMMENDED' : 'APPROVED') : (isTl ? 'RECOMMENDED' : 'APPROVED'));
    setReviewRemarks('');
    setError('');
    setModal('review');
  }

  async function submitReview(event) {
    event.preventDefault();
    if (!reviewTarget || !reviewAction || !reviewRemarks.trim()) return;
    setSaving(true);
    setError('');
    try {
      if (reviewKind === 'leave') {
        const path = isTl ? 'tl-review' : 'hr-review';
        await api.post(`/leave/${reviewTarget.id}/${path}`, { action: reviewAction, remarks: reviewRemarks });
      } else {
        await api.post(`/attendance/corrections/${reviewTarget.id}/review`, { action: reviewAction, remarks: reviewRemarks });
      }
      setModal('');
      setNotice({ type: 'success', text: `${reviewKind === 'leave' ? 'Leave request' : 'Attendance correction'} reviewed.` });
      await loadData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to save review.');
    } finally {
      setSaving(false);
    }
  }

  async function submitCorrection(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      await api.post('/attendance/corrections', correctionForm);
      setCorrectionForm({ date: '', requestedCheckIn: '', requestedCheckOut: '', reason: '' });
      setNotice({ type: 'success', text: 'Attendance correction submitted for review.' });
      await loadData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to submit attendance correction.');
    } finally {
      setSaving(false);
    }
  }

  async function savePolicy(type) {
    setSaving(true);
    setError('');
    try {
      const draft = policyDrafts[type.id];
      await api.put(`/leave/types/${type.id}`, draft);
      setNotice({ type: 'success', text: `${type.code} policy updated.` });
      await loadData();
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to update leave policy.');
    } finally {
      setSaving(false);
    }
  }

  const availableTabs = LEAVE_TABS.filter((tab) => tab.roles.includes(user.role));
  const selectedType = leaveTypes.find((type) => type.id === leaveForm.leaveTypeId);

  return (
    <div className="dashboard-page-content common-page-content leave-page">
      <PageHeading
        eyebrow="SMART HR 360 / TIME OFF"
        title="Leave & regularization"
        description="Track leave balances, follow the review workflow, and request attendance corrections."
        action={<span className="stage-ready-pill"><ShieldCheck size={14} /> 3-stage workflow</span>}
      />
      {error && <div className="leave-feedback error" role="alert"><AlertCircle size={16} />{error}</div>}
      {notice && <div className={`leave-feedback ${notice.type}`} role="status"><CheckCircle2 size={16} />{notice.text}<button type="button" onClick={() => setNotice(null)} aria-label="Dismiss message"><X size={14} /></button></div>}

      <nav className="leave-tabs" aria-label="Leave workspace sections">
        {availableTabs.map((tab) => (
          <button key={tab.id} className={activeTab === tab.id ? 'active' : ''} type="button" onClick={() => { setActiveTab(tab.id); setFilter('ALL'); }}>
            {tab.id === 'my-leave' ? <CalendarDays size={15} /> : tab.id === 'approvals' ? <CheckCircle2 size={15} /> : tab.id === 'corrections' ? <Clock3 size={15} /> : <ShieldCheck size={15} />}
            {tab.label}
          </button>
        ))}
      </nav>

      {loading ? <div className="leave-loading"><span className="loading-spinner" /> Loading leave workspace…</div> : (
        <>
          {activeTab === 'my-leave' && (
            <section className="leave-section">
              <div className="leave-section-heading">
                <div><h2>My leave balance</h2><p>Available = annual allocation − used − pending requests ({leaveData.year || currentYear}).</p></div>
                <button className="primary-button" type="button" onClick={openApplyModal}><Plus size={16} /> Apply for Leave</button>
              </div>
              <div className="leave-balance-grid">
                {leaveData.balances.map((balance) => {
                  const Icon = LEAVE_ICONS[balance.leaveType.code] || CalendarDays;
                  const usedPercent = balance.total ? Math.min(100, (balance.used / balance.total) * 100) : 0;
                  const reservedPercent = balance.total ? Math.min(100 - usedPercent, (balance.pending / balance.total) * 100) : 0;
                  return (
                    <motion.article className="leave-balance-card" key={balance.id} whileHover={{ y: -3 }}>
                      <div className="leave-balance-card-top"><span className={`leave-type-icon type-${balance.leaveType.code.toLowerCase()}`}><Icon size={17} /></span><span>{balance.leaveType.code}</span></div>
                      <h3>{balance.leaveType.name}</h3>
                      <div className="leave-balance-amount"><strong>{balance.available.toFixed(1)}</strong><span>days available</span></div>
                      <div className="leave-progress" aria-label={`${balance.used} used and ${balance.pending} pending out of ${balance.total}`}>
                        <i style={{ width: `${usedPercent}%` }} /><b style={{ left: `${usedPercent}%`, width: `${reservedPercent}%` }} />
                      </div>
                      <div className="leave-balance-breakdown"><span>{balance.used} used</span><span>{balance.pending} pending</span><span>{balance.total} total</span></div>
                    </motion.article>
                  );
                })}
                {!leaveData.balances.length && <div className="leave-empty-card">No active leave types or balances are configured.</div>}
              </div>

              <section className="leave-panel">
                <div className="leave-panel-heading"><div><h3>Leave history</h3><p>Submitted requests and their Team Leader / HR decision timeline.</p></div><History size={17} /></div>
                <div className="leave-request-list">
                  {leaveData.requests.map((request) => <LeaveRequestCard key={request.id} request={request} canCancel={request.status === 'PENDING'} onCancel={() => cancelLeave(request)} />)}
                  {!leaveData.requests.length && <div className="leave-empty-state"><CalendarDays size={21} /><strong>No leave requests yet</strong><span>Your submitted requests will appear here.</span></div>}
                </div>
              </section>
            </section>
          )}

          {activeTab === 'approvals' && (
            <section className="leave-section">
              <div className="leave-section-heading">
                <div><h2>{isTl ? 'Team Leader review queue' : 'HR final review queue'}</h2><p>{isTl ? 'Only pending requests from your assigned team are shown.' : 'Review TL recommendations and requests from employees without an assigned Team Leader.'}</p></div>
                <label className="leave-filter">Filter
                  <select value={filter} onChange={(event) => setFilter(event.target.value)}>
                    <option value="ALL">All types</option>
                    {leaveTypes.map((type) => <option key={type.code} value={type.code}>{type.code} · {type.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="leave-approval-list">
                {visibleApprovals.map((request) => (
                  <article className="leave-approval-card" key={request.id}>
                    <div className="leave-approval-person"><span className="leave-avatar">{request.user.firstName?.[0]}{request.user.lastName?.[0]}</span><div><strong>{personName(request.user)}</strong><small>{request.user.employeeId} · {request.user.teamMembership?.team?.name || 'No assigned team'}</small></div><StatusPill status={request.status} /></div>
                    <div className="leave-approval-details"><strong>{request.leaveType.code} · {request.leaveType.name}</strong><span>{requestRange(request)} · {requestedDays(request)} day(s) · {statusLabel(request.duration)}</span><p>{request.reason}</p></div>
                    <div className="leave-timeline compact"><TimelineStep label="Submitted" done /><TimelineStep label="TL Review" done={request.status !== 'PENDING'} /><TimelineStep label="HR Final" done={request.status === 'APPROVED' || (request.status === 'REJECTED' && request.approvals.some((approval) => approval.stage === 'HR_MANAGER'))} /></div>
                    <button className="secondary-button" type="button" onClick={() => openReview('leave', request)}><FileText size={14} /> Review request</button>
                  </article>
                ))}
                {!visibleApprovals.length && <div className="leave-empty-state"><CheckCircle2 size={21} /><strong>Queue is clear</strong><span>No leave requests require your review.</span></div>}
              </div>
              {isHr && <section className="leave-panel leave-history-panel"><div className="leave-panel-heading"><div><h3>All leave decisions</h3><p>Recent request history for the company.</p></div><History size={17} /></div><div className="leave-history-table-wrap"><table className="leave-history-table"><thead><tr><th>Employee</th><th>Leave type</th><th>Dates</th><th>Submitted</th><th>Status</th></tr></thead><tbody>{approvalData.history.map((request) => <tr key={request.id}><td>{personName(request.user)}<small>{request.user.employeeId}</small></td><td>{request.leaveType.code} · {request.leaveType.name}</td><td>{requestRange(request)}</td><td>{dateLabel(request.submittedAt)}</td><td><StatusPill status={request.status} /></td></tr>)}{!approvalData.history.length && <tr><td colSpan="5">No leave history recorded.</td></tr>}</tbody></table></div></section>}
            </section>
          )}

          {activeTab === 'corrections' && (
            <section className="leave-section">
              {!canReview && (
                <section className="leave-panel correction-form-panel">
                  <div className="leave-panel-heading"><div><h2>Request attendance correction</h2><p>Submit a missed or incorrect check-in/check-out for manager review.</p></div><Clock3 size={17} /></div>
                  <form className="leave-form" onSubmit={submitCorrection}>
                    <div className="leave-form-grid">
                      <label>Date<input type="date" required value={correctionForm.date} onChange={(event) => setCorrectionForm((current) => ({ ...current, date: event.target.value }))} /></label>
                      <label>Requested check-in<input type="time" value={correctionForm.requestedCheckIn} onChange={(event) => setCorrectionForm((current) => ({ ...current, requestedCheckIn: event.target.value }))} /></label>
                      <label>Requested check-out<input type="time" value={correctionForm.requestedCheckOut} onChange={(event) => setCorrectionForm((current) => ({ ...current, requestedCheckOut: event.target.value }))} /></label>
                      <label className="leave-form-wide">Reason<textarea required maxLength="2000" rows="3" value={correctionForm.reason} onChange={(event) => setCorrectionForm((current) => ({ ...current, reason: event.target.value }))} placeholder="Explain why this attendance record needs correction" /></label>
                    </div>
                    <div className="leave-form-actions"><button className="primary-button" type="submit" disabled={saving}><Send size={15} />{saving ? 'Submitting…' : 'Submit correction'}</button></div>
                  </form>
                </section>
              )}
              {canReview && <div className="leave-section-heading"><div><h2>{isTl ? 'Assigned team corrections' : 'Attendance correction review'}</h2><p>{isTl ? 'Recommend or reject corrections submitted by members of your team.' : 'Make final decisions for recommended corrections and direct reports without a Team Leader.'}</p></div><label className="leave-filter">Filter<select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="ALL">All statuses</option><option value="PENDING">Pending</option><option value="TL_RECOMMENDED">TL recommended</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select></label></div>}
              <div className="leave-correction-list">
                {visibleCorrections.map((correction) => {
                  const assignedLeader = correction.requester.teamMembership?.team?.leaderId;
                  const eligible = isTl
                    ? correction.status === 'PENDING'
                    : isHr && ((assignedLeader && correction.status === 'TL_RECOMMENDED') || (!assignedLeader && correction.status === 'PENDING'));
                  return (
                    <article className="leave-correction-card" key={correction.id}>
                      <div className="leave-correction-main"><span className="correction-date-icon"><CalendarDays size={16} /></span><div><strong>{personName(correction.requester)} · {correction.dateString || correction.attendance?.dateString}</strong><small>{correction.requester.employeeId} · {statusLabel(correction.status)}</small></div><StatusPill status={correction.status} /></div>
                      <div className="correction-time-pair"><span>Check-in <strong>{correction.requestedCheckIn ? dateLabelTime(correction.requestedCheckIn) : '—'}</strong></span><span>Check-out <strong>{correction.requestedCheckOut ? dateLabelTime(correction.requestedCheckOut) : '—'}</strong></span></div>
                      <p className="correction-reason">{correction.reason}</p>
                      {correction.reviewerRemarks && <small className="correction-review-note">Review note: {correction.reviewerRemarks}</small>}
                      {eligible && <button className="secondary-button" type="button" onClick={() => openReview('correction', correction)}><FileText size={14} /> Review correction</button>}
                    </article>
                  );
                })}
                {!visibleCorrections.length && <div className="leave-empty-state"><Clock3 size={21} /><strong>No corrections to show</strong><span>Correction requests and decisions will appear here.</span></div>}
              </div>
            </section>
          )}

          {activeTab === 'policies' && isHr && (
            <section className="leave-section">
              <div className="leave-section-heading"><div><h2>Configurable leave policies</h2><p>Set annual allocation and rules for each leave category.</p></div><ShieldCheck size={18} /></div>
              <div className="leave-policy-grid">
                {leaveTypes.map((type) => {
                  const draft = policyDrafts[type.id] || {};
                  return (
                    <article className="leave-policy-card" key={type.id}>
                      <div className="leave-policy-head"><span className={`leave-type-icon type-${type.code.toLowerCase()}`}>{type.code}</span><div><h3>{type.name}</h3><small>{type.code} policy</small></div></div>
                      <label>Days allowed per year<input type="number" min="0" max="365" step="1" value={draft.daysAllowedPerYear ?? type.daysAllowedPerYear} onChange={(event) => setPolicyDrafts((current) => ({ ...current, [type.id]: { ...current[type.id], daysAllowedPerYear: event.target.value === '' ? '' : Number(event.target.value) } }))} /></label>
                      <label>Policy description<textarea rows="2" maxLength="1000" value={draft.description || ''} onChange={(event) => setPolicyDrafts((current) => ({ ...current, [type.id]: { ...current[type.id], description: event.target.value } }))} /></label>
                      <label className="leave-policy-toggle"><input type="checkbox" checked={Boolean(draft.requiresDocument)} onChange={(event) => setPolicyDrafts((current) => ({ ...current, [type.id]: { ...current[type.id], requiresDocument: event.target.checked } }))} />Supporting document required</label>
                      <label className="leave-policy-toggle"><input type="checkbox" checked={Boolean(draft.isPaid)} onChange={(event) => setPolicyDrafts((current) => ({ ...current, [type.id]: { ...current[type.id], isPaid: event.target.checked } }))} />Paid leave</label>
                      <button className="primary-button" type="button" disabled={saving} onClick={() => savePolicy(type)}><Check size={15} /> Save policy</button>
                    </article>
                  );
                })}
                {!leaveTypes.length && <div className="leave-empty-card">No leave types are configured.</div>}
              </div>
            </section>
          )}
        </>
      )}

      <AnimatePresence>
        {modal === 'apply' && (
          <Modal title="Apply for leave" description="Your request will be sent to your Team Leader, then HR for final review." onClose={() => setModal('')}>
            {error && <div className="leave-feedback error" role="alert"><AlertCircle size={16} />{error}</div>}
            <form className="leave-form" onSubmit={submitLeave}>
              <div className="leave-form-grid">
                <label>Leave type<select required value={leaveForm.leaveTypeId} onChange={(event) => setLeaveForm((current) => ({ ...current, leaveTypeId: event.target.value }))}><option value="">Select type</option>{leaveTypes.map((type) => <option key={type.id} value={type.id}>{type.code} · {type.name} ({type.daysAllowedPerYear} days/year)</option>)}</select></label>
                <label>Duration<select value={leaveForm.duration} onChange={(event) => setLeaveForm((current) => ({ ...current, duration: event.target.value, endDate: event.target.value === 'MULTI_DAY' ? current.endDate : current.startDate }))}><option value="FULL_DAY">Full-day</option><option value="HALF_DAY">Half-day (0.5)</option><option value="MULTI_DAY">Multi-day</option></select></label>
                <label>Start date<input type="date" required value={leaveForm.startDate} onChange={(event) => setLeaveForm((current) => ({ ...current, startDate: event.target.value, endDate: current.duration === 'MULTI_DAY' ? current.endDate : event.target.value }))} /></label>
                {leaveForm.duration === 'MULTI_DAY' && <label>End date<input type="date" required min={leaveForm.startDate} value={leaveForm.endDate} onChange={(event) => setLeaveForm((current) => ({ ...current, endDate: event.target.value }))} /></label>}
                <label className="leave-form-wide">Reason<textarea required maxLength="2000" rows="3" value={leaveForm.reason} onChange={(event) => setLeaveForm((current) => ({ ...current, reason: event.target.value }))} placeholder="Add context for the reviewers" /></label>
                <label className="leave-form-wide">Supporting document {selectedType?.requiresDocument ? <strong className="required-note">Required by policy</strong> : <small>(Optional · PDF, JPEG, or PNG · max 1 MB)</small>}
                  <input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required={Boolean(selectedType?.requiresDocument)} onChange={async (event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    try {
                      const document = await fileAsDataUrl(file);
                      setLeaveForm((current) => ({ ...current, document, documentName: file.name }));
                    } catch (fileError) {
                      setError(fileError.message);
                      event.target.value = '';
                    }
                  }} />
                  {leaveForm.documentName && <small className="selected-document"><FileText size={13} /> {leaveForm.documentName}</small>}
                </label>
              </div>
              <div className="leave-form-actions"><button className="secondary-button" type="button" onClick={() => setModal('')}>Cancel</button><button className="primary-button" type="submit" disabled={saving || !leaveTypes.length}><Send size={15} />{saving ? 'Submitting…' : 'Submit request'}</button></div>
            </form>
          </Modal>
        )}
        {modal === 'review' && reviewTarget && (
          <Modal title={reviewKind === 'leave' ? 'Review leave request' : 'Review attendance correction'} description="Provide clear remarks. Remarks are required for every decision." onClose={() => setModal('')}>
            {error && <div className="leave-feedback error" role="alert"><AlertCircle size={16} />{error}</div>}
            {reviewKind === 'leave' && <div className="review-summary"><strong>{reviewTarget.leaveType.code} · {reviewTarget.leaveType.name}</strong><span>{personName(reviewTarget.user)} · {requestRange(reviewTarget)} · {requestedDays(reviewTarget)} day(s)</span><p>{reviewTarget.reason}</p></div>}
            {reviewKind === 'correction' && <div className="review-summary"><strong>Correction for {reviewTarget.dateString || reviewTarget.attendance?.dateString} · {personName(reviewTarget.requester)}</strong><span>Requested check-in {reviewTarget.requestedCheckIn ? dateLabelTime(reviewTarget.requestedCheckIn) : '—'} · check-out {reviewTarget.requestedCheckOut ? dateLabelTime(reviewTarget.requestedCheckOut) : '—'}</span><p>{reviewTarget.reason}</p></div>}
            <form className="leave-form" onSubmit={submitReview}>
              <label>Decision<select value={reviewAction} onChange={(event) => setReviewAction(event.target.value)}>
                {isTl ? <><option value="RECOMMENDED">Recommend to HR</option><option value="REJECTED">Reject request</option></> : <><option value="APPROVED">Approve</option><option value="REJECTED">Reject</option></>}
              </select></label>
              <label>Review remarks<textarea required maxLength="2000" rows="3" value={reviewRemarks} onChange={(event) => setReviewRemarks(event.target.value)} placeholder="Explain your recommendation or decision" /></label>
              <div className="leave-form-actions"><button className="secondary-button" type="button" onClick={() => setModal('')}>Cancel</button><button className="primary-button" type="submit" disabled={saving || !reviewRemarks.trim()}><Check size={15} />{saving ? 'Saving…' : 'Save review'}</button></div>
            </form>
          </Modal>
        )}
      </AnimatePresence>
    </div>
  );
}

function LeaveRequestCard({ request, canCancel, onCancel }) {
  const tlApproval = request.approvals.find((approval) => approval.stage === 'TEAM_LEADER');
  const hrApproval = request.approvals.find((approval) => approval.stage === 'HR_MANAGER');
  const hasTeamLeader = Boolean(request.user?.teamMembership?.team?.isActive);
  return (
    <article className="leave-request-card">
      <div className="leave-request-card-top"><div><span className="leave-request-code">{request.leaveType.code}</span><div><strong>{request.leaveType.name}</strong><small>{requestRange(request)} · {requestedDays(request)} day(s) · {statusLabel(request.duration)}</small></div></div><StatusPill status={request.status} /></div>
      <p className="leave-request-reason">{request.reason}</p>
      <div className="leave-timeline">
        <TimelineStep label="Submitted" done />
        <TimelineStep label="TL Review" done={hasTeamLeader ? Boolean(tlApproval) : true} detail={!hasTeamLeader ? 'Not required' : tlApproval ? `${statusLabel(tlApproval.action)} · ${tlApproval.remarks}` : 'Awaiting Team Leader'} />
        <TimelineStep label="HR Final" done={Boolean(hrApproval)} detail={hrApproval ? `${statusLabel(hrApproval.action)} · ${hrApproval.remarks}` : request.status === 'TL_RECOMMENDED' || !hasTeamLeader ? 'Awaiting HR decision' : 'Pending TL review'} />
      </div>
      {canCancel && <button className="text-button leave-cancel-button" type="button" onClick={onCancel}><X size={13} /> Cancel pending request</button>}
    </article>
  );
}

function TimelineStep({ label, done, detail }) {
  return <div className={`leave-timeline-step${done ? ' done' : ''}`}><span>{done ? <Check size={11} /> : <i />}</span><div><strong>{label}</strong>{detail && <small>{detail}</small>}</div></div>;
}

function StatusPill({ status }) {
  return <span className={`leave-status-pill status-${status.toLowerCase().replaceAll('_', '-')}`}>{statusLabel(status)}</span>;
}

function dateLabelTime(value) {
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(value));
}
