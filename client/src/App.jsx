import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import useAuth from './context/useAuth';
import { ThemeProvider } from './context/ThemeContext';
import ProtectedRoute from './components/ProtectedRoute';
import AppLayout from './components/AppLayout';
import LoginPage from './pages/LoginPage';

const HrDashboard = lazy(() => import('./pages/hr/HrDashboard'));
const TlDashboard = lazy(() => import('./pages/tl/TlDashboard'));
const EmployeeDashboard = lazy(() => import('./pages/employee/EmployeeDashboard'));
const AttendancePage = lazy(() => import('./pages/common/AttendancePage'));
const LeavePage = lazy(() => import('./pages/common/LeavePage'));
const SettingsPage = lazy(() => import('./pages/common/SettingsPage'));
const EmployeesPage = lazy(() => import('./pages/common/EmployeesPage'));
const ReportsPage = lazy(() => import('./pages/common/ReportsPage'));
const AdminOperationsPage = lazy(() => import('./pages/hr/AdminOperationsPage'));

function AppRoutes() {
  const { user } = useAuth();
  const home = user
    ? ({ HR_MANAGER: '/hr', TEAM_LEADER: '/tl', EMPLOYEE: '/employee' }[user.role] || '/login')
    : '/login';

  return (
    <Suspense fallback={<main className="route-loading" aria-label="Loading workspace">Loading your workspace…</main>}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<AppLayout />}>
            <Route element={<ProtectedRoute allowedRoles={['HR_MANAGER']} />}>
              <Route path="/hr" element={<HrDashboard />} />
            </Route>
            <Route element={<ProtectedRoute allowedRoles={['TEAM_LEADER']} />}>
              <Route path="/tl" element={<TlDashboard />} />
            </Route>
            <Route element={<ProtectedRoute allowedRoles={['EMPLOYEE']} />}>
              <Route path="/employee" element={<EmployeeDashboard />} />
            </Route>
            <Route path="/attendance" element={<AttendancePage />} />
            <Route path="/leave" element={<LeavePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route element={<ProtectedRoute allowedRoles={['HR_MANAGER', 'TEAM_LEADER']} />}>
              <Route path="/employees" element={<EmployeesPage />} />
              <Route path="/reports" element={<ReportsPage />} />
            </Route>
            <Route element={<ProtectedRoute allowedRoles={['HR_MANAGER']} />}>
              <Route path="/operations" element={<AdminOperationsPage />} />
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to={home} replace />} />
      </Routes>
    </Suspense>
  );
}

function App() {
  return (
    <ThemeProvider>
      <AuthProvider><AppRoutes /></AuthProvider>
    </ThemeProvider>
  );
}

export default App;
