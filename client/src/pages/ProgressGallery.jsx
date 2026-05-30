import { useEffect, useState, useCallback } from 'react';
import { api, fileUrl } from '../api';
import { useCan } from '../auth';
import { Spinner, ErrorBox, EmptyState, Modal, ConfirmDialog, formatDate } from '../components/ui';

const AREAS = ['Foundation', 'Ground Floor', 'First Floor', 'Second Floor', 'Roof', 'Electrical Work', 'Plumbing', 'Finishing', 'Exterior', 'Other'];

export default function ProgressGallery() {
  const { canWrite, canDelete } = useCan();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ building_area: '', from: '', to: '' });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [viewing, setViewing] = useState(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
      setItems(await api.get(`/progress${qs ? `?${qs}` : ''}`));
    } catch (e) { setError(e.message); }
  }, [filters]);

  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);

  function setFilter(k, v) { setFilters((f) => ({ ...f, [k]: v })); }

  async function handleDelete() {
    try { await api.del(`/progress/${deleting.id}`); setDeleting(null); load(); }
    catch (e) { setError(e.message); setDeleting(null); }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Progress Photos</h1>
        {canWrite && <button className="btn btn-primary" onClick={() => setEditing({})}>+ Upload Progress</button>}
      </header>

      <div className="filters">
        <select value={filters.building_area} onChange={(e) => setFilter('building_area', e.target.value)}>
          <option value="">All areas</option>
          {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <label className="inline-date">From <input type="date" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} /></label>
        <label className="inline-date">To <input type="date" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} /></label>
      </div>

      <ErrorBox message={error} />

      {!items ? <Spinner /> : items.length === 0 ? (
        <EmptyState message="No progress photos yet." />
      ) : (
        <div className="gallery">
          {items.map((p) => (
            <div className="gallery-card" key={p.id}>
              <div className="gallery-img" onClick={() => p.file_path && setViewing(p)}>
                {p.file_path ? <img src={fileUrl(p.file_path)} alt={p.title} /> : <div className="thumb-placeholder">📷 No image</div>}
              </div>
              <div className="gallery-body">
                <strong>{p.title}</strong>
                <div className="muted tiny">{p.building_area || 'General'} · {formatDate(p.progress_date)}</div>
                {p.description && <p className="tiny">{p.description}</p>}
                <div className="muted tiny">By {p.uploaded_by_name || '—'}</div>
              </div>
              <div className="gallery-foot">
                {canWrite && <button className="icon-btn" onClick={() => setEditing(p)}>✏️</button>}
                {canDelete && <button className="icon-btn" onClick={() => setDeleting(p)}>🗑️</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && <ProgressForm initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {deleting && <ConfirmDialog message={`Delete progress photo "${deleting.title}"?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />}
      {viewing && (
        <Modal title={viewing.title} onClose={() => setViewing(null)} wide>
          <img src={fileUrl(viewing.file_path)} alt={viewing.title} className="full-img" />
          <p className="muted">{viewing.building_area} · {formatDate(viewing.progress_date)}</p>
          {viewing.description && <p>{viewing.description}</p>}
        </Modal>
      )}
    </div>
  );
}

function ProgressForm({ initial, onClose, onSaved }) {
  const isEdit = Boolean(initial.id);
  const [form, setForm] = useState({
    progress_date: (initial.progress_date || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
    title: initial.title || '',
    building_area: initial.building_area || '',
    description: initial.description || '',
  });
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.title.trim()) { setError('Title is required'); return; }
    if (!isEdit && !file) { setError('Please choose a photo to upload'); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v ?? ''));
      if (file) fd.append('file', file);
      if (isEdit) await api.upload(`/progress/${initial.id}`, fd, 'PUT');
      else await api.upload('/progress', fd, 'POST');
      onSaved();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <Modal title={isEdit ? 'Edit Progress' : 'Upload Progress Photo'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="form-grid">
          <label>Date<input type="date" value={form.progress_date} onChange={(e) => set('progress_date', e.target.value)} required /></label>
          <label>Building Area
            <select value={form.building_area} onChange={(e) => set('building_area', e.target.value)}>
              <option value="">— Select —</option>
              {AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </label>
        </div>
        <label>Title<input value={form.title} onChange={(e) => set('title', e.target.value)} required /></label>
        <label>Description / Notes<textarea value={form.description} onChange={(e) => set('description', e.target.value)} rows={3} /></label>
        <label>Photo (jpg, png, webp){isEdit ? ' — leave empty to keep current' : ''}
          <input type="file" accept=".jpg,.jpeg,.png,.webp" onChange={(e) => setFile(e.target.files[0] || null)} />
        </label>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Uploading…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
