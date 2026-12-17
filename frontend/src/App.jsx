import { useEffect, useState } from 'react';
import { apiFetch } from './api';
import LandingPage from './components/LandingPage';
import LoginPage from './components/LoginPage';
import MemberPortal from './components/MemberPortal';
import ExecutivePortal from './components/ExecutivePortal';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [showLogin, setShowLogin] = useState(false);
  const [staffAsMember, setStaffAsMember] = useState(() => {
    const saved = localStorage.getItem('taw_user');
    if (!saved) return false;
    const u = JSON.parse(saved);
    return u?.kind === 'staff' && u?.role === 'Executive';
  });

  useEffect(() => {
    const t = setTimeout(() => setBooting(false), 650);
    if (localStorage.getItem('taw_token')) {
      apiFetch('/auth/me')
        .then((d) => {
          if (d?.user) {
            localStorage.setItem('taw_user', JSON.stringify(d.user));
            setUser(d.user);
          }
        })
        .catch(() => {});
    }
    return () => clearTimeout(t);
  }, []);
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('taw_user');
    return saved ? JSON.parse(saved) : null;
  });

  function handleLogin(token, userInfo) {
    localStorage.setItem('taw_token', token);
    localStorage.setItem('taw_user', JSON.stringify(userInfo));
    setUser(userInfo);
    setStaffAsMember(userInfo.kind === 'staff' && userInfo.role === 'Executive');
  }

  function handleLogout() {
    localStorage.removeItem('taw_token');
    localStorage.removeItem('taw_user');
    setUser(null);
    setShowLogin(false);
  }

  if (booting) {
    return (
      <div className="splash-screen">
        <div className="splash-wheel-wrap">
          <div className="splash-wheel-ring" />
          <img src="/logo.jpg" alt="Transformation 108 Foundation" className="splash-logo" />
        </div>
        <div style={{ fontSize: '0.72rem', letterSpacing: '0.14em', color: '#0f5132', fontWeight: 700 }}>
          TRANSFORMATION 108 FOUNDATION
        </div>
        <div style={{ fontSize: '1.25rem', fontWeight: 700, color: '#0f172a' }}>
          Transformation Ashanti Welfare
        </div>
        <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
          Connecting Members. Strengthening Welfare.
        </div>
        <div className="splash-loader-track">
          <div className="splash-loader-bar" />
        </div>
      </div>
    );
  }

  if (!user) {
    return showLogin ? (
      <LoginPage onLogin={handleLogin} />
    ) : (
      <LandingPage onGetStarted={() => setShowLogin(true)} />
    );
  }

  const canAccessWorkspace =
    user.kind === 'staff' &&
    (user.role === 'Super Admin' || (Array.isArray(user.permissions) && user.permissions.length > 0));

  if (user.kind === 'member' || staffAsMember || !canAccessWorkspace) {
    return (
      <MemberPortal
        user={user}
        onLogout={handleLogout}
        onSwitchToWorkspace={canAccessWorkspace ? () => setStaffAsMember(false) : null}
      />
    );
  }

  return (
    <ExecutivePortal
      user={user}
      onLogout={handleLogout}
      onOpenMemberPortal={user.memberId ? () => setStaffAsMember(true) : null}
    />
  );
}
