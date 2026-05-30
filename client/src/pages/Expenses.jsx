import { useEffect, useState, useCallback } from 'react';
import { api, fileUrl } from '../api';
import { useCan } from '../auth';
import { Spinner, ErrorBox, EmptyState, Modal, ConfirmDialog, Badge, formatMoney, formatDate } from '../components/ui';

const STATUS = ['Paid', 'Partial', 'Pending'];
const MODES = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other'];

const emptyForm = {
  expense_date: new Date().toISOString().slice(0, 10),
  category_id: '',
  subcategory: '',
  vendor_id: '',
  description: '',
  amount: '',
  payment_status: 'Pending',
  payment_mode: '',
  reference_number: '',
  notes: '',
};

export default function Expenses() {
  const { canWrite, canDelete } = useCan();
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [filters, setFilters] = useState({ search: '', category_id: '', vendor_id: '', payment_status: '', from: '', to: '' });
  const [editing, setEditing] = useState(null); // null | {} (new) | expense
  const [deleting, setDeleting] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();
      const data = await api.get(`/expenses${qs ? `?${qs}` : ''}`);
      setResult(data);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    api.get('/categories').then(setCategories).catch(() => {});
    api.get('/vendors').then(setVendors).catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 250); // debounce search/filter changes
    return () => clearTimeout(t);
  }, [load]);

  function setFilter(k, v) {
    setFilters((f) => ({ ...f, [k]: v }));
  }

  async function handleDelete() {
    try {
      await api.del(`/expenses/${deleting.id}`);
      setDeleting(null);
      load();
    } catch (e) {
      setError(e.message);
      setDeleting(null);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Expenses</h1>
        {canWrite && (
          <button className="btn btn-primary" onClick={() => setEditing({ ...emptyForm })}>
            + Add Expense
          </button>
        )}
      </header>

      <div className="filters">
        <input
          placeholder="Search description, vendor, reference…"
          value={filters.search}
          onChange={(e) => setFilter('search', e.target.value)}
        />
        <select value={filters.category_id} onChange={(e) => setFilter('category_id', e.target.value)}>
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filters.vendor_id} onChange={(e) => setFilter('vendor_id', e.target.value)}>
          <option value="">All vendors</option>
          {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        <select value={filters.payment_status} onChange={(e) => setFilter('payment_status', e.target.value)}>
          <option value="">Any status</option>
          {STATUS.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <label className="inline-date">From <input type="date" value={filters.from} onChange={(e) => setFilter('from', e.target.value)} /></label>
        <label className="inline-date">To <input type="date" value={filters.to} onChange={(e) => setFilter('to', e.target.value)} /></label>
      </div>

      <ErrorBox message={error} />

      {result && (
        <div className="result-bar">
          <span>{result.count} expense(s)</span>
          <strong>Total: {formatMoney(result.total)}</strong>
        </div>
      )}

      {loading ? (
        <Spinner />
      ) : !result || result.expenses.length === 0 ? (
        <EmptyState message="No expenses match your filters." />
      ) : (
        <>
          {/* Desktop table */}
          <div className="table-wrap desktop-only">
            <table>
              <thead>
                <tr>
                  <th>Date</th><th>Category</th><th>Vendor</th><th>Description</th>
                  <th className="num">Amount</th><th>Status</th><th>Mode</th><th>Bill</th><th></th>
                </tr>
              </thead>
              <tbody>
                {result.expenses.map((e) => (
                  <tr key={e.id}>
                    <td>{formatDate(e.expense_date)}</td>
                    <td>{e.category_name || '—'}{e.subcategory ? <span className="muted"> / {e.subcategory}</span> : ''}</td>
                    <td>{e.vendor_name || '—'}</td>
                    <td>{e.description || '—'}</td>
                    <td className="num">{formatMoney(e.amount)}</td>
                    <td><Badge status={e.payment_status} /></td>
                    <td>{e.payment_mode || '—'}</td>
                    <td>{e.file_path ? <a href={fileUrl(e.file_path)} target="_blank" rel="noreferrer" className="link">View</a> : '—'}</td>
                    <td className="row-actions">
                      {canWrite && <button className="icon-btn" title="Edit" onClick={() => setEditing(e)}>✏️</button>}
                      {canDelete && <button className="icon-btn" title="Delete" onClick={() => setDeleting(e)}>🗑️</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="card-list mobile-only">
            {result.expenses.map((e) => (
              <div className="data-card" key={e.id}>
                <div className="data-card-head">
                  <strong>{e.category_name || 'Uncategorized'}</strong>
                  <span>{formatMoney(e.amount)}</span>
                </div>
                <div className="muted">{e.vendor_name || '—'} · {formatDate(e.expense_date)}</div>
                {e.description && <div>{e.description}</div>}
                <div className="data-card-foot">
                  <Badge status={e.payment_status} />
                  <div className="row-actions">
                    {e.file_path && <a href={fileUrl(e.file_path)} target="_blank" rel="noreferrer" className="link">Bill</a>}
                    {canWrite && <button className="icon-btn" onClick={() => setEditing(e)}>✏️</button>}
                    {canDelete && <button className="icon-btn" onClick={() => setDeleting(e)}>🗑️</button>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {editing && (
        <ExpenseForm
          initial={editing}
          categories={categories}
          vendors={vendors}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          message={`Delete this expense of ${formatMoney(deleting.amount)}? This cannot be undone.`}
          onConfirm={handleDelete}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}

function ExpenseForm({ initial, categories, vendors, onClose, onSaved }) {
  const isEdit = Boolean(initial.id);
  const [form, setForm] = useState({
    expense_date: (initial.expense_date || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
    category_id: initial.category_id || '',
    subcategory: initial.subcategory || '',
    vendor_id: initial.vendor_id || '',
    description: initial.description || '',
    amount: initial.amount ?? '',
    payment_status: initial.payment_status || 'Pending',
    payment_mode: initial.payment_mode || '',
    reference_number: initial.reference_number || '',
    notes: initial.notes || '',
  });
  const [file, setFile] = useState(null);
  const [removeFile, setRemoveFile] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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
      if (isEdit) await api.upload(`/expenses/${initial.id}`, fd, 'PUT');
      else await api.upload('/expenses', fd, 'POST');
      onSaved();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={isEdit ? 'Edit Expense' : 'Add Expense'} onClose={onClose} wide>
      <form className="form" onSubmit={submit}>
        <ErrorBox message={error} />
        <div className="form-grid">
          <label>Date<input type="date" value={form.expense_date} onChange={(e) => set('expense_date', e.target.value)} required /></label>
          <label>Amount (₹)<input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => set('amount', e.target.value)} required /></label>
          <label>Category
            <select value={form.category_id} onChange={(e) => set('category_id', e.target.value)}>
              <option value="">— Select —</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>Subcategory<input value={form.subcategory} onChange={(e) => set('subcategory', e.target.value)} /></label>
          <label>Vendor/Labour
            <select value={form.vendor_id} onChange={(e) => set('vendor_id', e.target.value)}>
              <option value="">— None —</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.type})</option>)}
            </select>
          </label>
          <label>Payment Status
            <select value={form.payment_status} onChange={(e) => set('payment_status', e.target.value)}>
              {STATUS.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label>Payment Mode
            <select value={form.payment_mode} onChange={(e) => set('payment_mode', e.target.value)}>
              <option value="">— None —</option>
              {MODES.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label>Reference No.<input value={form.reference_number} onChange={(e) => set('reference_number', e.target.value)} /></label>
        </div>
        <label>Description<textarea value={form.description} onChange={(e) => set('description', e.target.value)} rows={2} /></label>
        <label>Notes<textarea value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} /></label>
        <label>Bill / Receipt / Invoice (jpg, png, webp, pdf — max 10MB)
          <input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf" onChange={(e) => setFile(e.target.files[0] || null)} />
        </label>
        {isEdit && initial.file_path && !file && (
          <label className="checkbox">
            <input type="checkbox" checked={removeFile} onChange={(e) => setRemoveFile(e.target.checked)} /> Remove current file
          </label>
        )}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  );
}
