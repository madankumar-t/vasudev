import { useEffect, useState, useCallback } from 'react';
import { api, fileUrl } from '../api';
import { useCan } from '../auth';
import { Spinner, ErrorBox, EmptyState, Modal, ConfirmDialog, formatMoney, formatDate } from '../components/ui';

const MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other'];

export default function Payments() {
  const { canWrite, canDelete } = useCan();
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [vendors, setVendors] = useState([]);
  const [filters, setFilters] = useState({ payment_type: '', party_name: '', from: '', to: '' });
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
      setResult(await api.get(`/payments${qs ? `?${qs}` : ''}`));
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => { api.get('/vendors').then(setVendors).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  function setFilter(k, v) { setFilters((f) => ({ ...f, [k]: v })); }

  async function handleDelete() {
    try { await api.del(`/payments/${deleting.id}`); setDeleting(null); load(); }
    catch (e) { setError(e.message); setDeleting(null); }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Payments</h1>
        {canWrite && (
          <div className="btn-group">
            <button className="btn btn-primary" onClick={() => setEditing({ payment_type: 'client_in' })}>+ Client Received</button>
            <button className="btn btn-secondary" onClick={() => setEditing({ payment_type: 'vendor_out' })}>+ Vendor/Labour Paid</button>
          </div>
        )}
      </header>

      <div className="filters">
        <select value={filters.payment_type} onChange={(e) => setFilter('payment_type', e.target.value)}>
          <option value="">All types</option>
          <option value="client_in">Client received</option>
          <option value="vendor_out">Vendor/Labour paid</option>
        </select>
        <input placeholder="Party name…" value={filters.party_name} onChange={(e) => setFilter('party_name', e.target.value)} />
        <label className="inline-date">From <input type="date" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} /></label>
        <label className="inline-date">To <input type="date" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} /></label>
      </div>

      <ErrorBox message={error} />

      {result && (
        <div className="result-bar three">
          <span className="pos">Received: {formatMoney(result.totalIn)}</span>
          <span className="neg">Paid: {formatMoney(result.totalOut)}</span>
          <strong>Balance: {formatMoney(result.balance)}</strong>
        </div>
      )}

      {loading ? <Spinner /> : !result || result.payments.length === 0 ? (
        <EmptyState message="No payments match your filters." />
      ) : (
        <>
          <div className="table-wrap desktop-only">
            <table>
              <thead>
                <tr><th>Date</th><th>Type</th><th>Party</th><th>Mode</th><th>Reference</th><th className="num">Amount</th><th>Proof</th><th></th></tr>
              </thead>
              <tbody>
                {result.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{formatDate(p.payment_date)}</td>
                    <td>{p.payment_type === 'client_in' ? <span className="pos">Client</span> : <span className="neg">Vendor/Labour</span>}</td>
                    <td>{p.party_name || p.vendor_name || '—'}</td>
                    <td>{p.payment_mode || '—'}</td>
                    <td>{p.reference_number || '—'}</td>
                    <td className="num">{formatMoney(p.amount)}</td>
                    <td>{p.file_path ? <a href={fileUrl(p.file_path)} target="_blank" rel="noreferrer" className="link">View</a> : '—'}</td>
                    <td className="row-actions">
                      {canWrite && <button className="icon-btn" onClick={() => setEditing(p)}>✏️</button>}
                      {canDelete && <button className="icon-btn" onClick={() => setDeleting(p)}>🗑️</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="card-list mobile-only">
            {result.payments.map((p) => (
              <div className="data-card" key={p.id}>
                <div className="data-card-head">
                  <strong>{p.party_name || p.vendor_name || '—'}</strong>
                  <span className={p.payment_type === 'client_in' ? 'pos' : 'neg'}>
                    {p.payment_type === 'client_in' ? '+' : '−'}{formatMoney(p.amount)}
                  </span>
                </div>
                <div className="muted">{p.payment_type === 'client_in' ? 'Client received' : 'Vendor/Labour paid'} · {formatDate(p.payment_date)}</div>
                {p.payment_mode && <div className="muted">{p.payment_mode} {p.reference_number ? `· ${p.reference_number}` : ''}</div>}
                <div className="data-card-foot">
                  {p.file_path ? <a href={fileUrl(p.file_path)} target="_blank" rel="noreferrer" className="link">Proof</a> : <span />}
                  <div className="row-actions">
                    {canWrite && <button className="icon-btn" onClick={() => setEditing(p)}>✏️</button>}
                    {canDelete && <button className="icon-btn" onClick={() => setDeleting(p)}>🗑️</button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {editing && (
        <PaymentForm initial={editing} vendors={vendors} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />
      )}
      {deleting && (
        <ConfirmDialog message={`Delete this payment of ${formatMoney(deleting.amount)}?`} onConfirm={handleDelete} onCancel={() => setDeleting(null)} />
      )}
    </div>
  );
}

function PaymentForm({ initial, vendors, onClose, onSaved }) {
  const isEdit = Boolean(initial.id);
  const [form, setForm] = useState({
    payment_type: initial.payment_type || 'vendor_out',
    payment_date: (initial.payment_date || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
    party_name: initial.party_name || '',
    vendor_id: initial.vendor_id || '',
    expense_id: initial.expense_id || '',
    amount: initial.amount ?? '',
    payment_mode: initial.payment_mode || '',
    reference_number: initial.reference_number || '',
    description: initial.description || '',
  });
  const [file, setFile] = useState(null);
  const [removeFile, setRemoveFile] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const isVendor = form.payment_type === 'vendor_out';

  function set(k, v) { setForm((f) => ({ ...f, [k]: v })); }

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!form.amount || Number(form.amount) < 0) { setError('Amount must be a positive number'); return; }
    setBusy(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v ?? ''));
      if (file) fd.append('file', file);
      if (removeFile) fd.append('remove_file', 'true');
      if (isEdit) await api.upload(`/payments/${initial.id}`, fd, 'PUT');
      else await api.upload('/payments', fd, 'POST');
      onSaved();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <Modal title={isEdit ? 'Edit Payment' : isVendor ? 'Vendor/Labour Payment' : 'Client Payment Received'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="form-grid">
          <label>Type
            <select value={form.payment_type} onChange={(e) => set('payment_type', e.target.value)}>
              <option value="client_in">Client received</option>
              <option value="vendor_out">Vendor/Labour paid</option>
            </select>
          </label>
          <label>Date<input type="date" value={form.payment_date} onChange={(e) => set('payment_date', e.target.value)} required /></label>
          <label>Amount (₹)<input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => set('amount', e.target.value)} required /></label>
          <label>Party Name<input value={form.party_name} onChange={(e) => set('party_name', e.target.value)} placeholder={isVendor ? 'Vendor/labour' : 'Client'} /></label>
          {isVendor && (
            <label>Vendor/Labour
              <select value={form.vendor_id} onChange={(e) => set('vendor_id', e.target.value)}>
                <option value="">— None —</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.type})</option>)}
              </select>
            </label>
          )}
          {isVendor && <label>Linked Expense ID<input type="number" value={form.expense_id} onChange={(e) => set('expense_id', e.target.value)} placeholder="optional" /></label>}
          <label>Payment Mode
            <select value={form.payment_mode} onChange={(e) => set('payment_mode', e.target.value)}>
              <option value="">— None —</option>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label>Reference No.<input value={form.reference_number} onChange={(e) => set('reference_number', e.target.value)} /></label>
        </div>
        <label>Description<textarea value={form.description} onChange={(e) => set('description', e.target.value)} rows={2} /></label>
        <label>Proof (optional — jpg, png, webp, pdf)
          <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={(e) => setFile(e.target.files[0] || null)} />
        </label>
        {isEdit && initial.file_path && !file && (
          <label className="checkbox"><input type="checkbox" checked={removeFile} onChange={(e) => setRemoveFile(e.target.checked)} /> Remove current file</label>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
