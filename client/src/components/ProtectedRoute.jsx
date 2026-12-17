import { Navigate, Outlet } from 'react-router-dom';
import useAuth from '../context/useAuth';

export default function ProtectedRoute({ allowedRoles }) {
  const { user, loading } = useAuth();

  if (loading) {
    return <main className="route-loading" aria-label="Loading account">Loading your workspace…</main>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const rolePaths = {
      HR_MANAGER: '/hr',
      TEAM_LEADER: '/tl',
      EMPLOYEE: '/employee',
    };
    return <Navigate to={rolePaths[user.role] || '/login'} replace />;
  }
  return <Outlet />;
}
