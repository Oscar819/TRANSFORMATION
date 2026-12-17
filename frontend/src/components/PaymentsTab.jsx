import { useEffect, useState } from 'react';
import { apiFetch, formatGhc } from '../api';

export default function PaymentsTab({ members, notify, notifyError, onRefreshDashboard }) {
  const [payments, setPayments] = useState([]);
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [memberSearch, setMemberSearch] = useState('');
  const [newPay, setNewPay] = useState({
    memberId: '',
    category: 'general',
    amount: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'Mobile Money',
    externalReference: '',
    notes: '',
  });
  const [memberObligations, setMemberObligations] = useState([]);
  const [selectedPayment, setSelectedPayment] = useState(null);

  async function loadPayments() {
    try {
      const q = new URLSearchParams({ search, category: catFilter, status: statusFilter });
      const res = await apiFetch(`/payments?${q.toString()}`);
      setPayments(res.payments || []);
    } catch (err) {
      notifyError(err.message);
    }
  }

  useEffect(() => {
    loadPayments();
  }, [search, catFilter, statusFilter]);

  useEffect(() => {
    if (!newPay.memberId) {
      setMemberObligations([]);
      return;
    }
    apiFetch(`/members/${newPay.memberId}`)
      .then((d) => {
        const open = (d.obligations || []).filter((o) => Number(o.remaining) > 0);
        setMemberObligations(open);
      })
      .catch(() => setMemberObligations([]));
  }, [newPay.memberId]);

  // Compute live allocation preview in pesewas
  const filteredObs = memberObligations.filter((o) => {
    if (newPay.category === 'welfare_due') return o.obligation_type === 'welfare_due';
    if (newPay.category === 'program_levy') return o.obligation_type === 'program_levy';
    return true;
  });

  let remainingPreview = Math.round((Number(newPay.amount) || 0) * 100);
  const previewAllocations = filteredObs.map((o) => {
    const owed = Math.round(Number(o.remaining) * 100);
    const alloc = Math.min(remainingPreview, owed);
    remainingPreview -= alloc;
    return { ...o, previewAlloc: alloc / 100 };
  });
  const previewAdvance = Math.max(0, remainingPreview) / 100;

  const activeMembers = (members || []).filter(
    (m) =>
      m.status === 'Active' &&
      (!memberSearch.trim() ||
        m.fullName.toLowerCase().includes(memberSearch.toLowerCase()) ||
        m.memberNumber.toLowerCase().includes(memberSearch.toLowerCase()))
  );

  async function handleRecordPayment(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/payments', {
        method: 'POST',
        body: JSON.stringify({
          ...newPay,
          memberId: Number(newPay.memberId),
          idempotencyKey: `PAY-${newPay.memberId}-${Date.now()}`,
        }),
      });
      notify(`Payment ${res.payment.transaction_ref} recorded! Advance Credit: ${formatGhc(res.advanceCredit)}`);
      setNewPay({ ...newPay, amount: '', externalReference: '', notes: '' });
      loadPayments();
      onRefreshDashboard();
      if (newPay.memberId) {
        apiFetch(`/members/${newPay.memberId}`).then((d) =>
          setMemberObligations((d.obligations || []).filter((o) => Number(o.remaining) > 0))
        );
      }
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleReversePayment(paymentId) {
    const reason = window.prompt('Enter reason for reversing this payment:');
    if (!reason) return;
    try {
      await apiFetch(`/payments/${paymentId}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) });
      notify('Payment reversed cleanly.');
      setSelectedPayment(null);
      loadPayments();
      onRefreshDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      <div className="card">
        <h3 style={{ marginTop: 0 }}>Record Manual Payment</h3>
        <form onSubmit={handleRecordPayment} className="form-grid">
          <div className="field">
            <label>Search Member (Name or ID)</label>
            <input
              placeholder="Type name or TAW-..."
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Select Active Member *</label>
            <select value={newPay.memberId} onChange={(e) => setNewPay({ ...newPay, memberId: e.target.value })} required>
              <option value="">Select Member ({activeMembers.length})...</option>
              {activeMembers.map((m) => (
                <option key={m.id} value={m.id}>{m.memberNumber} — {m.fullName}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Category</label>
            <select value={newPay.category} onChange={(e) => setNewPay({ ...newPay, category: e.target.value })}>
              <option value="general">General (Auto-Allocate)</option>
              <option value="welfare_due">Welfare Due</option>
              <option value="program_levy">Program Levy</option>
            </select>
          </div>
          <div className="field"><label>Amount (GH₵) *</label><input type="number" step="0.01" value={newPay.amount} onChange={(e) => setNewPay({ ...newPay, amount: e.target.value })} required /></div>
          <div className="field"><label>Date *</label><input type="date" value={newPay.paymentDate} onChange={(e) => setNewPay({ ...newPay, paymentDate: e.target.value })} required /></div>
          <div className="field">
            <label>Method</label>
            <select value={newPay.paymentMethod} onChange={(e) => setNewPay({ ...newPay, paymentMethod: e.target.value })}>
              <option>Mobile Money</option><option>Cash</option><option>Bank Transfer</option><option>Other</option>
            </select>
          </div>
          <div className="field"><label>Transaction Reference</label><input placeholder="e.g. MOMO-9921" value={newPay.externalReference} onChange={(e) => setNewPay({ ...newPay, externalReference: e.target.value })} /></div>
          <div className="field"><label>Notes</label><input value={newPay.notes} onChange={(e) => setNewPay({ ...newPay, notes: e.target.value })} /></div>
          <div className="field" style={{ justifyContent: 'flex-end' }}><button className="btn btn-primary">Record Payment</button></div>
        </form>

        {newPay.memberId && (
          <div style={{ marginTop: '1rem', padding: '0.85rem', background: '#f8fafc', borderRadius: 8, border: '1px solid #e2e8f0', fontSize: '0.84rem' }}>
            <strong>Allocation Preview:</strong>
            {filteredObs.length === 0 ? (
              <div style={{ color: '#64748b', marginTop: 4 }}>No unpaid obligations in this category. Full amount ({formatGhc(newPay.amount || 0)}) will be stored as <strong>Advance Credit</strong>.</div>
            ) : (
              <ul style={{ margin: '0.4rem 0 0', paddingLeft: '1.2rem' }}>
                {previewAllocations.map((o) => (
                  <li key={o.id}>
                    <strong>{o.title}</strong> (Owed: {formatGhc(o.remaining)}) → Will allocate: <strong style={{ color: '#0f5132' }}>{formatGhc(o.previewAlloc)}</strong>
                  </li>
                ))}
                {previewAdvance > 0 && (
                  <li style={{ color: '#0369a1' }}>Remaining surplus → <strong>Advance Credit: {formatGhc(previewAdvance)}</strong></li>
                )}
              </ul>
            )}
          </div>
        )}
      </div>

      {selectedPayment && (
        <div className="card" style={{ borderColor: 'var(--primary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ marginTop: 0 }}>Payment Details: <code>{selectedPayment.payment.transaction_ref}</code></h3>
            <button className="btn btn-outline" onClick={() => setSelectedPayment(null)}>Close</button>
          </div>
          <div className="form-grid" style={{ fontSize: '0.86rem', marginBottom: '0.75rem' }}>
            <div><strong>Member:</strong> {selectedPayment.payment.member_number} — {selectedPayment.payment.full_name}</div>
            <div><strong>Amount:</strong> {formatGhc(selectedPayment.payment.amount)}</div>
            <div><strong>Method:</strong> {selectedPayment.payment.payment_method}</div>
            <div><strong>Recorded By:</strong> {selectedPayment.payment.recorded_by_name || 'System'}</div>
          </div>
          <strong>Allocations:</strong>
          {selectedPayment.allocations.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: '#64748b' }}>Stored as Advance Credit: {formatGhc(selectedPayment.advanceCredit)}</p>
          ) : (
            <ul style={{ fontSize: '0.84rem' }}>
              {selectedPayment.allocations.map((a, i) => (
                <li key={i}>{a.title}: <strong>{formatGhc(a.allocated)}</strong></li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="card">
        <h3 style={{ marginTop: 0 }}>Recent Payments</h3>
        <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.85rem', flexWrap: 'wrap' }}>
          <input placeholder="Search member, ID, or ref..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ padding: '0.45rem', borderRadius: 8, border: '1px solid #cbd5e1', minWidth: 210 }} />
          <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: 8, border: '1px solid #cbd5e1' }}>
            <option value="">All Categories</option>
            <option value="general">General</option>
            <option value="welfare_due">Welfare Due</option>
            <option value="program_levy">Program Levy</option>
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: 8, border: '1px solid #cbd5e1' }}>
            <option value="">All Statuses</option>
            <option value="Completed">Completed</option>
            <option value="Reversed">Reversed</option>
          </select>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Ref</th><th>Member</th><th>Method</th><th>Amount</th><th>Recorded By</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td>{p.payment_date?.slice(0, 10)}</td>
                  <td><code>{p.transaction_ref}</code></td>
                  <td>{p.member_number} — {p.full_name}</td>
                  <td>{p.payment_method}</td>
                  <td><strong>{formatGhc(p.amount)}</strong></td>
                  <td>{p.recorded_by_name || 'System'}</td>
                  <td>{p.is_reversed ? <span className="badge badge-overdue">Reversed</span> : <span className="badge badge-paid">Completed</span>}</td>
                  <td style={{ display: 'flex', gap: '0.35rem' }}>
                    <button className="btn btn-outline" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', minHeight: 30 }} onClick={() => apiFetch(`/payments/${p.id}`).then(setSelectedPayment)}>Details</button>
                    {!p.is_reversed && <button className="btn btn-danger" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', minHeight: 30 }} onClick={() => handleReversePayment(p.id)}>Reverse</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
