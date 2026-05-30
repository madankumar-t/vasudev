import { useEffect, useState } from 'react';
import { api } from '../api';
import { useCan } from '../auth';
import { Spinner, ErrorBox, formatMoney, formatDate } from '../components/ui';

export default function ProjectSettings() {
  const { isAdmin } = useCan();
  const [project, setProject] = useState(null);
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/project').then((p) => { setProject(p); setForm({
      project_name: p.project_name || '', client_name: p.client_name || '',
      site_location: p.site_location || '', start_date: (p.start_date || '').slice(0, 10),
      estimated_budget: p.estimated_budget ?? 0, notes: p.notes || '',
    }); }).catch((e) => setError(e.message));
  }, []);

  if (error && !project) return <ErrorBox message={error} />;
  if (!form) return <Spinner />;

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e) {
    e.preventDefault();
    setError(''); setMsg(''); setBusy(true);
    try {
      const saved = await api.put('/project', form);
      setProject(saved);
      setMsg('Project details saved.');
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <div className="page">
      <header className="page-head"><h1>Project Settings</h1></header>

      {!isAdmin && (
        <div className="panel readonly-summary">
          <h2>{project.project_name}</h2>
          <dl className="detail-list">
            <div><dt>Client</dt><dd>{project.client_name || '—'}</dd></div>
            <div><dt>Site Location</dt><dd>{project.site_location || '—'}</dd></div>
            <div><dt>Start Date</dt><dd>{formatDate(project.start_date)}</dd></div>
            <div><dt>Estimated Budget</dt><dd>{formatMoney(project.estimated_budget)}</dd></div>
            <div><dt>Notes</dt><dd>{project.notes || '—'}</dd></div>
          </dl>
          <p className="muted tiny">Only an Admin can edit project details.</p>
        </div>
      )}

      {isAdmin && (
        <form className="form panel" onSubmit={submit}>
          <ErrorBox message={error} />
          {msg && <div className="success-box">{msg}</div>}
          <div className="form-grid">
            <label>Project Name<input value={form.project_name} onChange={(e) => set('project_name', e.target.value)} required /></label>
            <label>Client Name<input value={form.client_name} onChange={(e) => set('client_name', e.target.value)} /></label>
            <label>Site Location<input value={form.site_location} onChange={(e) => set('site_location', e.target.value)} /></label>
            <label>Start Date<input type="date" value={form.start_date} onChange={(e) => set('start_date', e.target.value)} /></label>
            <label>Estimated Budget (₹)<input type="number" min="0" step="0.01" value={form.estimated_budget} onChange={(e) => set('estimated_budget', e.target.value)} /></label>
          </div>
          <label>Notes<textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={4} /></label>
          <div className="form-actions">
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save Changes'}</button>
          </div>
        </form>
      )}
    </div>
  );
}
