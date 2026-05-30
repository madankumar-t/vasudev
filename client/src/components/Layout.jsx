import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';

const NAV = [
  { to: '/', label: 'Dashboard', icon: '📊', end: true },
  { to: '/expenses', label: 'Expenses', icon: '🧾' },
  { to: '/payments', label: 'Payments', icon: '💵' },
  { to: '/progress', label: 'Progress', icon: '📷' },
  { to: '/vendors', label: 'Vendors', icon: '👷' },
  { to: '/reports', label: 'Reports', icon: '📈' },
  { to: '/project', label: 'Project', icon: '🏗️' },
  { to: '/users', label: 'Users', icon: '👥', adminOnly: true },
];

// Items shown in the mobile bottom bar (kept short); the rest live in the drawer.
const MOBILE_PRIMARY = ['/', '/expenses', '/payments', '/progress'];

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const items = NAV.filter((n) => !n.adminOnly || user?.role === 'admin');

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  const roleLabel = { admin: 'Admin', accountant: 'Accountant', readonly: 'Read Only' }[user?.role] || user?.role;

  return (
    <div className="app-shell">
      {/* Desktop sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">🏛️</span>
          <div>
            <div className="brand-title">Vasudev</div>
            <div className="brand-sub">Constructions</div>
          </div>
        </div>
        <nav className="nav">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className="nav-link">
              <span className="nav-icon">{n.icon}</span>
              <span>{n.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="user-chip">
            <div className="avatar">{(user?.name || '?').charAt(0).toUpperCase()}</div>
            <div className="user-meta">
              <div className="user-name">{user?.name}</div>
              <div className="user-role">{roleLabel}</div>
            </div>
          </div>
          <button className="btn btn-ghost btn-block" onClick={handleLogout}>
            Logout
          </button>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="topbar">
        <button className="icon-btn" onClick={() => setDrawerOpen(true)} aria-label="Menu">
          ☰
        </button>
        <div className="topbar-title">Vasudev Constructions</div>
        <div className="avatar small">{(user?.name || '?').charAt(0).toUpperCase()}</div>
      </header>

      {/* Mobile drawer */}
      {drawerOpen && (
        <div className="drawer-overlay" onClick={() => setDrawerOpen(false)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head">
              <strong>{user?.name}</strong>
              <span className="user-role">{roleLabel}</span>
            </div>
            <nav className="nav">
              {items.map((n) => (
                <NavLink
                  key={n.to}
                  to={n.to}
                  end={n.end}
                  className="nav-link"
                  onClick={() => setDrawerOpen(false)}
                >
                  <span className="nav-icon">{n.icon}</span>
                  <span>{n.label}</span>
                </NavLink>
              ))}
            </nav>
            <button className="btn btn-ghost btn-block" onClick={handleLogout}>
              Logout
            </button>
          </div>
        </div>
      )}

      {/* Main content */}
      <main className="content">{children}</main>

      {/* Mobile bottom navigation */}
      <nav className="bottom-nav">
        {items
          .filter((n) => MOBILE_PRIMARY.includes(n.to))
          .map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className="bottom-link">
              <span className="nav-icon">{n.icon}</span>
              <span>{n.label}</span>
            </NavLink>
          ))}
        <button className="bottom-link" onClick={() => setDrawerOpen(true)}>
          <span className="nav-icon">⋯</span>
          <span>More</span>
        </button>
      </nav>
    </div>
  );
}
