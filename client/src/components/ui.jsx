import { useEffect } from 'react';

// ---- formatting helpers -------------------------------------------------
export function formatMoney(n) {
  const value = Number(n || 0);
  return '₹' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function formatDate(s) {
  if (!s) return '—';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ---- small UI primitives ------------------------------------------------
export function Spinner({ label = 'Loading…' }) {
  return (
    <div className="state">
      <div className="spinner" /> <span>{label}</span>
    </div>
  );
}

export function ErrorBox({ message }) {
  if (!message) return null;
  return <div className="error-box">{message}</div>;
}

export function EmptyState({ message = 'Nothing here yet.' }) {
  return <div className="state muted">{message}</div>;
}

export function Badge({ status }) {
  const cls = { Paid: 'badge-green', Partial: 'badge-amber', Pending: 'badge-red' }[status] || 'badge-gray';
  return <span className={`badge ${cls}`}>{status}</span>;
}

// ---- modal --------------------------------------------------------------
export function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onMouseDown={onClose}>
      <div
        className={`modal ${wide ? 'modal-wide' : ''}`}
        onMouseDown={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// ---- confirm dialog -----------------------------------------------------
export function ConfirmDialog({ title = 'Confirm', message, confirmLabel = 'Delete', onConfirm, onCancel, busy }) {
  return (
    <Modal title={title} onClose={onCancel}>
      <p>{message}</p>
      <div className="form-actions">
        <button className="btn" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <button className="btn btn-danger" onClick={onConfirm} disabled={busy}>
          {busy ? 'Working…' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
