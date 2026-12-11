import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './auth/AuthContext';
import { BoardPage } from './board/BoardPage';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { OrgPage } from './pages/OrgPage';
import { ProjectPage } from './pages/ProjectPage';

export function App() {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'loading') {
    return (
      <div className="splash" aria-busy="true">
        <img src="/favicon.svg" alt="" width={48} height={48} />
        <p>Carregando…</p>
      </div>
    );
  }

  if (state.status === 'anonymous') {
    const from =
      location.pathname === '/login' || location.pathname === '/register' ? '/' : location.pathname;
    return (
      <Routes>
        <Route path="/register" element={<AuthPage mode="register" />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="*" element={<Navigate to="/login" replace state={{ from }} />} />
      </Routes>
    );
  }

  const back = (location.state as { from?: string } | null)?.from ?? '/';
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/o/:orgId" element={<OrgPage />} />
      <Route path="/o/:orgId/componentes" element={<OrgPage secao="componentes" />} />
      <Route path="/p/:projectId" element={<ProjectPage />} />
      <Route path="/p/:projectId/equipe" element={<ProjectPage secao="equipe" />} />
      <Route path="/b/:boardId" element={<BoardPage />} />
      <Route path="/login" element={<Navigate to={back} replace />} />
      <Route path="/register" element={<Navigate to="/" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
