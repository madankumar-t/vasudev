import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, fileUrl } from '../api';
import { Spinner, ErrorBox, formatMoney, formatDate, Badge, EmptyState } from '../components/ui';

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/reports/dashboard').then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <ErrorBox message={error} />;
  if (!data) return <Spinner />;

  const s = data.summary;
  const maxCat = Math.max(1, ...data.expenseByCategory.map((c) => c.amount));
  const maxMonth = Math.max(1, ...data.monthlyExpenses.map((m) => m.amount));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{data.project.project_name || 'Dashboard'}</h1>
          <p className="muted">{data.project.client_name} {data.project.site_location ? `· ${data.project.site_location}` : ''}</p>
        </div>
      </header>

      <section className="cards">
        <StatCard label="Estimated Budget" value={formatMoney(s.estimatedBudget)} tone="blue" />
        <StatCard label="Total Expenses" value={formatMoney(s.totalExpenses)} tone="red" />
        <StatCard label="Client Received" value={formatMoney(s.clientReceived)} tone="green" />
        <StatCard label="Paid to Vendors/Labour" value={formatMoney(s.vendorPaid)} tone="amber" />
        <StatCard label="Pending Balance (Budget − Expenses)" value={formatMoney(s.pendingBalance)} tone={s.pendingBalance < 0 ? 'red' : 'teal'} />
        <StatCard label="Client Received − Expenses" value={formatMoney(s.clientVsExpense)} tone={s.clientVsExpense < 0 ? 'red' : 'teal'} />
        <StatCard label="Client Received − Vendor Paid" value={formatMoney(s.clientVsVendor)} tone="teal" />
      </section>

      <div className="grid-2">
        <section className="panel">
          <h2>Expense by Category</h2>
          {data.expenseByCategory.length === 0 ? (
            <EmptyState message="No expenses recorded." />
          ) : (
            <div className="bars">
              {data.expenseByCategory.map((c) => (
                <div className="bar-row" key={c.category}>
                  <span className="bar-label">{c.category}</span>
                  <div className="bar-track">
                    <div className="bar-fill" style={{ width: `${(c.amount / maxCat) * 100}%` }} />
                  </div>
                  <span className="bar-value">{formatMoney(c.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="panel">
          <h2>Monthly Expense Summary</h2>
          {data.monthlyExpenses.length === 0 ? (
            <EmptyState message="No expenses recorded." />
          ) : (
            <div className="bars">
              {data.monthlyExpenses.map((m) => (
                <div className="bar-row" key={m.month}>
                  <span className="bar-label">{m.month}</span>
                  <div className="bar-track">
                    <div className="bar-fill teal" style={{ width: `${(m.amount / maxMonth) * 100}%` }} />
                  </div>
                  <span className="bar-value">{formatMoney(m.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <div className="grid-2">
        <section className="panel">
          <div className="panel-head">
            <h2>Recent Expenses</h2>
            <Link to="/expenses" className="link">View all</Link>
          </div>
          {data.recentExpenses.length === 0 ? <EmptyState /> : (
            <ul className="mini-list">
              {data.recentExpenses.map((e) => (
                <li key={e.id}>
                  <div>
                    <strong>{e.category_name || 'Uncategorized'}</strong>
                    <span className="muted"> · {e.vendor_name || '—'} · {formatDate(e.expense_date)}</span>
                  </div>
                  <div className="right">
                    <span>{formatMoney(e.amount)}</span> <Badge status={e.payment_status} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2>Recent Payments</h2>
            <Link to="/payments" className="link">View all</Link>
          </div>
          {data.recentPayments.length === 0 ? <EmptyState /> : (
            <ul className="mini-list">
              {data.recentPayments.map((p) => (
                <li key={p.id}>
                  <div>
                    <strong>{p.payment_type === 'client_in' ? 'Client' : 'Vendor/Labour'}</strong>
                    <span className="muted"> · {p.party_name || p.vendor_name || '—'} · {formatDate(p.payment_date)}</span>
                  </div>
                  <span className={p.payment_type === 'client_in' ? 'pos' : 'neg'}>
                    {p.payment_type === 'client_in' ? '+' : '−'}{formatMoney(p.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h2>Recent Progress</h2>
          <Link to="/progress" className="link">View gallery</Link>
        </div>
        {data.recentProgress.length === 0 ? <EmptyState /> : (
          <div className="thumb-row">
            {data.recentProgress.map((p) => (
              <div className="thumb" key={p.id}>
                {p.file_path ? (
                  <img src={fileUrl(p.file_path)} alt={p.title} />
                ) : (
                  <div className="thumb-placeholder">📷</div>
                )}
                <div className="thumb-cap">
                  <strong>{p.title}</strong>
                  <span className="muted">{p.building_area || ''} · {formatDate(p.progress_date)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function StatCard({ label, value, tone }) {
  return (
    <div className={`stat-card ${tone}`}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
    </div>
  );
}
