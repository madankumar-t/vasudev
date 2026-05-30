import { useEffect, useState } from 'react';
import { api } from '../api';
import { useCan } from '../auth';
import { Spinner, ErrorBox, EmptyState, Modal, ConfirmDialog, formatMoney } from '../components/ui';

const TYPES = ['Vendor', 'Labour', 'Contractor'];

export default function Vendors() {
  const { canWrite, canDelete } = useCan();
  const [vendors, setVendors] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  async function load() {
    setError('');
    try { setVendors(await api.get('/vendors')); } catch (e) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function handleDelete() {
    try { await api.del(`/vendors/${deleting.id}`); setDeleting(null); load(); }
    catch (e) { setError(e.message); setDeleting(null); }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Vendors &amp; Labour</h1>
        {canWrite && <button className="btn btn-primary" onClick={() => setEditing({ type: 'Vendor' })}>+ Add</button>}
      </header>

      <ErrorBox message={error} />

      {!vendors ? <Spinner /> : vendors.length === 0 ? <EmptyState message="No vendors yet." /> : (
        <>
          <div className="table-wrap desktop-only">
            <table>
              <thead>
                <tr><th>Name</th><th>Type</th><th>Phone</th><th className="num">Expense</th><th className="num">Paid</th><th className="num">Pending</th><th></th></tr>
              </thead>
              <tbody>
                {vendors.map((v) => (
                  <tr key={v.id}>
                    <td>{v.name}</td><td>{v.type}</td><td>{v.phone || '—'}</td>
                    <td className="num">{formatMoney(v.total_expense)}</td>
                    <td className="num">{formatMoney(v.total_paid)}</td>
                    <td className="num"><strong className={v.pending > 0 ? 'neg' : ''}>{formatMoney(v.pending)}</strong></td>
                    <td className="row-actions">
                      {canWrite && <button className="icon-btn" onClick={() => setEditing(v)}>✏️</button>}
                      {canDelete && <button className="icon-btn" onClick={() => setDeleting(v)}>🗑️</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-list mobile-only">
            {vendors.map((v) => (
              <div className="data-card" key={v.id}>
                <div className="data-card-head"><strong>{v.name}</strong><span className="muted">{v.type}</span></div>
                {v.phone && <div className="muted">{v.phone}</div>}
                <div className="vendor-totals">
                  <span>Exp: {formatMoney(v.total_expense)}</span>
                  <span>Paid: {formatMoney(v.total_paid)}</span>
                  <span className={v.pending > 0 ? 'neg' : ''}>Pending: {formatMoney(v.pending)}</span>
                </div>
                <div className="data-card-foot">
                  <span />
                  <div className="row-actions">
                    {canWrite && <button className="icon-btn" onClick={() => setEditing(v)}>✏️</button>}
                    {canDelete && <button className="icon-btn" onClick={() => setDeleting(v)}>🗑️</button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {editing && <VendorForm initial={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {deleting && <ConfirmDialog message={`Delete "${deleting.name}"? Linked expenses/payments will be unlinked.`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />}
    </div>
  );
}

function VendorForm({ initial, onClose, onSaved }) {
  const isEdit = Boolean(initial.id);
  const [form, setForm] = useState({
    name: initial.name || '', type: initial.type || 'Vendor',
    phone: initial.phone || '', address: initial.address || '', notes: initial.notes || '',
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) { setError('Name is required'); return; }
    setBusy(true);
    try {
      if (isEdit) await api.put(`/vendors/${initial.id}`, form);
      else await api.post('/vendors', form);
      onSaved();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <Modal title={isEdit ? 'Edit Vendor/Labour' : 'Add Vendor/Labour'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="form-grid">
          <label>Name<input value={form.name} onChange={(e) => set('name', e.target.value)} required /></label>
          <label>Type
            <select value={form.type} onChange={(e) => set('type', e.target.value)}>
              {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label>Phone<input value={form.phone} onChange={(e) => set('phone', e.target.value)} /></label>
        </div>
        <label>Address<input value={form.address} onChange={(e) => set('address', e.target.value)} /></label>
        <label>Notes<textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} /></label>
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
