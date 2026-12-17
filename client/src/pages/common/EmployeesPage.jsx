import { AnimatePresence, motion } from 'framer-motion';
import {
  Building2, Check, ChevronDown, Mail, Pencil, Plus, Search, ShieldCheck, Users, UserRound, X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
    setModal('employee');
  }

  async function submitEmployee(event) {
    event.preventDefault();
    setFormError('');
    setSaving(true);
    const payload = {
      ...employeeForm,
      departmentId: employeeForm.departmentId || null,
      teamId: employeeForm.teamId || null,
    };
    try {
      if (editingId) {
        await api.patch(`/employees/${editingId}`, {
          role: payload.role,
          designation: payload.designation || null,
          departmentId: payload.departmentId,
          teamId: payload.teamId,
        });
      } else {
        const { password, ...details } = payload;
        await api.post('/employees', { ...details, ...(password ? { password } : {}) });
      }
      setModal('');
      await loadData();
    } catch (requestError) {
      setFormError(requestError.response?.data?.error || 'Unable to save employee details.');
    } finally {
      setSaving(false);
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
                  <div className="employee-card-top"><span className="employee-avatar">{person.firstName?.[0]}{person.lastName?.[0]}</span><span className={`employee-state${person.isActive ? ' active' : ''}`}><i />{person.isActive ? 'Active' : 'Inactive'}</span></div>
                  <div className="employee-identity"><h2>{fullName(person)}</h2><span>{person.designation || roleName(person.role)}</span></div>
                  <div className="employee-card-meta"><span><UserRound size={14} />{person.employeeId}</span><span><Mail size={14} />{person.email}</span></div>
                  <div className="employee-assignment-row"><span><Building2 size={14} />{person.department?.name || 'No department'}</span><span><Users size={14} />{person.team?.name || 'No team'}</span></div>
                  {person.leaveBalances?.length > 0 && <div className="employee-leave-summary"><strong>Leave balance</strong><span>{person.leaveBalances.map((balance) => `${balance.leaveType.code} ${Math.max(0, balance.allocatedDays - balance.usedDays)}`).join(' · ')}</span></div>}
                  {isHr && <div className="employee-card-actions"><span className={`employee-role-tag role-${person.role.toLowerCase()}`}>{roleName(person.role)}</span><button className="employee-icon-button" type="button" onClick={() => openEditEmployee(person)} aria-label={`Edit ${fullName(person)}`} title="Edit employee"><Pencil size={15} /></button><button className={`employee-toggle${person.isActive ? ' active' : ''}`} type="button" onClick={() => toggleActive(person)}>{person.isActive ? 'Deactivate' : 'Activate'}</button></div>}
                </motion.article>
              ))}
            </div>
          ) : <div className="employee-empty-state"><span><Users size={22} /></span><h2>{isHr ? 'No matching people' : 'No team members yet'}</h2><p>{isHr ? 'Try another search or role filter.' : 'Employees assigned to your teams will appear here.'}</p></div>}
        </>
      )}

      <AnimatePresence>
        {modal === 'employee' && <Modal title={editingId ? 'Edit employee' : 'Add employee'} description={editingId ? 'Update role, department, designation, and team assignment.' : 'Create a new account and assign it to a department or team.'} onClose={() => setModal('')}>
          <form className="employee-form" onSubmit={submitEmployee}>
            {!editingId && <div className="employee-form-grid"><label>Employee ID<input required value={employeeForm.employeeId} onChange={(event) => setEmployeeForm({ ...employeeForm, employeeId: event.target.value })} /></label><label>Work email<input type="email" required value={employeeForm.email} onChange={(event) => setEmployeeForm({ ...employeeForm, email: event.target.value })} /></label><label>First name<input required value={employeeForm.firstName} onChange={(event) => setEmployeeForm({ ...employeeForm, firstName: event.target.value })} /></label><label>Last name<input required value={employeeForm.lastName} onChange={(event) => setEmployeeForm({ ...employeeForm, lastName: event.target.value })} /></label><label>Phone<input value={employeeForm.phone} onChange={(event) => setEmployeeForm({ ...employeeForm, phone: event.target.value })} /></label><label>Password <small>(optional; default: Welcome@123)</small><input type="password" minLength={8} value={employeeForm.password} onChange={(event) => setEmployeeForm({ ...employeeForm, password: event.target.value })} /></label></div>}
            <div className="employee-form-grid"><label>Role<select value={employeeForm.role} onChange={(event) => setEmployeeForm({ ...employeeForm, role: event.target.value })}><option value="EMPLOYEE">Employee</option><option value="TEAM_LEADER">Team Leader</option><option value="HR_MANAGER">HR Manager</option></select></label><label>Designation<input value={employeeForm.designation} onChange={(event) => setEmployeeForm({ ...employeeForm, designation: event.target.value })} /></label><label>Department<select value={employeeForm.departmentId} onChange={(event) => setEmployeeForm({ ...employeeForm, departmentId: event.target.value })}><option value="">No department</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label><label>Team<select value={employeeForm.teamId} onChange={(event) => setEmployeeForm({ ...employeeForm, teamId: event.target.value })}><option value="">No team</option>{teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label></div>
            {formError && <p className="form-feedback error" role="alert">{formError}</p>}
            <div className="employee-modal-actions"><button className="secondary-button" type="button" onClick={() => setModal('')}>Cancel</button><button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Create employee'}</button></div>
          </form>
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
