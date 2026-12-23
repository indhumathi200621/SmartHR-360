import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle, Building2, Camera, Check, CheckCircle2, ChevronDown, Fingerprint, Mail, Pencil, Plus, Search, ShieldCheck, Trash2, Users, UserRound, X,
} from 'lucide-react';
import * as faceapi from '@vladmandic/face-api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useAuth from '../../context/useAuth';
import api from '../../lib/api';
import { DashboardError, PageHeading } from '../../components/DashboardUi';

const emptyEmployee = {
  employeeId: '',
  email: '',
  firstName: '',
  lastName: '',
  phone: '',
  password: '',
  role: 'EMPLOYEE',
  designation: '',
  departmentId: '',
  teamId: '',
};
const FACE_MODEL_PATH = '/models';

function captureFaceSnapshot(video) {
  if (!video?.videoWidth || !video.videoHeight) {
    throw new Error('Wait for the camera preview before capturing a face.');
  }
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 960 / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Unable to capture an image from the camera.');
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.78);
}

function fullName(person) {
  return `${person.firstName} ${person.lastName}`;
}

function roleName(role) {
  return role.replaceAll('_', ' ');
}

async function fetchDirectoryData(isHr) {
  const requests = [api.get('/employees')];
  if (isHr) requests.push(api.get('/teams'), api.get('/teams/departments'));
  const responses = await Promise.all(requests);
  return {
    employees: responses[0].data,
    teams: isHr ? responses[1].data : [],
    departments: isHr ? responses[2].data : [],
  };
}

function Modal({ title, description, onClose, children, wide = false }) {
  return (
    <motion.div className="employee-modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <motion.section className={`employee-modal${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.98 }} transition={{ duration: 0.18 }}>
        <div className="employee-modal-heading"><div><h2>{title}</h2><p>{description}</p></div><button className="employee-icon-button" type="button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button></div>
        {children}
      </motion.section>
    </motion.div>
  );
}

function FaceEnrollmentCapture({ onChange }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const descriptorRef = useRef(null);
  const detectedFacesRef = useRef(0);
  const [modelsReady, setModelsReady] = useState(false);
  const [modelsError, setModelsError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [consentGiven, setConsentGiven] = useState(false);
  const [faceCount, setFaceCount] = useState(0);
  const [captured, setCaptured] = useState(false);
  const [message, setMessage] = useState('Start the camera to capture the employee face.');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(FACE_MODEL_PATH),
      faceapi.nets.faceLandmark68Net.loadFromUri(FACE_MODEL_PATH),
      faceapi.nets.faceRecognitionNet.loadFromUri(FACE_MODEL_PATH),
    ])
      .then(() => { if (active) setModelsReady(true); })
      .catch((loadError) => {
        if (active) setModelsError(`Face models could not be loaded. ${loadError.message || ''}`);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => () => {
    if (streamRef.current) streamRef.current.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    if (!cameraReady || !modelsReady) return undefined;
    let active = true;
    let detecting = false;
    async function detectFaces() {
      const video = videoRef.current;
      if (!active || detecting || !video || video.readyState < 2 || video.videoWidth <= 0) return;
      detecting = true;
      try {
        const detections = await faceapi
          .detectAllFaces(video, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 }))
          .withFaceLandmarks()
          .withFaceDescriptors();
        if (!active) return;
        const faceCountNow = detections.length;
        detectedFacesRef.current = faceCountNow;
        setFaceCount(faceCountNow);
        descriptorRef.current = faceCountNow === 1 ? Array.from(detections[0].descriptor) : null;
        if (faceCountNow === 0) setMessage('No face detected — center the employee face in good light.');
        else if (faceCountNow > 1) setMessage('Multiple faces detected — ensure only the employee is in view.');
        else setMessage(captured ? 'Face captured and ready to save.' : 'Face detected • Ready to capture.');
      } catch (detectionError) {
        if (active) {
          descriptorRef.current = null;
          detectedFacesRef.current = 0;
          setFaceCount(0);
          setMessage(detectionError.message || 'Face detection failed. Restart the camera and try again.');
        }
      } finally {
        detecting = false;
      }
    }
    const timer = window.setInterval(detectFaces, 400);
    detectFaces();
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [cameraReady, modelsReady, captured]);

  async function startCamera() {
    setError('');
    setMessage('Starting camera...');
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access is not available in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      if (!videoRef.current) throw new Error('Camera preview is unavailable.');
      videoRef.current.srcObject = stream;
      await videoRef.current.play();
      setCameraReady(true);
      setMessage('Starting camera...');
    } catch (cameraError) {
      if (streamRef.current) streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setCameraReady(false);
      setError(cameraError.name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow camera access and retry.'
        : cameraError.message || 'Unable to start the camera.');
    }
  }

  function stopCamera() {
    if (streamRef.current) streamRef.current.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    descriptorRef.current = null;
    detectedFacesRef.current = 0;
    setCameraReady(false);
    setFaceCount(0);
    setCaptured(false);
    onChange(null);
    setMessage('Camera stopped.');
  }

  function updateConsent(event) {
    const allowed = event.target.checked;
    setConsentGiven(allowed);
    setCaptured(false);
    onChange(null);
  }

  function captureFace() {
    setError('');
    if (!consentGiven) {
      setError('Biometric consent is required before capturing the employee face.');
      return;
    }
    if (detectedFacesRef.current !== 1 || !descriptorRef.current || descriptorRef.current.length !== 128) {
      setError(detectedFacesRef.current > 1
        ? 'Only one face can be in view at a time.'
        : 'A single clear face must be detected before capture.');
      return;
    }
    try {
      const enrollment = {
        consentGiven: true,
        descriptor: descriptorRef.current,
        snapshot: captureFaceSnapshot(videoRef.current),
      };
      setCaptured(true);
      onChange(enrollment);
      setMessage('Face captured and ready to save.');
    } catch (captureError) {
      setError(captureError.message);
    }
  }

  return (
    <div className="employee-face-capture">
      <div className="employee-face-preview">
        <video ref={videoRef} autoPlay muted playsInline aria-label="Live employee face enrollment camera" />
        {!cameraReady && <div><Camera size={21} /><span>Employee face camera</span></div>}
      </div>
      <div className="employee-face-controls">
        <p className={`employee-face-message${faceCount === 1 ? ' ready' : faceCount > 1 || error || modelsError ? ' error' : ''}`} role={error || modelsError ? 'alert' : 'status'}>
          {modelsError || error || (cameraReady && faceCount === 1 ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />)}
          <span>{modelsError || error || message}</span>
        </p>
        {cameraReady && <small>{faceCount === 1 ? 'One face detected' : faceCount > 1 ? `${faceCount} faces detected` : 'No face detected'}</small>}
        <label className="employee-face-consent">
          <input type="checkbox" checked={consentGiven} onChange={updateConsent} />
          <span>I have the employee’s consent to securely enroll their face for attendance verification.</span>
        </label>
        <div className="employee-face-buttons">
          <button className="secondary-button" type="button" onClick={cameraReady ? stopCamera : startCamera} disabled={!modelsReady}>
            <Camera size={14} />{modelsReady ? cameraReady ? 'Stop camera' : 'Start camera' : 'Loading face models…'}
          </button>
          <button className="primary-button" type="button" onClick={captureFace} disabled={!cameraReady || faceCount !== 1 || !consentGiven}>
            <Fingerprint size={14} />{captured ? 'Capture again' : 'Capture face'}
          </button>
        </div>
        {captured && <span className="employee-face-captured"><CheckCircle2 size={14} />Consent recorded; face template is ready to save.</span>}
      </div>
    </div>
  );
}

export default function EmployeesPage() {
  const { user } = useAuth();
  const isHr = user.role === 'HR_MANAGER';
  const [employees, setEmployees] = useState([]);
  const [teams, setTeams] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [modal, setModal] = useState('');
  const [employeeForm, setEmployeeForm] = useState(emptyEmployee);
  const [editingId, setEditingId] = useState(null);
  const [teamForm, setTeamForm] = useState({ name: '', leaderId: '', departmentId: '', memberIds: [] });
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [employeeStep, setEmployeeStep] = useState(1);
  const [faceEnrollment, setFaceEnrollment] = useState(null);
  const [pendingCreatedEmployee, setPendingCreatedEmployee] = useState(null);
  const [faceTarget, setFaceTarget] = useState(null);
  const [faceModalEnrollment, setFaceModalEnrollment] = useState(null);
  const [faceModalError, setFaceModalError] = useState('');
  const [removingFace, setRemovingFace] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const data = await fetchDirectoryData(isHr);
      setError('');
      setEmployees(data.employees);
      setTeams(data.teams);
      setDepartments(data.departments);
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to load employee directory.');
    } finally {
      setLoading(false);
    }
  }, [isHr]);

  useEffect(() => {
    let active = true;
    fetchDirectoryData(isHr)
      .then((data) => {
        if (!active) return;
        setError('');
        setEmployees(data.employees);
        setTeams(data.teams);
        setDepartments(data.departments);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.error || 'Unable to load employee directory.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [isHr]);

  const visibleEmployees = useMemo(() => {
    const query = search.trim().toLowerCase();
    return employees.filter((person) => {
      const matchesRole = roleFilter === 'ALL' || person.role === roleFilter;
      const matchesSearch = !query || [
        fullName(person),
        person.employeeId,
        person.email,
        person.department?.name,
        person.team?.name,
        person.designation,
      ].some((value) => value?.toLowerCase().includes(query));
      return matchesRole && matchesSearch;
    });
  }, [employees, roleFilter, search]);

  function openCreateEmployee() {
    setEmployeeForm(emptyEmployee);
    setEditingId(null);
    setFormError('');
    setEmployeeStep(1);
    setFaceEnrollment(null);
    setPendingCreatedEmployee(null);
    setModal('employee');
  }

  function openEditEmployee(person) {
    setEmployeeForm({
      ...emptyEmployee,
      role: person.role,
      designation: person.designation || '',
      departmentId: person.departmentId || '',
      teamId: person.team?.id || '',
    });
    setEditingId(person.id);
    setFormError('');
    setEmployeeStep(1);
    setModal('employee');
  }

  function openFaceEnrollment(person) {
    setFaceTarget(person);
    setFaceModalEnrollment(null);
    setFaceModalError('');
    setModal('face');
  }

  async function submitEmployee(event) {
    event.preventDefault();
    setFormError('');
    if (!editingId && employeeStep === 1 && !pendingCreatedEmployee) {
      setEmployeeStep(2);
      return;
    }
    setSaving(true);
    const payload = {
      ...employeeForm,
      departmentId: employeeForm.departmentId || null,
      teamId: employeeForm.teamId || null,
    };
    let createdEmployee = pendingCreatedEmployee;
    try {
      if (editingId) {
        await api.patch(`/employees/${editingId}`, {
          role: payload.role,
          designation: payload.designation || null,
          departmentId: payload.departmentId,
          teamId: payload.teamId,
        });
      } else {
        if (!createdEmployee) {
          const { password, ...details } = payload;
          const { data } = await api.post('/employees', { ...details, ...(password ? { password } : {}) });
          createdEmployee = data;
          setPendingCreatedEmployee(createdEmployee);
        }
        if (faceEnrollment) {
          await api.post(`/attendance/face/enroll-for-user/${createdEmployee.id}`, faceEnrollment);
        }
      }
      setModal('');
      await loadData();
    } catch (requestError) {
      const message = requestError.response?.data?.error || 'Unable to save employee details.';
      setFormError(createdEmployee
        ? `Employee created; face enrollment was not saved. ${message} Retry enrollment or close this dialog and re-enroll from the employee card.`
        : message);
      if (createdEmployee) await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function saveFaceForTarget() {
    if (!faceTarget || !faceModalEnrollment) return;
    setRemovingFace(false);
    setSaving(true);
    setFaceModalError('');
    try {
      await api.post(`/attendance/face/enroll-for-user/${faceTarget.id}`, faceModalEnrollment);
      setEmployees((current) => current.map((person) => person.id === faceTarget.id
        ? { ...person, faceEnrolled: true }
        : person));
      setFaceTarget((current) => current ? { ...current, faceEnrolled: true } : current);
      setModal('');
    } catch (requestError) {
      setFaceModalError(requestError.response?.data?.error || 'Unable to save face enrollment.');
    } finally {
      setSaving(false);
    }
  }

  async function removeFaceForTarget() {
    if (!faceTarget) return;
    setRemovingFace(true);
    setSaving(true);
    setFaceModalError('');
    try {
      await api.delete('/attendance/face', { data: { userId: faceTarget.id } });
      setEmployees((current) => current.map((person) => person.id === faceTarget.id
        ? { ...person, faceEnrolled: false }
        : person));
      setFaceTarget((current) => current ? { ...current, faceEnrolled: false } : current);
      setFaceModalEnrollment(null);
    } catch (requestError) {
      setFaceModalError(requestError.response?.data?.error || 'Unable to reset face enrollment.');
    } finally {
      setSaving(false);
      setRemovingFace(false);
    }
  }

  async function toggleActive(person) {
    setError('');
    try {
      await api.patch(`/employees/${person.id}`, { isActive: !person.isActive });
      setEmployees((current) => current.map((item) => item.id === person.id ? { ...item, isActive: !item.isActive } : item));
    } catch (requestError) {
      setError(requestError.response?.data?.error || 'Unable to update employee status.');
    }
  }

  async function confirmDeleteEmployee() {
    if (!deleteTarget) return;
    setSaving(true);
    setFormError('');
    try {
      await api.delete(`/employees/${deleteTarget.id}`);
      setModal('');
      setDeleteTarget(null);
      await loadData();
    } catch (requestError) {
      setFormError(requestError.response?.data?.error || 'Unable to delete this employee.');
    } finally {
      setSaving(false);
    }
  }

  function openTeams() {
    setTeamForm({ name: '', leaderId: '', departmentId: '', memberIds: [] });
    setFormError('');
    setModal('teams');
  }

  function toggleMember(id) {
    setTeamForm((form) => ({
      ...form,
      memberIds: form.memberIds.includes(id)
        ? form.memberIds.filter((memberId) => memberId !== id)
        : [...form.memberIds, id],
    }));
  }

  async function submitTeam(event) {
    event.preventDefault();
    setFormError('');
    setSaving(true);
    try {
      await api.post('/teams', {
        name: teamForm.name,
        leaderId: teamForm.leaderId,
        departmentId: teamForm.departmentId || null,
        memberIds: teamForm.memberIds,
      });
      setTeamForm({ name: '', leaderId: '', departmentId: '', memberIds: [] });
      await loadData();
    } catch (requestError) {
      setFormError(requestError.response?.data?.error || 'Unable to create team.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="dashboard-page-content common-page-content employees-page">
      <PageHeading
        eyebrow={`SMART HR 360 / ${isHr ? 'PEOPLE' : 'TEAM'}`}
        title={isHr ? 'Employee directory' : 'My Assigned Team'}
        description={isHr ? 'A clear view of your people, departments, and team assignments.' : 'Read-only directory of employees assigned to the teams you lead.'}
        action={isHr && <div className="employee-heading-actions"><button className="secondary-button" type="button" onClick={openTeams}><Users size={15} />Manage Teams</button><button className="primary-button employee-add-button" type="button" onClick={openCreateEmployee}><Plus size={16} />Add Employee</button></div>}
      />
      {error && <DashboardError message={error} />}
      {loading ? <div className="employee-loading"><span className="loading-spinner" /> Loading employee directory…</div> : (
        <>
          {!isHr && <div className="team-readonly-note"><ShieldCheck size={17} /><span>Your view is limited to members of your assigned teams.</span></div>}
          {isHr && (
            <section className="employee-directory-toolbar">
              <label className="employee-search"><Search size={16} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, ID, department, team…" /></label>
              <label className="employee-role-filter"><span>Role</span><select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}><option value="ALL">All roles</option><option value="HR_MANAGER">HR Manager</option><option value="TEAM_LEADER">Team Leader</option><option value="EMPLOYEE">Employee</option></select><ChevronDown size={14} /></label>
              <span className="directory-count">{visibleEmployees.length} {visibleEmployees.length === 1 ? 'person' : 'people'}</span>
            </section>
          )}
          {visibleEmployees.length ? (
            <div className="employee-directory-grid">
              {visibleEmployees.map((person, index) => (
                <motion.article className={`employee-card${person.isActive ? '' : ' inactive'}`} key={person.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28, delay: Math.min(index * 0.035, 0.3) }}>
                  <div className="employee-card-top"><span className="employee-avatar">{person.firstName?.[0]}{person.lastName?.[0]}</span><div className="employee-card-badges"><span className={`employee-state${person.isActive ? ' active' : ''}`}><i />{person.isActive ? 'Active' : 'Inactive'}</span><span className={`employee-face-state${person.faceEnrolled ? ' enrolled' : ''}`}>{person.faceEnrolled ? <CheckCircle2 size={12} /> : <AlertCircle size={12} />}{person.faceEnrolled ? 'Face Enrolled' : 'Face Pending'}</span></div></div>
                  <div className="employee-identity"><h2>{fullName(person)}</h2><span>{person.designation || roleName(person.role)}</span></div>
                  <div className="employee-card-meta"><span><UserRound size={14} />{person.employeeId}</span><span><Mail size={14} />{person.email}</span></div>
                  <div className="employee-assignment-row"><span><Building2 size={14} />{person.department?.name || 'No department'}</span><span><Users size={14} />{person.team?.name || 'No team'}</span></div>
                  {person.leaveBalances?.length > 0 && <div className="employee-leave-summary"><strong>Leave balance</strong><span>{person.leaveBalances.map((balance) => `${balance.leaveType.code} ${Math.max(0, balance.allocatedDays - balance.usedDays)}`).join(' · ')}</span></div>}
                  {isHr && <div className="employee-card-actions"><span className={`employee-role-tag role-${person.role.toLowerCase()}`}>{roleName(person.role)}</span><button className="employee-icon-button" type="button" onClick={() => openEditEmployee(person)} aria-label={`Edit ${fullName(person)}`} title="Edit employee"><Pencil size={15} /></button>{person.id !== user.id && <button className="employee-icon-button employee-delete-button" type="button" onClick={() => { setDeleteTarget(person); setFormError(''); setModal('delete-employee'); }} aria-label={`Delete ${fullName(person)}`} title="Delete employee"><Trash2 size={15} /></button>}<button className={`employee-toggle${person.isActive ? ' active' : ''}`} type="button" onClick={() => toggleActive(person)}>{person.isActive ? 'Deactivate' : 'Activate'}</button><button className="employee-face-action" type="button" onClick={() => openFaceEnrollment(person)}><Fingerprint size={13} />Reset / Re-enroll Face</button></div>}
                </motion.article>
              ))}
            </div>
          ) : <div className="employee-empty-state"><span><Users size={22} /></span><h2>{isHr ? 'No matching people' : 'No team members yet'}</h2><p>{isHr ? 'Try another search or role filter.' : 'Employees assigned to your teams will appear here.'}</p></div>}
        </>
      )}

      <AnimatePresence>
        {modal === 'delete-employee' && deleteTarget && <Modal title="Delete employee?" description="This permanently removes the account and its related employee records." onClose={() => { setModal(''); setDeleteTarget(null); setFormError(''); }}>
          <p className="employee-delete-summary"><strong>{fullName(deleteTarget)}</strong><span>{deleteTarget.employeeId} · {deleteTarget.email}</span></p>
          {formError && <p className="form-feedback error" role="alert">{formError}</p>}
          <div className="employee-modal-actions">
            <button className="secondary-button" type="button" onClick={() => { setModal(''); setDeleteTarget(null); setFormError(''); }} disabled={saving}>Cancel</button>
            <button className="primary-button employee-delete-confirm" type="button" onClick={confirmDeleteEmployee} disabled={saving}>{saving ? 'Deleting…' : 'Delete employee'}</button>
          </div>
        </Modal>}
        {modal === 'employee' && <Modal title={editingId ? 'Edit employee' : 'Add employee'} description={editingId ? 'Update role, department, designation, and team assignment.' : 'Create a new account and assign it to a department or team.'} onClose={() => setModal('')}>
          <form className="employee-form" onSubmit={submitEmployee}>
            {!editingId && <div className="employee-wizard-progress"><span className={employeeStep === 1 ? 'current' : 'complete'}>1. Employee details</span><span className={employeeStep === 2 ? 'current' : ''}>2. Face enrollment</span></div>}
            {(!editingId && employeeStep === 1) || editingId ? <>
              {!editingId && <div className="employee-form-grid"><label>Employee ID<input required value={employeeForm.employeeId} onChange={(event) => setEmployeeForm({ ...employeeForm, employeeId: event.target.value })} /></label><label>Work email<input type="email" required value={employeeForm.email} onChange={(event) => setEmployeeForm({ ...employeeForm, email: event.target.value })} /></label><label>First name<input required value={employeeForm.firstName} onChange={(event) => setEmployeeForm({ ...employeeForm, firstName: event.target.value })} /></label><label>Last name<input required value={employeeForm.lastName} onChange={(event) => setEmployeeForm({ ...employeeForm, lastName: event.target.value })} /></label><label>Phone<input value={employeeForm.phone} onChange={(event) => setEmployeeForm({ ...employeeForm, phone: event.target.value })} /></label><label>Password <small>(optional; default: Welcome@123)</small><input type="password" minLength={8} value={employeeForm.password} onChange={(event) => setEmployeeForm({ ...employeeForm, password: event.target.value })} /></label></div>}
              <div className="employee-form-grid"><label>Role<select value={employeeForm.role} onChange={(event) => setEmployeeForm({ ...employeeForm, role: event.target.value })}><option value="EMPLOYEE">Employee</option><option value="TEAM_LEADER">Team Leader</option><option value="HR_MANAGER">HR Manager</option></select></label><label>Designation<input value={employeeForm.designation} onChange={(event) => setEmployeeForm({ ...employeeForm, designation: event.target.value })} /></label><label>Department<select value={employeeForm.departmentId} onChange={(event) => setEmployeeForm({ ...employeeForm, departmentId: event.target.value })}><option value="">No department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label>Team<select value={employeeForm.teamId} onChange={(event) => setEmployeeForm({ ...employeeForm, teamId: event.target.value })}><option value="">No team</option>{teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label></div>
            </> : <>
              <div className="employee-face-step-heading"><Fingerprint size={19} /><div><h3>Capture &amp; Enroll Face</h3><p>Optional now — required before attendance. The face template is encrypted and the captured image is stored privately.</p></div></div>
              <FaceEnrollmentCapture onChange={setFaceEnrollment} />
            </>}
            {formError && <p className="form-feedback error" role="alert">{formError}</p>}
            <div className="employee-modal-actions">
              <button className="secondary-button" type="button" onClick={() => employeeStep === 2 && !editingId ? setEmployeeStep(1) : setModal('')}>{employeeStep === 2 && !editingId ? 'Back' : 'Cancel'}</button>
              <button className="primary-button" type="submit" disabled={saving || (!editingId && employeeStep === 2 && !faceEnrollment && Boolean(pendingCreatedEmployee))}>{saving ? 'Saving…' : editingId ? 'Save changes' : employeeStep === 1 ? 'Continue to face enrollment' : faceEnrollment ? 'Create employee & enroll face' : 'Skip face & create employee'}</button>
            </div>
          </form>
        </Modal>}
        {modal === 'face' && faceTarget && <Modal title={`Face enrollment · ${fullName(faceTarget)}`} description="Capture a new face template or remove the current enrollment. Face enrollment is required before attendance." onClose={() => setModal('')} wide>
          <FaceEnrollmentCapture key={`${faceTarget.id}-${faceTarget.faceEnrolled}`} onChange={setFaceModalEnrollment} />
          {faceModalError && <p className="form-feedback error" role="alert">{faceModalError}</p>}
          <div className="employee-modal-actions">
            {faceTarget.faceEnrolled && <button className="secondary-button employee-reset-face-button" type="button" onClick={removeFaceForTarget} disabled={saving}>{removingFace ? 'Resetting…' : 'Reset enrollment'}</button>}
            <button className="secondary-button" type="button" onClick={() => setModal('')}>Cancel</button>
            <button className="primary-button" type="button" onClick={saveFaceForTarget} disabled={saving || !faceModalEnrollment}>{saving ? 'Saving…' : 'Save face enrollment'}</button>
          </div>
        </Modal>}
        {modal === 'teams' && <Modal title="Manage teams" description="Create a team, choose its team leader, and assign employee members." onClose={() => setModal('')} wide>
          <div className="teams-modal-content">
            <form className="employee-form team-create-form" onSubmit={submitTeam}>
              <div className="employee-form-grid"><label>Team name<input required value={teamForm.name} onChange={(event) => setTeamForm({ ...teamForm, name: event.target.value })} /></label><label>Team Leader<select required value={teamForm.leaderId} onChange={(event) => setTeamForm({ ...teamForm, leaderId: event.target.value })}><option value="">Select a team leader</option>{employees.filter((person) => person.role === 'TEAM_LEADER' && person.isActive).map((person) => <option key={person.id} value={person.id}>{fullName(person)} · {person.employeeId}</option>)}</select></label><label>Department<select value={teamForm.departmentId} onChange={(event) => setTeamForm({ ...teamForm, departmentId: event.target.value })}><option value="">No department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label></div>
              <fieldset className="team-member-picker"><legend>Assign members <span>{teamForm.memberIds.length} selected</span></legend><div className="team-member-options">{employees.filter((person) => person.role === 'EMPLOYEE' && person.isActive).map((person) => <label key={person.id} className={teamForm.memberIds.includes(person.id) ? 'selected' : ''}><input type="checkbox" checked={teamForm.memberIds.includes(person.id)} onChange={() => toggleMember(person.id)} /><span><strong>{fullName(person)}</strong><small>{person.employeeId}</small></span>{teamForm.memberIds.includes(person.id) && <Check size={15} />}</label>)}</div></fieldset>
              {formError && <p className="form-feedback error" role="alert">{formError}</p>}
              <div className="employee-modal-actions"><button className="primary-button" type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create team'}</button></div>
            </form>
            <div className="existing-teams"><h3>Current teams</h3>{teams.length ? teams.map((team) => <article key={team.id}><span className="team-list-icon"><Users size={16} /></span><div><strong>{team.name}</strong><small>{team.department?.name || 'No department'} · Led by {fullName(team.leader)}</small><small>{team.members.length} {team.members.length === 1 ? 'member' : 'members'}</small></div></article>) : <p>No teams have been created yet.</p>}</div>
          </div>
        </Modal>}
      </AnimatePresence>
    </div>
  );
}
