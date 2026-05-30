import { useEffect, useState } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';
import { Spinner, ErrorBox, EmptyState, Modal, ConfirmDialog, formatDate } from '../components/ui';

const ROLES = [
  { value: 'admin', label: 'Admin' },
  { value: 'accountant', label: 'Accountant' },
  { value: 'readonly', label: 'Read Only' },
];

export default function Users() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  async function load() {
    setError('');
    try { setUsers(await api.get('/users')); } catch (e) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function handleDelete() {
    try { await api.del(`/users/${deleting.id}`); setDeleting(null); load(); }
    catch (e) { setError(e.message); setDeleting(null); }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>User Management</h1>
        <button className="btn btn-primary" onClick={() => setEditing({ role: 'readonly' })}>+ Add User</button>
      </header>

      <ErrorBox message={error} />

      {!users ? <Spinner /> : users.length === 0 ? <EmptyState /> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Created</th><th></th></tr></thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}{u.id === me.id ? <span className="muted"> (you)</span> : ''}</td>
                  <td>{u.username}</td>
                  <td><span className="badge badge-gray">{ROLES.find((r) => r.value === u.role)?.label || u.role}</span></td>
                  <td>{formatDate(u.created_at)}</td>
                  <td className="row-actions">
                    <button className="icon-btn" onClick={() => setEditing(u)}>✏️</button>
                    {u.id !== me.id && <button className="icon-btn" onClick={() => setDeleting(u)}>🗑️</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && <UserForm initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {deleting && <ConfirmDialog message={`Delete user "${deleting.username}"?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />}
    </div>
  );
}

function UserForm({ initial, onClose, onSaved }) {
  const isEdit = Boolean(initial.id);
  const [form, setForm] = useState({
    name: initial.name || '', username: initial.username || '',
    password: '', role: initial.role || 'readonly',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim() || !form.username.trim()) { setError('Name and username are required'); return; }
    if (!isEdit && !form.password) { setError('Password is required for a new user'); return; }
    setBusy(true);
    try {
      const payload = { name: form.name, username: form.username, role: form.role };
      if (form.password) payload.password = form.password;
      if (isEdit) await api.put(`/users/${initial.id}`, payload);
      else await api.post('/users', payload);
      onSaved();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <Modal title={isEdit ? 'Edit User' : 'Add User'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="form-grid">
          <label>Name<input value={form.name} onChange={(e) => set('name', e.target.value)} required /></label>
          <label>Username<input value={form.username} onChange={(e) => set('username', e.target.value)} required /></label>
          <label>Role
            <select value={form.role} onChange={(e) => set('role', e.target.value)}>
              {ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </label>
          <label>{isEdit ? 'New Password (optional)' : 'Password'}<input type="password" value={form.password} onChange={(e) => set('password', e.target.value)} /></label>
        </div>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
