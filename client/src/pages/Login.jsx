import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import { ErrorBox } from '../components/ui';

export default function Login() {
  const { login, user } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) {
    navigate('/', { replace: true });
  }

  async function onSubmit(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(username.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function quickFill(u, p) {
    setUsername(u);
    setPassword(p);
  }

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-brand">
          <span className="brand-mark">🏛️</span>
          <h1>Construction Expense &amp; Progress Manager</h1>
          <p className="muted">Sign in to manage your project</p>
        </div>
        <form onSubmit={onSubmit} className="form">
          <ErrorBox message={error} />
          <label>
            Username
            <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          </label>
          <button className="btn btn-primary btn-block" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
        <div className="login-hint">
          <p className="muted">Demo accounts (click to fill):</p>
          <div className="chip-row">
            <button className="chip" onClick={() => quickFill('admin', 'admin123')}>admin</button>
            <button className="chip" onClick={() => quickFill('accountant', 'accountant123')}>accountant</button>
            <button className="chip" onClick={() => quickFill('readonly', 'readonly123')}>readonly</button>
          </div>
          <p className="muted tiny">Please change these passwords after first use.</p>
        </div>
      </div>
    </div>
  );
}
