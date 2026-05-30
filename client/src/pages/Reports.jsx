import { useEffect, useState, useCallback } from 'react';
import { api, getToken } from '../api';
import { Spinner, ErrorBox, EmptyState, formatMoney, formatDate } from '../components/ui';

const TABS = [
  { key: 'expenses', label: 'Expense Report' },
  { key: 'daily-progress', label: 'Daily Progress' },
  { key: 'payment-balance', label: 'Payment Balance' },
  { key: 'vendor-wise', label: 'Vendor-wise' },
  { key: 'monthly-summary', label: 'Monthly Summary' },
];

// Trigger an authenticated CSV download via fetch + blob (so the token is sent).
async function downloadCsv(path, filename) {
  const res = await fetch(`/api${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error('Export failed');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
}

export default function Reports() {
  const [tab, setTab] = useState('expenses');
  const [range, setRange] = useState({ from: '', to: '' });
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const qs = new URLSearchParams(Object.entries(range).filter(([, v]) => v)).toString();
  const usesRange = tab === 'expenses' || tab === 'daily-progress' || tab === 'payment-balance';

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const suffix = usesRange && qs ? `?${qs}` : '';
      setData(await api.get(`/reports/${tab}${suffix}`));
    } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, [tab, qs, usesRange]);

  useEffect(() => { load(); }, [load]);

  const exportName = { expenses: 'expenses.csv', payments: 'payments.csv', 'vendor-wise': 'vendor-wise.csv', 'monthly-summary': 'monthly-summary.csv' };
  const exportPath = (key) => `/reports/${key}/export${usesRange && qs ? `?${qs}` : ''}`;

  return (
    <div className="page">
      <header className="page-head no-print">
        <h1>Reports</h1>
        <button className="btn" onClick={() => window.print()}>🖨️ Print</button>
      </header>

      <div className="tabs no-print">
        {TABS.map((t) => (
          <button key={t.key} className={`tab ${tab === t.key ? 'active' : ''}`} onClick={() => setTab(t.key)}>{t.label}</button>
        ))}
      </div>

      {usesRange && (
        <div className="filters no-print">
          <label className="inline-date">From <input type="date" value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} /></label>
          <label className="inline-date">To <input type="date" value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} /></label>
          {(range.from || range.to) && <button className="btn btn-ghost" onClick={() => setRange({ from: '', to: '' })}>Clear</button>}
        </div>
      )}

      <ErrorBox message={error} />

      {loading ? <Spinner /> : (
        <div className="report-area">
          {tab === 'expenses' && <ExpenseReport data={data} onExport={() => downloadCsv(exportPath('expenses'), exportName.expenses)} />}
          {tab === 'daily-progress' && <DailyProgress data={data} />}
          {tab === 'payment-balance' && <PaymentBalance data={data} onExport={() => downloadCsv(exportPath('payments'), exportName.payments)} />}
          {tab === 'vendor-wise' && <VendorWise data={data} onExport={() => downloadCsv('/reports/vendor-wise/export', exportName['vendor-wise'])} />}
          {tab === 'monthly-summary' && <MonthlySummary data={data} onExport={() => downloadCsv('/reports/monthly-summary/export', exportName['monthly-summary'])} />}
        </div>
      )}
    </div>
  );
}

function ExportBtn({ onExport }) {
  const [err, setErr] = useState('');
  return (
    <div className="no-print">
      <button className="btn btn-secondary" onClick={() => onExport().catch((e) => setErr(e.message))}>⬇ Export CSV</button>
      {err && <span className="neg tiny"> {err}</span>}
    </div>
  );
}

function ExpenseReport({ data, onExport }) {
  if (!data) return <EmptyState />;
  return (
    <>
      <div className="report-head"><h2>Expense Report · Total {formatMoney(data.total)}</h2><ExportBtn onExport={onExport} /></div>
      <div className="grid-2">
        <section className="panel">
          <h3>By Category</h3>
          <ReportTable headers={['Category', 'Count', 'Amount']} rows={data.byCategory.map((r) => [r.category, r.count, formatMoney(r.amount)])} />
        </section>
        <section className="panel">
          <h3>By Vendor/Labour</h3>
          <ReportTable headers={['Vendor', 'Count', 'Amount']} rows={data.byVendor.map((r) => [r.vendor, r.count, formatMoney(r.amount)])} />
        </section>
      </div>
    </>
  );
}

function DailyProgress({ data }) {
  if (!data || data.entries.length === 0) return <EmptyState message="No progress entries in range." />;
  return (
    <section className="panel">
      <h2>Daily Progress Report</h2>
      <ReportTable
        headers={['Date', 'Area', 'Title', 'Notes', 'Uploaded By']}
        rows={data.entries.map((e) => [formatDate(e.progress_date), e.building_area || '—', e.title, e.description || '—', e.uploaded_by_name || '—'])}
      />
    </section>
  );
}

function PaymentBalance({ data, onExport }) {
  if (!data) return <EmptyState />;
  return (
    <>
      <div className="report-head"><h2>Payment Balance Report</h2><ExportBtn onExport={onExport} /></div>
      <div className="cards">
        <div className="stat-card green"><div className="stat-label">Client Received</div><div className="stat-value">{formatMoney(data.totalIn)}</div></div>
        <div className="stat-card amber"><div className="stat-label">Vendor/Labour Paid</div><div className="stat-value">{formatMoney(data.totalOut)}</div></div>
        <div className="stat-card teal"><div className="stat-label">Balance</div><div className="stat-value">{formatMoney(data.balance)}</div></div>
      </div>
      <section className="panel">
        <h3>Payment Mode Breakdown</h3>
        <ReportTable
          headers={['Type', 'Mode', 'Count', 'Amount']}
          rows={data.byMode.map((r) => [r.payment_type === 'client_in' ? 'Client' : 'Vendor/Labour', r.mode, r.count, formatMoney(r.amount)])}
        />
      </section>
    </>
  );
}

function VendorWise({ data, onExport }) {
  if (!data || data.vendors.length === 0) return <EmptyState message="No vendors." />;
  return (
    <>
      <div className="report-head"><h2>Vendor-wise Expense Report</h2><ExportBtn onExport={onExport} /></div>
      <section className="panel">
        <ReportTable
          headers={['Name', 'Type', 'Total Expense', 'Total Paid', 'Pending']}
          rows={data.vendors.map((v) => [v.name, v.type, formatMoney(v.total_expense), formatMoney(v.total_paid), formatMoney(v.pending)])}
        />
      </section>
    </>
  );
}

function MonthlySummary({ data, onExport }) {
  if (!data || data.months.length === 0) return <EmptyState message="No data." />;
  return (
    <>
      <div className="report-head"><h2>Monthly Summary Report</h2><ExportBtn onExport={onExport} /></div>
      <section className="panel">
        <ReportTable
          headers={['Month', 'Expenses', 'Client Received', 'Vendor/Labour Paid', 'Net Balance']}
          rows={data.months.map((m) => [m.month, formatMoney(m.expenses), formatMoney(m.clientIn), formatMoney(m.vendorOut), formatMoney(m.netBalance)])}
        />
      </section>
    </>
  );
}

function ReportTable({ headers, rows }) {
  if (rows.length === 0) return <EmptyState />;
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{headers.map((h, i) => <th key={i} className={i === 0 ? '' : 'num'}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j} className={j === 0 ? '' : 'num'}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
