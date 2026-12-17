import { useEffect, useState } from 'react';
import { apiFetch, formatGhc } from '../api';
import MembersTab from './MembersTab';
import PaymentsTab from './PaymentsTab';
import {
  LayoutDashboard, Users, Coins, CreditCard, MessageSquare, ShieldCheck, FileBarChart, LogOut, Download, Menu, X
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

export default function ExecutivePortal({ user, onLogout, onOpenMemberPortal }) {
  const isSuperAdmin = user.role === 'Super Admin';
  const hasPerm = (code) => isSuperAdmin || (Array.isArray(user.permissions) && user.permissions.includes(code));
  const [tab, setTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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
  const [contribMemberSearch, setContribMemberSearch] = useState('');
  const [duesSearch, setDuesSearch] = useState('');
  const [pendingSearch, setPendingSearch] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [smsSearch, setSmsSearch] = useState('');
  const [collectionsData, setCollectionsData] = useState(null);
  const [collectionCatFilter, setCollectionCatFilter] = useState('');
  const [collectionStatusFilter, setCollectionStatusFilter] = useState('');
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
    if (!hasPerm('reports.view')) {
      setSummary(null);
      return;
    }
    const data = await apiFetch('/reports/executive-summary');
    setSummary(data);
    apiFetch('/reports/collections').then(setCollectionsData).catch(() => {});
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
      {/* Mobile Header */}
      <header className="exec-mobile-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
          <img src="/logo.jpg" alt="Logo" style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover', border: '1.5px solid #fbbf24' }} />
          <div>
            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#fbbf24' }}>{isSuperAdmin ? 'Super Admin' : user.fullName}</div>
            <div style={{ fontSize: '0.7rem', color: '#cbd5e1' }}>{isSuperAdmin ? 'TRANSFORMATION 108 FOUNDATION' : (user.position || user.role)}</div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen((v) => !v)}
          style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff', borderRadius: 8, padding: '0.45rem', display: 'flex', alignItems: 'center', cursor: 'pointer' }}
          aria-label="Toggle Menu"
        >
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="exec-mobile-drawer">
          <button className={`nav-btn ${tab === 'dashboard' ? 'active' : ''}`} onClick={() => { setTab('dashboard'); setMobileMenuOpen(false); }}><LayoutDashboard size={17} /> Dashboard</button>
          <button className={`nav-btn ${tab === 'pending' ? 'active' : ''}`} onClick={() => { setTab('pending'); setMobileMenuOpen(false); }}><Users size={17} /> Pending Approvals ({pendingMembers.length})</button>
          <button className={`nav-btn ${tab === 'members' ? 'active' : ''}`} onClick={() => { setTab('members'); setMobileMenuOpen(false); }}><Users size={17} /> Members</button>
          <button className={`nav-btn ${tab === 'dues' ? 'active' : ''}`} onClick={() => { setTab('dues'); setMobileMenuOpen(false); }}><Coins size={17} /> Dues &amp; Levies</button>
          <button className={`nav-btn ${tab === 'payments' ? 'active' : ''}`} onClick={() => { setTab('payments'); setMobileMenuOpen(false); }}><CreditCard size={17} /> Payments</button>
          <button className={`nav-btn ${tab === 'sms' ? 'active' : ''}`} onClick={() => { setTab('sms'); setMobileMenuOpen(false); }}><MessageSquare size={17} /> SMS Center</button>
          <button className={`nav-btn ${tab === 'announcements' ? 'active' : ''}`} onClick={() => { setTab('announcements'); setMobileMenuOpen(false); }}><MessageSquare size={17} /> Announcements</button>
          <button className={`nav-btn ${tab === 'audit' ? 'active' : ''}`} onClick={() => { setTab('audit'); setMobileMenuOpen(false); }}><ShieldCheck size={17} /> Audit Trail</button>
          <button className={`nav-btn ${tab === 'reports' ? 'active' : ''}`} onClick={() => { setTab('reports'); setMobileMenuOpen(false); }}><FileBarChart size={17} /> Reports</button>
          {user.role === 'Super Admin' && (
            <button className={`nav-btn ${tab === 'executives' ? 'active' : ''}`} onClick={() => { setTab('executives'); setMobileMenuOpen(false); }}><Users size={17} /> Executives</button>
          )}
          {onOpenMemberPortal && (
            <button className="nav-btn" style={{ background: 'rgba(251, 191, 36, 0.15)', color: '#fbbf24', marginTop: '0.5rem' }} onClick={() => { setMobileMenuOpen(false); onOpenMemberPortal(); }}>
              <Users size={17} /> My Member Portal
            </button>
          )}
          <button className="nav-btn" onClick={onLogout}><LogOut size={17} /> Sign Out</button>
        </div>
      )}

      <aside className="sidebar">
        <div className="sidebar-brand" style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
          <img src="/logo.jpg" alt="Logo" style={{ width: 38, height: 38, borderRadius: '50%', objectFit: 'cover', border: '1.5px solid #fbbf24' }} />
          <div>
            <h2>{isSuperAdmin ? 'Super Admin' : 'TAW Executive'}</h2>
            {!isSuperAdmin && <p>{user.fullName}</p>}
            <p style={{ color: '#fbbf24', fontWeight: 600 }}>{isSuperAdmin ? 'System Administrator' : (user.position || user.role)}</p>
          </div>
        </div>
        <button className={`nav-btn ${tab === 'dashboard' ? 'active' : ''}`} onClick={() => setTab('dashboard')}><LayoutDashboard size={17} /> Dashboard</button>
        {hasPerm('members.manage') && (
          <button className={`nav-btn ${tab === 'pending' ? 'active' : ''}`} onClick={() => setTab('pending')}>
            <Users size={17} /> Pending Approvals {pendingMembers.length > 0 && <span className="badge badge-partial" style={{ marginLeft: 'auto' }}>{pendingMembers.length}</span>}
          </button>
        )}
        {hasPerm('members.view') && (
          <button className={`nav-btn ${tab === 'members' ? 'active' : ''}`} onClick={() => setTab('members')}><Users size={17} /> Members</button>
        )}
        {isSuperAdmin && (
          <button className={`nav-btn ${tab === 'dues' ? 'active' : ''}`} onClick={() => setTab('dues')}><Coins size={17} /> Dues &amp; Levies</button>
        )}
        {hasPerm('payments.view') && (
          <button className={`nav-btn ${tab === 'payments' ? 'active' : ''}`} onClick={() => setTab('payments')}><CreditCard size={17} /> Payments</button>
        )}
        {hasPerm('sms.send') && (
          <button className={`nav-btn ${tab === 'sms' ? 'active' : ''}`} onClick={() => setTab('sms')}><MessageSquare size={17} /> SMS Center</button>
        )}
        {hasPerm('sms.send') && (
          <button className={`nav-btn ${tab === 'announcements' ? 'active' : ''}`} onClick={() => setTab('announcements')}><MessageSquare size={17} /> Announcements</button>
        )}
        {hasPerm('audit.view') && (
          <button className={`nav-btn ${tab === 'audit' ? 'active' : ''}`} onClick={() => setTab('audit')}><ShieldCheck size={17} /> Audit Trail</button>
        )}
        {hasPerm('reports.view') && (
          <button className={`nav-btn ${tab === 'reports' ? 'active' : ''}`} onClick={() => setTab('reports')}><FileBarChart size={17} /> Reports</button>
        )}
        {isSuperAdmin && (
          <button className={`nav-btn ${tab === 'executives' ? 'active' : ''}`} onClick={() => setTab('executives')}><Users size={17} /> Executives</button>
        )}
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
          {onOpenMemberPortal && (
            <button className="nav-btn" style={{ background: 'rgba(251, 191, 36, 0.15)', color: '#fbbf24' }} onClick={onOpenMemberPortal}>
              <Users size={17} /> My Member Portal
            </button>
          )}
          <button className="nav-btn" onClick={onLogout}><LogOut size={17} /> Sign Out</button>
        </div>
      </aside>

      <main className="main-content">
        <div className="topbar">
          <h1 style={{ margin: 0, fontSize: '1.35rem' }}>TRANSFORMATION 108 FOUNDATION</h1>
          {flash && <div style={{ background: '#dcfce7', color: '#166534', padding: '0.5rem 1rem', borderRadius: 8, fontWeight: 600 }}>{flash}</div>}
          {errorMsg && <div style={{ background: '#fee2e2', color: '#991b1b', padding: '0.5rem 1rem', borderRadius: 8, fontWeight: 600 }}>{errorMsg}</div>}
        </div>

        {tab === 'dashboard' && !isSuperAdmin && (
          <div style={{ display: 'grid', gap: '1rem' }}>
            <div className="card" style={{ borderLeft: '4px solid #fbbf24' }}>
              <h2 style={{ margin: '0 0 0.25rem', fontSize: '1.2rem' }}>Executive Workspace — {user.fullName}</h2>
              <div style={{ fontSize: '0.85rem', color: '#64748b' }}>
                Position: <strong>{user.position || 'Executive'}</strong> • Granted Permissions: <strong>{(user.permissions || []).length > 0 ? user.permissions.join(', ') : 'None (Member Portal Only)'}</strong>
              </div>
              {onOpenMemberPortal && (
                <button className="btn btn-primary" style={{ marginTop: '0.85rem' }} onClick={onOpenMemberPortal}>
                  Open My Member Portal (Personal Dues &amp; Wallet)
                </button>
              )}
            </div>
          </div>
        )}

        {tab === 'dashboard' && isSuperAdmin && summary && (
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

            {collectionsData && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
                  <div className="card" style={{ borderLeft: '4px solid #0f5132' }}>
                    <div className="card-label">A. Welfare Dues</div>
                    <div style={{ fontSize: '0.85rem', marginTop: '0.4rem' }}>
                      Expected: <strong>{formatGhc(collectionsData.categories.welfareDues.expected)}</strong> • Collected: <strong style={{ color: 'var(--success)' }}>{formatGhc(collectionsData.categories.welfareDues.collected)}</strong> • Outstanding: <strong style={{ color: 'var(--danger)' }}>{formatGhc(collectionsData.categories.welfareDues.outstanding)}</strong>
                    </div>
                  </div>
                  <div className="card" style={{ borderLeft: '4px solid #0369a1' }}>
                    <div className="card-label">B. Program Levies</div>
                    <div style={{ fontSize: '0.85rem', marginTop: '0.4rem' }}>
                      Expected: <strong>{formatGhc(collectionsData.categories.programLevies.expected)}</strong> • Collected: <strong style={{ color: 'var(--success)' }}>{formatGhc(collectionsData.categories.programLevies.collected)}</strong> • Outstanding: <strong style={{ color: 'var(--danger)' }}>{formatGhc(collectionsData.categories.programLevies.outstanding)}</strong>
                    </div>
                  </div>
                </div>

                <div className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '1rem' }}>
                    <h3 style={{ margin: 0 }}>All Collections ({collectionsData.collections.length})</h3>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <input placeholder="Search collection title..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ padding: '0.45rem 0.65rem', borderRadius: 8, border: '1px solid #cbd5e1', minWidth: 200 }} />
                      <select value={collectionCatFilter} onChange={(e) => setCollectionCatFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: 8, border: '1px solid #cbd5e1' }}>
                        <option value="">All Categories</option>
                        <option value="Welfare Due">Welfare Dues</option>
                        <option value="Program Levy">Program Levies</option>
                      </select>
                      <select value={collectionStatusFilter} onChange={(e) => setCollectionStatusFilter(e.target.value)} style={{ padding: '0.45rem', borderRadius: 8, border: '1px solid #cbd5e1' }}>
                        <option value="">All Statuses</option>
                        <option value="Active">Active</option>
                        <option value="Draft">Draft</option>
                        <option value="Closed">Closed</option>
                      </select>
                    </div>
                  </div>

                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr><th>Collection</th><th>Category</th><th>Assigned</th><th>Expected</th><th>Collected</th><th>Today</th><th>Outstanding</th><th>Status</th></tr>
                      </thead>
                      <tbody>
                        {collectionsData.collections
                          .filter((c) => {
                            const q = search.toLowerCase();
                            const matchQ = !q || c.title.toLowerCase().includes(q);
                            const matchC = !collectionCatFilter || c.category === collectionCatFilter;
                            const matchS = !collectionStatusFilter || c.status === collectionStatusFilter;
                            return matchQ && matchC && matchS;
                          })
                          .map((c) => (
                            <tr
                              key={`${c.kind}-${c.id}`}
                              style={{ cursor: 'pointer' }}
                              onClick={() => {
                                apiFetch(`/${c.kind}/${c.id}`).then((res) => {
                                  setSelectedContribution({ ...res, kind: c.kind });
                                  setTab('dues');
                                });
                              }}
                            >
                              <td><strong>{c.title}</strong><div style={{ fontSize: '0.72rem', color: '#64748b' }}>Deadline: {c.deadline?.slice(0, 10)}</div></td>
                              <td>{c.category}</td>
                              <td>{c.assignedCount}</td>
                              <td>{formatGhc(c.expected)}</td>
                              <td style={{ color: 'var(--success)', fontWeight: 600 }}>{formatGhc(c.collected)} ({c.percentage}%)</td>
                              <td>{formatGhc(c.collectedToday)}</td>
                              <td style={{ color: c.outstanding > 0 ? 'var(--danger)' : 'var(--success)', fontWeight: 600 }}>{formatGhc(c.outstanding)}</td>
                              <td><span className={`badge ${c.status === 'Active' ? 'badge-paid' : 'badge-unpaid'}`}>{c.status}</span></td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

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
          <div style={{ display: 'grid', gap: '1rem' }}>
            {selectedMember && (
              <div className="card" style={{ borderColor: 'var(--primary)' }}>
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
              </div>
            )}
            <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.85rem' }}>
              <h3 style={{ margin: 0 }}>Pending Member Approvals ({pendingMembers.length})</h3>
              <input
                placeholder="Search pending name, ID, phone..."
                value={pendingSearch}
                onChange={(e) => setPendingSearch(e.target.value)}
                style={{ padding: '0.45rem 0.65rem', borderRadius: 8, border: '1px solid #cbd5e1', minWidth: 220 }}
              />
            </div>
            {pendingMembers.length === 0 ? (
              <p style={{ color: '#64748b' }}>No pending registrations at this time.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Member #</th><th>Full Name</th><th>Phone</th><th>Action</th></tr></thead>
                  <tbody>
                    {pendingMembers
                      .filter((m) => {
                        const q = pendingSearch.toLowerCase();
                        return !q || m.memberNumber.toLowerCase().includes(q) || m.fullName.toLowerCase().includes(q) || m.phoneNumber.includes(q);
                      })
                      .map((m) => (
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
          </div>
        )}

        {tab === 'members' && (
          <MembersTab
            user={user}
            notify={notify}
            notifyError={notifyError}
            onRefreshDashboard={loadDashboard}
          />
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
                {user.role === 'Super Admin' && (
                  <div className="card">
                    <h3 style={{ marginTop: 0 }}>Create Welfare Due (Fixed Amount per Member)</h3>
                    <form onSubmit={handleCreateDue} className="form-grid">
                      <div className="field"><label>Title</label><input value={newDue.title} onChange={(e) => setNewDue({ ...newDue, title: e.target.value })} placeholder="e.g. Jan 2027 Welfare Dues" required /></div>
                      <div className="field"><label>Amount (GH₵)</label><input type="number" step="0.01" value={newDue.amount} onChange={(e) => setNewDue({ ...newDue, amount: e.target.value })} required /></div>
                      <div className="field"><label>Deadline</label><input type="date" value={newDue.paymentDeadline} onChange={(e) => setNewDue({ ...newDue, paymentDeadline: e.target.value })} required /></div>
                      <div className="field" style={{ justifyContent: 'flex-end' }}><button className="btn btn-primary">Assign Welfare Due</button></div>
                    </form>
                  </div>
                )}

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
                {user.role === 'Super Admin' && (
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
                )}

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
                <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
                  <input
                    placeholder="Search member name or ID..."
                    value={contribMemberSearch}
                    onChange={(e) => setContribMemberSearch(e.target.value)}
                    style={{ padding: '0.45rem 0.65rem', borderRadius: 8, border: '1px solid #cbd5e1', minWidth: 210 }}
                  />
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
                      {selectedContribution.members
                        .filter((m) => {
                          const q = contribMemberSearch.toLowerCase();
                          const matchQ = !q || m.fullName.toLowerCase().includes(q) || m.memberNumber.toLowerCase().includes(q);
                          const matchS = !contribFilter || m.status === contribFilter;
                          return matchQ && matchS;
                        })
                        .map((m) => (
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
          <PaymentsTab
            members={summary?.members || []}
            notify={notify}
            notifyError={notifyError}
            onRefreshDashboard={loadDashboard}
          />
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
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.85rem' }}>
                <h3 style={{ margin: 0 }}>SMS Logs (Simulated)</h3>
                <input
                  placeholder="Search phone, type, or message..."
                  value={smsSearch}
                  onChange={(e) => setSmsSearch(e.target.value)}
                  style={{ padding: '0.45rem 0.65rem', borderRadius: 8, border: '1px solid #cbd5e1', minWidth: 220 }}
                />
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Time</th><th>Phone</th><th>Type</th><th>Message</th><th>Status</th></tr></thead>
                  <tbody>
                    {smsLogs
                      .filter((l) => {
                        const q = smsSearch.toLowerCase();
                        return !q || (l.phone_number || '').includes(q) || (l.notification_type || '').toLowerCase().includes(q) || (l.message || '').toLowerCase().includes(q);
                      })
                      .map((l) => (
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.85rem' }}>
              <h3 style={{ margin: 0 }}>System Audit Trail (Read-Only)</h3>
              <input
                placeholder="Search actor, action, member ID..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                style={{ padding: '0.45rem 0.65rem', borderRadius: 8, border: '1px solid #cbd5e1', minWidth: 230 }}
              />
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Description</th></tr></thead>
                <tbody>
                  {auditLogs
                    .filter((a) => {
                      const q = auditSearch.toLowerCase();
                      return !q || (a.actor_name || '').toLowerCase().includes(q) || (a.action_type || '').toLowerCase().includes(q) || (a.description || '').toLowerCase().includes(q);
                    })
                    .map((a) => (
                    <tr key={a.id}><td>{a.created_at?.slice(0, 16).replace('T', ' ')}</td><td>{a.actor_name}</td><td><code>{a.action_type}</code></td><td>{a.description}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'reports' && reportSummary && (
          <div style={{ display: 'grid', gap: '1.25rem' }}>
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <h3 style={{ margin: 0 }}>Financial Collection Reports</h3>
                  <p style={{ margin: '0.2rem 0 0', fontSize: '0.85rem', color: '#64748b' }}>
                    Calculated from actual database obligations and valid payment allocations (reversed payments excluded).
                  </p>
                </div>
                <button className="btn btn-primary" onClick={handleDownloadCsv}><Download size={16} /> Export CSV</button>
              </div>
              <div className="card-grid" style={{ marginTop: '1rem' }}>
                <div className="card"><div className="card-label">Welfare Dues Collected</div><div className="card-value" style={{ color: 'var(--success)' }}>{formatGhc(reportSummary.welfareDuesCollected)}</div></div>
                <div className="card"><div className="card-label">Program Levies Collected</div><div className="card-value" style={{ color: 'var(--success)' }}>{formatGhc(reportSummary.programLeviesCollected)}</div></div>
                <div className="card"><div className="card-label">Total Collected</div><div className="card-value">{formatGhc(reportSummary.totalCollected)}</div></div>
                <div className="card"><div className="card-label">Total Outstanding</div><div className="card-value" style={{ color: 'var(--danger)' }}>{formatGhc(reportSummary.totalOutstanding)}</div></div>
              </div>
              {reportSummary.breakdown && (
                <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', fontSize: '0.82rem', marginTop: '0.5rem' }}>
                  <span className="badge badge-paid">Paid: {reportSummary.breakdown.paidCount}</span>
                  <span className="badge badge-ahead">Paid Ahead: {reportSummary.breakdown.paidAheadCount}</span>
                  <span className="badge badge-partial">Partially Paid: {reportSummary.breakdown.partialCount}</span>
                  <span className="badge badge-unpaid">Unpaid: {reportSummary.breakdown.unpaidCount}</span>
                  <span className="badge badge-overdue">Overdue: {reportSummary.breakdown.overdueCount}</span>
                </div>
              )}
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>Welfare Dues Breakdown</h3>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Title</th><th>Assigned</th><th>Expected</th><th>Collected</th><th>Outstanding</th><th>Progress</th></tr></thead>
                  <tbody>
                    {(reportSummary.dues || []).map((d) => (
                      <tr key={d.id}><td><strong>{d.title}</strong></td><td>{d.assignedCount}</td><td>{formatGhc(d.expected)}</td><td>{formatGhc(d.collected)}</td><td>{formatGhc(d.outstanding)}</td><td>{d.percentage}%</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <h3 style={{ marginTop: 0 }}>Program Levies Breakdown</h3>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Program</th><th>Assigned</th><th>Expected</th><th>Collected</th><th>Outstanding</th><th>Progress</th></tr></thead>
                  <tbody>
                    {(reportSummary.levies || []).map((l) => (
                      <tr key={l.id}><td><strong>{l.title}</strong></td><td>{l.assignedCount}</td><td>{formatGhc(l.expected)}</td><td>{formatGhc(l.collected)}</td><td>{formatGhc(l.outstanding)}</td><td>{l.percentage}%</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'executives' && user.role === 'Super Admin' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Executive Positions &amp; Granular Permissions</h3>
            <p style={{ fontSize: '0.82rem', color: '#64748b', marginTop: 0 }}>
              Viewing and performing actions are separate permissions. Use a preset or customize individual checkboxes.
            </p>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Member</th><th>Position</th><th>Access</th><th>Permissions</th><th>Action</th></tr></thead>
                <tbody>
                  {staffList.map((s) => {
                    const perms = Array.isArray(s.permissions) ? s.permissions : [];
                    const allPerms = [
                      'members.view', 'members.manage',
                      'payments.view', 'payments.record', 'payments.reverse',
                      'reports.view', 'reports.export',
                      'sms.send', 'announcements.manage',
                      'audit.view',
                    ];
                    const applyPreset = async (presetPerms) => {
                      await apiFetch(`/auth/staff/${s.id}/permissions`, { method: 'PATCH', body: JSON.stringify({ permissions: presetPerms }) });
                      notify(`Applied preset to ${s.full_name}`);
                      apiFetch('/auth/staff').then((d) => setStaffList(d.staff));
                    };
                    return (
                      <tr key={s.id}>
                        <td><code>{s.member_number || s.username}</code><br /><strong>{s.full_name}</strong></td>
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
                          </select>
                        </td>
                        <td>
                          {s.is_active ? <span className="badge badge-paid">Enabled</span> : <span className="badge badge-overdue">Revoked</span>}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.3rem', marginBottom: '0.4rem', flexWrap: 'wrap' }}>
                            <button type="button" className="btn btn-outline" style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem', minHeight: 24 }} onClick={() => applyPreset(['members.view', 'reports.view', 'audit.view'])}>Chairman Preset</button>
                            <button type="button" className="btn btn-outline" style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem', minHeight: 24 }} onClick={() => applyPreset(['payments.view', 'payments.record', 'reports.view'])}>Treasurer Preset</button>
                            <button type="button" className="btn btn-outline" style={{ padding: '0.15rem 0.45rem', fontSize: '0.68rem', minHeight: 24 }} onClick={() => applyPreset([])}>Clear</button>
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                            {allPerms.map((p) => (
                              <label key={p} style={{ fontSize: '0.7rem', display: 'inline-flex', alignItems: 'center', gap: 3, background: '#f8fafc', padding: '0.18rem 0.38rem', borderRadius: 4, border: '1px solid #e2e8f0', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={perms.includes(p)}
                                  onChange={async (e) => {
                                    const next = e.target.checked ? [...perms, p] : perms.filter((x) => x !== p);
                                    await apiFetch(`/auth/staff/${s.id}/permissions`, { method: 'PATCH', body: JSON.stringify({ permissions: next }) });
                                    notify(`Updated permissions for ${s.full_name}`);
                                    apiFetch('/auth/staff').then((d) => setStaffList(d.staff));
                                  }}
                                />
                                {p}
                              </label>
                            ))}
                          </div>
                        </td>
                        <td>
                          <button
                            className={`btn ${s.is_active ? 'btn-danger' : 'btn-primary'}`}
                            style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', minHeight: 30 }}
                            onClick={async () => {
                              await apiFetch(`/auth/staff/${s.id}/access`, { method: 'PATCH', body: JSON.stringify({ isActive: !s.is_active }) });
                              notify(`${s.is_active ? 'Revoked' : 'Restored'} workspace access for ${s.full_name}`);
                              apiFetch('/auth/staff').then((d) => setStaffList(d.staff));
                            }}
                          >
                            {s.is_active ? 'Revoke' : 'Restore'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="exec-mobile-bottom">
        <button className={`bottom-nav-item ${tab === 'dashboard' ? 'active' : ''}`} onClick={() => { setTab('dashboard'); setMobileMenuOpen(false); }}>
          <LayoutDashboard size={19} /> Home
        </button>
        <button className={`bottom-nav-item ${tab === 'members' ? 'active' : ''}`} onClick={() => { setTab('members'); setMobileMenuOpen(false); }}>
          <Users size={19} /> Members
        </button>
        <button className={`bottom-nav-item ${tab === 'payments' ? 'active' : ''}`} onClick={() => { setTab('payments'); setMobileMenuOpen(false); }}>
          <CreditCard size={19} /> Payments
        </button>
        <button className={`bottom-nav-item ${mobileMenuOpen ? 'active' : ''}`} onClick={() => setMobileMenuOpen((v) => !v)}>
          <Menu size={19} /> More
        </button>
      </nav>
    </div>
  );
}
