import { useEffect, useState } from 'react';
import { apiFetch, formatGhc } from '../api';
import {
  LayoutDashboard, Users, Coins, CreditCard, MessageSquare, ShieldCheck, FileBarChart, LogOut, Download
} from 'lucide-react';

function statusBadge(status) {
  const map = {
    Paid: 'badge-paid',
    'Paid Ahead': 'badge-ahead',
    'Partially Paid': 'badge-partial',
    Unpaid: 'badge-unpaid',
    Overdue: 'badge-overdue',
  };
  return <span className={`badge ${map[status] || 'badge-unpaid'}`}>{status}</span>;
}

export default function ExecutivePortal({ user, onLogout }) {
  const [tab, setTab] = useState('dashboard');
  const [duesSubTab, setDuesSubTab] = useState('dues'); // 'dues' | 'levies'
  const [summary, setSummary] = useState(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedMember, setSelectedMember] = useState(null);
  const [memberSubTab, setMemberSubTab] = useState('profile');
  const [editingMember, setEditingMember] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [selectedContribution, setSelectedContribution] = useState(null);
  const [contribFilter, setContribFilter] = useState('');
  const [flash, setFlash] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [staffList, setStaffList] = useState([]);

  // Dues & Levies
  const [dues, setDues] = useState([]);
  const [levies, setLevies] = useState([]);
  const [levyPreview, setLevyPreview] = useState(null);

  // Payments, SMS, Audit, Reports
  const [payments, setPayments] = useState([]);
  const [smsLogs, setSmsLogs] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [reportSummary, setReportSummary] = useState(null);

  // Forms
  const [newMember, setNewMember] = useState({
    fullName: '', phoneNumber: '', platform: 'WhatsApp', fathersName: '', mothersName: '', spousesName: '', pin: '1234',
    children: [{ childName: '', childAge: '' }],
  });
  const [newDue, setNewDue] = useState({ title: '', amount: '50', frequency: 'Monthly', paymentDeadline: '2026-12-31', description: '' });
  const [newLevy, setNewLevy] = useState({ programName: '', totalCost: '10000', memberCount: '', paymentDeadline: '2027-01-31', description: '', paymentInstructions: '' });
  const [newPay, setNewPay] = useState({ memberId: '', category: 'general', amount: '', paymentDate: new Date().toISOString().slice(0, 10), paymentMethod: 'Mobile Money', externalReference: '', notes: '' });
  const [smsForm, setSmsForm] = useState({ notificationType: 'Member payment reminder', message: 'Hello [Member Name], please remember to clear your Transformation Ashanti Welfare dues. Thank you — Transformation Ashanti Welfare.' });
  const [annForm, setAnnForm] = useState({ title: '', message: '', category: 'General' });

  async function loadDashboard() {
    const data = await apiFetch('/reports/executive-summary');
    setSummary(data);
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  useEffect(() => {
    if (tab === 'dues') {
      apiFetch('/dues').then((d) => setDues(d.dues));
      apiFetch('/levies').then((d) => setLevies(d.levies));
    } else if (tab === 'payments') {
      apiFetch('/payments').then((d) => setPayments(d.payments));
    } else if (tab === 'sms') {
      apiFetch('/sms/logs').then((d) => setSmsLogs(d.logs));
    } else if (tab === 'audit') {
      apiFetch('/audit-logs').then((d) => setAuditLogs(d.logs));
    } else if (tab === 'reports') {
      apiFetch('/reports/summary').then(setReportSummary);
    } else if (tab === 'executives' && user.role === 'Super Admin') {
      apiFetch('/auth/staff').then((d) => setStaffList(d.staff));
    }
  }, [tab]);

  function notify(msg) {
    setErrorMsg('');
    setFlash(msg);
    setTimeout(() => setFlash(''), 5000);
  }

  function notifyError(msg) {
    setFlash('');
    setErrorMsg(msg);
    setTimeout(() => setErrorMsg(''), 6000);
  }

  async function handleRegisterMember(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/members', { method: 'POST', body: JSON.stringify(newMember) });
      notify(`Registered ${res.member.full_name} (${res.member.member_number})`);
      setNewMember({ fullName: '', phoneNumber: '', platform: 'WhatsApp', fathersName: '', mothersName: '', spousesName: '', pin: '1234', children: [{ childName: '', childAge: '' }] });
      loadDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleCreateDue(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/dues', { method: 'POST', body: JSON.stringify(newDue) });
      notify(`Created welfare due "${res.due.title}" for ${res.assignedCount} members`);
      setNewDue({ ...newDue, title: '' });
      apiFetch('/dues').then((d) => setDues(d.dues));
      loadDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handlePreviewLevy() {
    try {
      const count = newLevy.memberCount ? parseInt(newLevy.memberCount, 10) : (summary?.cards?.totalActiveMembers || 1);
      const res = await apiFetch('/levies/preview', {
        method: 'POST',
        body: JSON.stringify({ totalCost: newLevy.totalCost, memberCount: count }),
      });
      setLevyPreview(res);
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleCreateLevy(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/levies', { method: 'POST', body: JSON.stringify(newLevy) });
      notify(`Published program levy "${res.levy.program_name}" for ${res.assignedCount} members`);
      setLevyPreview(null);
      setNewLevy({ ...newLevy, programName: '' });
      apiFetch('/levies').then((d) => setLevies(d.levies));
      loadDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleRecordPayment(e) {
    e.preventDefault();
    const res = await apiFetch('/payments', {
      method: 'POST',
      body: JSON.stringify({ ...newPay, memberId: Number(newPay.memberId) }),
    });
    notify(`Payment ${res.payment.transaction_ref} recorded! Advance Credit: ${formatGhc(res.advanceCredit)}`);
    setNewPay({ ...newPay, amount: '', externalReference: '', notes: '' });
    apiFetch('/payments').then((d) => setPayments(d.payments));
    loadDashboard();
  }

  async function handleReversePayment(paymentId) {
    const reason = window.prompt('Enter reason for reversing this payment:');
    if (!reason) return;
    await apiFetch(`/payments/${paymentId}/reverse`, { method: 'POST', body: JSON.stringify({ reason }) });
    notify('Payment reversed cleanly.');
    apiFetch('/payments').then((d) => setPayments(d.payments));
    loadDashboard();
  }

  async function handleSendSms(e) {
    e.preventDefault();
    const res = await apiFetch('/sms/send', { method: 'POST', body: JSON.stringify(smsForm) });
    notify(`Simulated SMS sent to ${res.sentCount} active members (Sender: ${res.senderId})`);
    apiFetch('/sms/logs').then((d) => setSmsLogs(d.logs));
  }

  async function handleDownloadCsv() {
    const res = await apiFetch('/reports/export-csv', { raw: true });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'taw-member-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleApproveMember(memberId) {
    try {
      await apiFetch(`/members/${memberId}/approve`, { method: 'POST' });
      notify('Member approved and activated!');
      loadDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleRejectMember(memberId) {
    const reason = window.prompt('Reason for rejecting this registration:') || 'Rejected by executive';
    try {
      await apiFetch(`/members/${memberId}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });
      notify('Registration rejected.');
      loadDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleUpdatePosition(staffId, position) {
    try {
      await apiFetch(`/auth/staff/${staffId}/position`, { method: 'PATCH', body: JSON.stringify({ position }) });
      notify('Executive position updated!');
      apiFetch('/auth/staff').then((d) => setStaffList(d.staff));
    } catch (err) {
      notifyError(err.message);
    }
  }

  const pendingMembers = (summary?.members || []).filter((m) => m.status === 'Pending Approval');

  const filteredMembers = (summary?.members || []).filter((m) => {
    const q = search.toLowerCase();
    const matchesSearch = !q || m.memberNumber.toLowerCase().includes(q) || m.fullName.toLowerCase().includes(q) || m.phoneNumber.includes(q);
    const matchesStatus = !statusFilter || m.paymentStatus === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <img src="/logo.jpg" alt="Logo" style={{ width: 38, height: 38, borderRadius: '50%', objectFit: 'cover', border: '1.5px solid #fbbf24' }} />
          <div>
            <h2>TAW Executive</h2>
            <p>{user.fullName}</p>
            <p style={{ color: '#fbbf24', fontWeight: 600 }}>{user.position || user.role}</p>
          </div>
        </div>
        <button className={`nav-btn ${tab === 'dashboard' ? 'active' : ''}`} onClick={() => setTab('dashboard')}><LayoutDashboard size={17} /> Dashboard</button>
        <button className={`nav-btn ${tab === 'pending' ? 'active' : ''}`} onClick={() => setTab('pending')}>
          <Users size={17} /> Pending Approvals {pendingMembers.length > 0 && <span className="badge badge-partial" style={{ marginLeft: 'auto' }}>{pendingMembers.length}</span>}
        </button>
        <button className={`nav-btn ${tab === 'members' ? 'active' : ''}`} onClick={() => setTab('members')}><Users size={17} /> Members</button>
        <button className={`nav-btn ${tab === 'dues' ? 'active' : ''}`} onClick={() => setTab('dues')}><Coins size={17} /> Dues &amp; Levies</button>
        <button className={`nav-btn ${tab === 'payments' ? 'active' : ''}`} onClick={() => setTab('payments')}><CreditCard size={17} /> Payments</button>
        <button className={`nav-btn ${tab === 'sms' ? 'active' : ''}`} onClick={() => setTab('sms')}><MessageSquare size={17} /> SMS Center</button>
        <button className={`nav-btn ${tab === 'announcements' ? 'active' : ''}`} onClick={() => setTab('announcements')}><MessageSquare size={17} /> Announcements</button>
        <button className={`nav-btn ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}><ShieldCheck size={17} /> Audit Trail</button>
        <button className={`nav-btn ${tab === 'reports' ? 'active' : ''}`} onClick={() => setTab('reports')}><FileBarChart size={17} /> Reports</button>
        {user.role === 'Super Admin' && (
          <button className={`nav-btn ${tab === 'executives' ? 'active' : ''}`} onClick={() => setTab('executives')}><Users size={17} /> Executives</button>
        )}
        <div style={{ marginTop: 'auto' }}>
          <button className="nav-btn" onClick={onLogout}><LogOut size={17} /> Sign Out</button>
        </div>
      </aside>

      <main className="main-content">
        <div className="topbar">
          <h1 style={{ margin: 0, fontSize: '1.35rem' }}>TRANSFORMATION 108 FOUNDATION</h1>
          {flash && <div style={{ background: '#dcfce7', color: '#166534', padding: '0.5rem 1rem', borderRadius: 8, fontWeight: 600 }}>{flash}</div>}
          {errorMsg && <div style={{ background: '#fee2e2', color: '#991b1b', padding: '0.5rem 1rem', borderRadius: 8, fontWeight: 600 }}>{errorMsg}</div>}
        </div>

        {tab === 'dashboard' && summary && (
          <>
            <div className="card-grid">
              <div className="card"><div className="card-label">Active Members</div><div className="card-value">{summary.cards.totalActiveMembers}</div></div>
              <div className="card" style={{ cursor: 'pointer' }} onClick={() => setTab('pending')}><div className="card-label">Pending Approvals</div><div className="card-value" style={{ color: summary.cards.pendingApprovalsCount > 0 ? '#d97706' : 'inherit' }}>{summary.cards.pendingApprovalsCount || 0}</div></div>
              <div className="card"><div className="card-label">Expected Contributions</div><div className="card-value">{formatGhc(summary.cards.totalExpected)}</div></div>
              <div className="card"><div className="card-label">Total Collected</div><div className="card-value" style={{ color: 'var(--success)' }}>{formatGhc(summary.cards.totalCollected)}</div></div>
              <div className="card"><div className="card-label">Outstanding</div><div className="card-value" style={{ color: 'var(--danger)' }}>{formatGhc(summary.cards.totalOutstanding)}</div></div>
              <div className="card"><div className="card-label">Advance Credits</div><div className="card-value" style={{ color: 'var(--info)' }}>{formatGhc(summary.cards.totalAdvanceCredits)}</div></div>
              <div className="card"><div className="card-label">Paid / Overdue</div><div className="card-value">{summary.cards.paidMembersCount} / {summary.cards.overdueMembersCount}</div></div>
            </div>

            <div className="card">
              <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
                <input placeholder="Search member #, name, phone..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ padding: '0.5rem', borderRadius: 8, border: '1px solid #cbd5e1', minWidth: 240 }} />
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ padding: '0.5rem', borderRadius: 8, border: '1px solid #cbd5e1' }}>
                  <option value="">All Statuses</option>
                  <option value="Paid">Paid</option>
                  <option value="Paid Ahead">Paid Ahead</option>
                  <option value="Partially Paid">Partially Paid</option>
                  <option value="Unpaid">Unpaid</option>
                  <option value="Overdue">Overdue</option>
                </select>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Member #</th><th>Full Name</th><th>Phone</th><th>Expected</th><th>Paid</th><th>Outstanding</th><th>Status</th><th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMembers.map((m) => (
                      <tr key={m.id}>
                        <td><code>{m.memberNumber}</code></td>
                        <td><strong>{m.fullName}</strong></td>
                        <td>{m.phoneNumber}</td>
                        <td>{formatGhc(m.expected)}</td>
                        <td>{formatGhc(m.paid)}</td>
                        <td>{formatGhc(m.outstanding)}</td>
                        <td>{statusBadge(m.paymentStatus)}</td>
                        <td style={{ display: 'flex', gap: '0.35rem' }}>
                          {m.status === 'Pending Approval' && (
                            <button className="btn btn-primary" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem' }} onClick={() => handleApproveMember(m.id)}>
                              Approve
                            </button>
                          )}
                          <button className="btn btn-outline" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem' }} onClick={() => apiFetch(`/members/${m.id}`).then(setSelectedMember)}>
                            View History
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {selectedMember && (
              <div className="card" style={{ marginTop: '1rem', borderColor: 'var(--primary)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ marginTop: 0 }}>{selectedMember.member.full_name} ({selectedMember.member.member_number})</h3>
                  <button className="btn btn-outline" onClick={() => setSelectedMember(null)}>Close</button>
                </div>
                <div className="form-grid" style={{ fontSize: '0.85rem', marginBottom: '0.75rem', padding: '0.65rem', background: '#f8fafc', borderRadius: 8 }}>
                  <div><strong>Status:</strong> {selectedMember.member.status}</div>
                  <div><strong>Phone:</strong> {selectedMember.member.phone_number}</div>
                  <div><strong>Platform:</strong> {selectedMember.member.platform}</div>
                  <div><strong>Father:</strong> {selectedMember.member.fathers_name || '—'}</div>
                  <div><strong>Mother:</strong> {selectedMember.member.mothers_name || '—'}</div>
                  <div><strong>Spouse:</strong> {selectedMember.member.spouses_name || '—'}</div>
                </div>
                {selectedMember.member.children?.length > 0 && (
                  <p style={{ fontSize: '0.84rem' }}>
                    <strong>Children:</strong> {selectedMember.member.children.map((c) => `${c.child_name} (${c.child_age ?? 'N/A'})`).join(', ')}
                  </p>
                )}
                <p style={{ fontSize: '0.88rem' }}>
                  Assigned: <strong>{formatGhc(selectedMember.summary.totalDue)}</strong> | Paid: <strong>{formatGhc(selectedMember.summary.totalPaid)}</strong> | Outstanding: <strong>{formatGhc(selectedMember.summary.outstanding)}</strong> | Advance Credit: <strong>{formatGhc(selectedMember.summary.advanceCredit)}</strong>
                </p>
                <h4>Payment History</h4>
                {selectedMember.payments.length === 0 ? (
                  <p style={{ color: '#64748b', fontSize: '0.85rem' }}>No payments recorded yet.</p>
                ) : (
                  <table>
                    <thead><tr><th>Date</th><th>Reference</th><th>Method</th><th>Notes</th><th>Amount</th><th>Status</th></tr></thead>
                    <tbody>
                      {selectedMember.payments.map((p) => (
                        <tr key={p.id}><td>{p.payment_date?.slice(0, 10)}</td><td><code>{p.transaction_ref}</code></td><td>{p.payment_method}</td><td>{p.notes || '—'}</td><td>{formatGhc(p.amount)}</td><td>{p.is_reversed ? 'Reversed' : 'Completed'}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'pending' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Pending Member Approvals ({pendingMembers.length})</h3>
            {pendingMembers.length === 0 ? (
              <p style={{ color: '#64748b' }}>No pending registrations at this time.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Member #</th><th>Full Name</th><th>Phone</th><th>Action</th></tr></thead>
                  <tbody>
                    {pendingMembers.map((m) => (
                      <tr key={m.id}>
                        <td><code>{m.memberNumber}</code></td>
                        <td><strong>{m.fullName}</strong></td>
                        <td>{m.phoneNumber}</td>
                        <td style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <button className="btn btn-outline" style={{ padding: '0.3rem 0.7rem', fontSize: '0.8rem' }} onClick={() => apiFetch(`/members/${m.id}`).then(setSelectedMember)}>View Details</button>
                          <button className="btn btn-primary" style={{ padding: '0.3rem 0.7rem', fontSize: '0.8rem' }} onClick={() => handleApproveMember(m.id)}>Approve</button>
                          <button className="btn btn-danger" style={{ padding: '0.3rem 0.7rem', fontSize: '0.8rem' }} onClick={() => handleRejectMember(m.id)}>Reject</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'members' && (
          <div style={{ display: 'grid', gap: '1.25rem' }}>
            {pendingMembers.length > 0 && (
              <div className="card" style={{ borderColor: '#f59e0b', background: '#fffbeb' }}>
                <h3 style={{ marginTop: 0, color: '#92400e' }}>Pending Member Approvals ({pendingMembers.length})</h3>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Member #</th><th>Full Name</th><th>Phone</th><th>Action</th></tr></thead>
                    <tbody>
                      {pendingMembers.map((m) => (
                        <tr key={m.id}>
                          <td><code>{m.memberNumber}</code></td>
                          <td><strong>{m.fullName}</strong></td>
                          <td>{m.phoneNumber}</td>
                          <td style={{ display: 'flex', gap: '0.4rem' }}>
                            <button className="btn btn-primary" style={{ padding: '0.3rem 0.7rem', fontSize: '0.8rem' }} onClick={() => handleApproveMember(m.id)}>Approve</button>
                            <button className="btn btn-danger" style={{ padding: '0.3rem 0.7rem', fontSize: '0.8rem' }} onClick={() => handleRejectMember(m.id)}>Reject</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Register New Member</h3>
            <form onSubmit={handleRegisterMember} className="form-grid">
              <div className="field"><label>Full Name *</label><input value={newMember.fullName} onChange={(e) => setNewMember({ ...newMember, fullName: e.target.value })} required /></div>
              <div className="field"><label>Phone Number *</label><input value={newMember.phoneNumber} onChange={(e) => setNewMember({ ...newMember, phoneNumber: e.target.value })} required /></div>
              <div className="field"><label>Platform</label><input value={newMember.platform} onChange={(e) => setNewMember({ ...newMember, platform: e.target.value })} /></div>
              <div className="field"><label>Father&apos;s Name</label><input value={newMember.fathersName} onChange={(e) => setNewMember({ ...newMember, fathersName: e.target.value })} /></div>
              <div className="field"><label>Mother&apos;s Name</label><input value={newMember.mothersName} onChange={(e) => setNewMember({ ...newMember, mothersName: e.target.value })} /></div>
              <div className="field"><label>Spouse&apos;s Name</label><input value={newMember.spousesName} onChange={(e) => setNewMember({ ...newMember, spousesName: e.target.value })} /></div>
              {newMember.children.map((child, idx) => (
                <div key={idx} style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-end' }}>
                  <div className="field" style={{ flex: 2 }}>
                    <label>Child {idx + 1} Name</label>
                    <input value={child.childName} onChange={(e) => {
                      const next = [...newMember.children];
                      next[idx] = { ...next[idx], childName: e.target.value };
                      setNewMember({ ...newMember, children: next });
                    }} />
                  </div>
                  <div className="field" style={{ flex: 1 }}>
                    <label>Age</label>
                    <input type="number" value={child.childAge} onChange={(e) => {
                      const next = [...newMember.children];
                      next[idx] = { ...next[idx], childAge: e.target.value };
                      setNewMember({ ...newMember, children: next });
                    }} />
                  </div>
                </div>
              ))}
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-outline" onClick={() => setNewMember({ ...newMember, children: [...newMember.children, { childName: '', childAge: '' }] })}>
                  + Add Another Child
                </button>
              </div>
              <div className="field" style={{ justifyContent: 'flex-end' }}><button className="btn btn-primary">Register Member</button></div>
            </form>
            </div>
          </div>
        )}

        {tab === 'dues' && (
          <div style={{ display: 'grid', gap: '1.25rem' }}>
            <div className="tabs" style={{ maxWidth: 360, marginBottom: 0 }}>
              <button
                type="button"
                className={`tab-btn ${duesSubTab === 'dues' ? 'active' : ''}`}
                onClick={() => setDuesSubTab('dues')}
              >
                Welfare Dues (Fixed)
              </button>
              <button
                type="button"
                className={`tab-btn ${duesSubTab === 'levies' ? 'active' : ''}`}
                onClick={() => setDuesSubTab('levies')}
              >
                Program Levies (Shared Cost)
              </button>
            </div>

            {duesSubTab === 'dues' && (
              <>
                <div className="card">
                  <h3 style={{ marginTop: 0 }}>Create Welfare Due (Fixed Amount per Member)</h3>
                  <form onSubmit={handleCreateDue} className="form-grid">
                    <div className="field"><label>Title</label><input value={newDue.title} onChange={(e) => setNewDue({ ...newDue, title: e.target.value })} placeholder="e.g. Jan 2027 Welfare Dues" required /></div>
                    <div className="field"><label>Amount (GH₵)</label><input type="number" step="0.01" value={newDue.amount} onChange={(e) => setNewDue({ ...newDue, amount: e.target.value })} required /></div>
                    <div className="field"><label>Deadline</label><input type="date" value={newDue.paymentDeadline} onChange={(e) => setNewDue({ ...newDue, paymentDeadline: e.target.value })} required /></div>
                    <div className="field" style={{ justifyContent: 'flex-end' }}><button className="btn btn-primary">Assign Welfare Due</button></div>
                  </form>
                </div>

                <div className="card">
                  <h3 style={{ marginTop: 0 }}>Active Welfare Dues ({dues.length})</h3>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Title</th><th>Amount</th><th>Deadline</th><th>Assigned</th><th>Collected</th></tr></thead>
                      <tbody>
                        {dues.map((d) => (
                          <tr key={d.id} style={{ cursor: 'pointer' }} onClick={() => apiFetch(`/dues/${d.id}`).then((res) => setSelectedContribution({ ...res, kind: 'dues' }))}>
                        <td><strong>{d.title}</strong></td><td>{formatGhc(d.amount)}</td><td>{d.payment_deadline?.slice(0, 10)}</td><td>{d.assigned_count}</td><td>{formatGhc(d.totalCollected)}</td>
                      </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {duesSubTab === 'levies' && (
              <>
                <div className="card">
                  <h3 style={{ marginTop: 0 }}>Create Program Levy (Total Cost Split Across Members)</h3>
                  <form onSubmit={handleCreateLevy} className="form-grid">
                    <div className="field"><label>Program Name *</label><input value={newLevy.programName} onChange={(e) => setNewLevy({ ...newLevy, programName: e.target.value })} placeholder="e.g. Annual Welfare Convention" required /></div>
                    <div className="field"><label>Total Program Cost (GH₵)</label><input type="number" step="0.01" value={newLevy.totalCost} onChange={(e) => setNewLevy({ ...newLevy, totalCost: e.target.value })} required /></div>
                    <div className="field"><label>Applicable Members (Preview)</label><input type="number" placeholder={`All Active (${summary?.cards?.totalActiveMembers || 0})`} value={newLevy.memberCount} onChange={(e) => setNewLevy({ ...newLevy, memberCount: e.target.value })} /></div>
                    <div className="field"><label>Deadline</label><input type="date" value={newLevy.paymentDeadline} onChange={(e) => setNewLevy({ ...newLevy, paymentDeadline: e.target.value })} required /></div>
                    <div className="field"><label>Description</label><input value={newLevy.description} onChange={(e) => setNewLevy({ ...newLevy, description: e.target.value })} placeholder="Optional description" /></div>
                    <div className="field" style={{ justifyContent: 'flex-end', flexDirection: 'row', gap: '0.5rem', alignItems: 'flex-end' }}>
                      <button type="button" className="btn btn-outline" onClick={handlePreviewLevy}>Preview Split</button>
                      <button className="btn btn-primary">Publish Levy</button>
                    </div>
                  </form>
                  {levyPreview && (
                    <div style={{ marginTop: '0.75rem', padding: '0.75rem', background: '#f0fdf4', borderRadius: 8, fontSize: '0.85rem' }}>
                      <strong>Calculation Preview:</strong> {formatGhc(levyPreview.totalCost)} ÷ {levyPreview.memberCount} active members = <strong>{formatGhc(levyPreview.baseShare)}</strong> per member
                      {levyPreview.membersWithExtraPesewa > 0 && ` (${levyPreview.membersWithExtraPesewa} members pay +GH₵0.01 so total equals ${formatGhc(levyPreview.totalCost)} exactly)`}.
                    </div>
                  )}
                </div>

                <div className="card">
                  <h3 style={{ marginTop: 0 }}>Published Program Levies ({levies.length})</h3>
                  <div className="table-wrap">
                    <table>
                      <thead><tr><th>Program</th><th>Total Cost</th><th>Per Member</th><th>Deadline</th><th>Collected</th></tr></thead>
                      <tbody>
                        {levies.map((l) => (
                          <tr key={l.id} style={{ cursor: 'pointer' }} onClick={() => apiFetch(`/levies/${l.id}`).then((res) => setSelectedContribution({ ...res, kind: 'levies' }))}>
                        <td><strong>{l.program_name}</strong></td><td>{formatGhc(l.totalCost)}</td><td>{formatGhc(l.baseShare)}</td><td>{l.payment_deadline?.slice(0, 10)}</td><td>{formatGhc(l.totalCollected)}</td>
                      </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {selectedContribution && (
              <div className="card" style={{ borderColor: 'var(--primary)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                  <div>
                    <h3 style={{ margin: 0 }}>{selectedContribution.contribution.title}</h3>
                    <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
                      {selectedContribution.contribution.category} • Deadline: {selectedContribution.contribution.payment_deadline?.slice(0, 10)} • Status: {selectedContribution.contribution.status || 'Active'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button className="btn btn-outline" onClick={async () => {
                      const nextDate = window.prompt('New deadline (YYYY-MM-DD):', selectedContribution.contribution.payment_deadline?.slice(0, 10));
                      if (!nextDate) return;
                      await apiFetch(`/${selectedContribution.kind}/${selectedContribution.contribution.id}`, { method: 'PATCH', body: JSON.stringify({ paymentDeadline: nextDate }) });
                      notify('Deadline extended!');
                      apiFetch(`/${selectedContribution.kind}/${selectedContribution.contribution.id}`).then((res) => setSelectedContribution({ ...res, kind: selectedContribution.kind }));
                    }}>Extend Deadline</button>
                    <button className="btn btn-outline" onClick={async () => {
                      await apiFetch(`/${selectedContribution.kind}/${selectedContribution.contribution.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'Closed' }) });
                      notify('Contribution closed.');
                      setSelectedContribution(null);
                    }}>Close</button>
                    <button className="btn btn-outline" onClick={() => setSelectedContribution(null)}>← Back</button>
                  </div>
                </div>
                <div className="card-grid" style={{ marginTop: '1rem' }}>
                  <div className="card"><div className="card-label">Expected</div><div className="card-value">{formatGhc(selectedContribution.contribution.totalExpected)}</div></div>
                  <div className="card"><div className="card-label">Collected ({selectedContribution.contribution.percentage}%)</div><div className="card-value" style={{ color: 'var(--success)' }}>{formatGhc(selectedContribution.contribution.totalCollected)}</div></div>
                  <div className="card"><div className="card-label">Outstanding</div><div className="card-value" style={{ color: 'var(--danger)' }}>{formatGhc(selectedContribution.contribution.outstanding)}</div></div>
                </div>
                <div style={{ marginBottom: '0.75rem' }}>
                  <select value={contribFilter} onChange={(e) => setContribFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: 8, border: '1px solid #cbd5e1' }}>
                    <option value="">All Members ({selectedContribution.members.length})</option>
                    <option value="Paid">Paid</option>
                    <option value="Paid Ahead">Paid Ahead</option>
                    <option value="Partially Paid">Partially Paid</option>
                    <option value="Unpaid">Unpaid</option>
                    <option value="Overdue">Overdue</option>
                  </select>
                </div>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Member ID</th><th>Name</th><th>Expected</th><th>Paid</th><th>Outstanding</th><th>Status</th></tr></thead>
                    <tbody>
                      {selectedContribution.members.filter((m) => !contribFilter || m.status === contribFilter).map((m) => (
                        <tr key={m.memberId}>
                          <td><code>{m.memberNumber}</code></td>
                          <td><strong>{m.fullName}</strong></td>
                          <td>{formatGhc(m.expected)}</td>
                          <td>{formatGhc(m.paid)}</td>
                          <td>{formatGhc(m.outstanding)}</td>
                          <td>{statusBadge(m.status)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'payments' && (
          <div style={{ display: 'grid', gap: '1.25rem' }}>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Record Manual Payment</h3>
              <form onSubmit={handleRecordPayment} className="form-grid">
                <div className="field">
                  <label>Member *</label>
                  <select value={newPay.memberId} onChange={(e) => setNewPay({ ...newPay, memberId: e.target.value })} required>
                    <option value="">Select Member...</option>
                    {(summary?.members || []).map((m) => (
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
                <div className="field"><label>Notes</label><input value={newPay.notes} onChange={(e) => setNewPay({ ...newPay, notes: e.target.value })} /></div>
                <div className="field" style={{ justifyContent: 'flex-end' }}><button className="btn btn-primary">Record Payment</button></div>
              </form>
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>Recent Payments</h3>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Ref</th><th>Member</th><th>Method</th><th>Amount</th><th>Status</th><th>Action</th></tr></thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td>{p.payment_date?.slice(0, 10)}</td>
                        <td><code>{p.transaction_ref}</code></td>
                        <td>{p.member_number} — {p.full_name}</td>
                        <td>{p.payment_method}</td>
                        <td>{formatGhc(p.amount)}</td>
                        <td>{p.is_reversed ? <span className="badge badge-overdue">Reversed</span> : <span className="badge badge-paid">Completed</span>}</td>
                        <td>{!p.is_reversed && <button className="btn btn-danger" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem' }} onClick={() => handleReversePayment(p.id)}>Reverse</button>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'announcements' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Publish Member Announcement</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await apiFetch('/announcements', { method: 'POST', body: JSON.stringify(annForm) });
                  notify(`Announcement "${annForm.title}" published to Member Portal!`);
                  setAnnForm({ title: '', message: '', category: 'General' });
                } catch (err) {
                  notifyError(err.message);
                }
              }}
              className="form-grid"
            >
              <div className="field"><label>Title *</label><input value={annForm.title} onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })} placeholder="e.g. Welfare Meeting — 28 Dec" required /></div>
              <div className="field">
                <label>Category</label>
                <select value={annForm.category} onChange={(e) => setAnnForm({ ...annForm, category: e.target.value })}>
                  <option>General</option><option>Meeting</option><option>Reminder</option><option>Levy</option>
                </select>
              </div>
              <div className="field"><label>Message *</label><input value={annForm.message} onChange={(e) => setAnnForm({ ...annForm, message: e.target.value })} placeholder="Short announcement message..." required /></div>
              <div className="field" style={{ justifyContent: 'flex-end' }}><button className="btn btn-primary">Publish Announcement</button></div>
            </form>
          </div>
        )}

        {tab === 'sms' && (
          <div style={{ display: 'grid', gap: '1.25rem' }}>
            <div className="card">
              <h3 style={{ marginTop: 0 }}>Simulate SMS Broadcast (Sender ID: TAWELFARE)</h3>
              <form onSubmit={handleSendSms} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div className="field">
                  <label>Notification Type</label>
                  <select value={smsForm.notificationType} onChange={(e) => setSmsForm({ ...smsForm, notificationType: e.target.value })}>
                    <option>New welfare due created</option>
                    <option>New program levy created</option>
                    <option>Payment deadline approaching</option>
                    <option>Payment overdue</option>
                    <option>Member payment reminder</option>
                  </select>
                </div>
                <div className="field"><label>Message Template</label><textarea rows={3} value={smsForm.message} onChange={(e) => setSmsForm({ ...smsForm, message: e.target.value })} /></div>
                <div><button className="btn btn-primary">Simulate Send to All Active Members</button></div>
              </form>
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>SMS Logs (Simulated)</h3>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Time</th><th>Phone</th><th>Type</th><th>Message</th><th>Status</th></tr></thead>
                  <tbody>
                    {smsLogs.map((l) => (
                      <tr key={l.id}><td>{l.created_at?.slice(0, 16).replace('T', ' ')}</td><td>{l.phone_number}</td><td>{l.notification_type}</td><td>{l.message}</td><td><span className="badge badge-ahead">{l.delivery_status}</span></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>System Audit Trail (Read-Only)</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Description</th></tr></thead>
                <tbody>
                  {auditLogs.map((a) => (
                    <tr key={a.id}><td>{a.created_at?.slice(0, 16).replace('T', ' ')}</td><td>{a.actor_name}</td><td><code>{a.action_type}</code></td><td>{a.description}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'reports' && reportSummary && (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div>
                <h3 style={{ margin: 0 }}>Financial Collection Reports</h3>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', color: '#64748b' }}>
                  Clear summary of all welfare dues, program levies, and member payment statuses.
                </p>
              </div>
              <button className="btn btn-primary" onClick={handleDownloadCsv}><Download size={16} /> Export CSV</button>
            </div>
            <div className="card-grid" style={{ marginTop: '1rem' }}>
              <div className="card"><div className="card-label">Welfare Dues Collected</div><div className="card-value" style={{ color: 'var(--success)' }}>{formatGhc(reportSummary.welfareDuesCollected)}</div></div>
              <div className="card"><div className="card-label">Program Levies Collected</div><div className="card-value" style={{ color: 'var(--success)' }}>{formatGhc(reportSummary.programLeviesCollected)}</div></div>
              <div className="card"><div className="card-label">Total Collected</div><div className="card-value">{formatGhc(Number(reportSummary.welfareDuesCollected) + Number(reportSummary.programLeviesCollected))}</div></div>
              <div className="card"><div className="card-label">Total Outstanding</div><div className="card-value" style={{ color: 'var(--danger)' }}>{formatGhc(reportSummary.totalOutstanding)}</div></div>
            </div>
          </div>
        )}

        {tab === 'executives' && user.role === 'Super Admin' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Assign Executive Positions</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Username</th><th>Full Name</th><th>Role</th><th>Current Position</th><th>Assign New Position</th></tr></thead>
                <tbody>
                  {staffList.map((s) => (
                    <tr key={s.id}>
                      <td><code>{s.username}</code></td>
                      <td><strong>{s.full_name}</strong></td>
                      <td>{s.role}</td>
                      <td><span className="badge badge-ahead">{s.position || s.role}</span></td>
                      <td>
                        <select
                          defaultValue={s.position || 'Executive'}
                          onChange={(e) => handleUpdatePosition(s.id, e.target.value)}
                          style={{ padding: '0.35rem 0.5rem', borderRadius: 6, border: '1px solid #cbd5e1' }}
                        >
                          <option value="Chairman">Chairman</option>
                          <option value="Vice Chairman">Vice Chairman</option>
                          <option value="General Secretary">General Secretary</option>
                          <option value="Treasurer">Treasurer</option>
                          <option value="Financial Secretary">Financial Secretary</option>
                          <option value="Organizer">Organizer</option>
                          <option value="Executive">Executive</option>
                          <option value="Super Admin">Super Admin</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
