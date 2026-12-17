import { useEffect, useState } from 'react';
import { apiFetch, formatGhc } from '../api';

function statusBadge(status) {
  const map = {
    Active: 'badge-paid',
    'Pending Approval': 'badge-partial',
    Inactive: 'badge-unpaid',
    Rejected: 'badge-overdue',
    Archived: 'badge-unpaid',
    PENDING: 'badge-partial',
    APPROVED: 'badge-paid',
    REJECTED: 'badge-overdue',
  };
  return <span className={`badge ${map[status] || 'badge-unpaid'}`}>{status}</span>;
}

export default function MembersTab({ user, notify, notifyError, onRefreshDashboard }) {
  const [subTab, setSubTab] = useState('all'); // 'all' | 'pending' | 'edits' | 'register'
  const [members, setMembers] = useState([]);
  const [counts, setCounts] = useState({ active: 0, pending: 0, editRequests: 0 });
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('Active');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [editRequests, setEditRequests] = useState([]);
  const [detail, setDetail] = useState(null);
  const [detailTab, setDetailTab] = useState('profile'); // 'profile' | 'financial' | 'activity'
  const [editTarget, setEditTarget] = useState(null);
  const [editForm, setEditForm] = useState({});

  const [newMember, setNewMember] = useState({
    fullName: '', phoneNumber: '', platform: 'WhatsApp', fathersName: '', mothersName: '', spousesName: '', pin: '1234',
    children: [{ childName: '', childAge: '' }],
  });

  async function loadMembers() {
    try {
      const targetStatus = subTab === 'pending' ? 'Pending Approval' : statusFilter;
      const q = new URLSearchParams({
        search,
        status: targetStatus,
        page: String(page),
        limit: '15',
      });
      const res = await apiFetch(`/members?${q.toString()}`);
      setMembers(res.members || []);
      setCounts(res.counts || { active: 0, pending: 0, editRequests: 0 });
      setTotalPages(res.totalPages || 1);
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function loadEditRequests() {
    try {
      const res = await apiFetch('/members/edit-requests/list');
      setEditRequests(res.editRequests || []);
    } catch (err) {
      notifyError(err.message);
    }
  }

  useEffect(() => {
    if (subTab === 'edits') {
      loadEditRequests();
    } else if (subTab !== 'register') {
      loadMembers();
    }
  }, [subTab, search, statusFilter, page]);

  async function openDetails(memberId) {
    try {
      const data = await apiFetch(`/members/${memberId}`);
      setDetail(data);
      setDetailTab('profile');
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleApprovePending(id) {
    try {
      await apiFetch(`/members/${id}/approve`, { method: 'POST' });
      notify('Member approved and moved to All Members!');
      setDetail(null);
      loadMembers();
      onRefreshDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleRejectPending(id) {
    const reason = window.prompt('Enter rejection reason:');
    if (!reason) return;
    try {
      await apiFetch(`/members/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });
      notify('Registration rejected.');
      setDetail(null);
      loadMembers();
      onRefreshDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleProposeEdit(e) {
    e.preventDefault();
    try {
      await apiFetch(`/members/${editTarget.id}/edit-request`, {
        method: 'POST',
        body: JSON.stringify(editForm),
      });
      notify('Edit request submitted for Super Admin approval!');
      setEditTarget(null);
      loadMembers();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleApproveEdit(reqId) {
    try {
      await apiFetch(`/members/edit-requests/${reqId}/approve`, { method: 'POST' });
      notify('Edit request approved and official member record updated!');
      loadEditRequests();
      loadMembers();
      onRefreshDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleRejectEdit(reqId) {
    const reason = window.prompt('Enter rejection reason:');
    if (!reason) return;
    try {
      await apiFetch(`/members/edit-requests/${reqId}/reject`, { method: 'POST', body: JSON.stringify({ reason }) });
      notify('Edit request rejected.');
      loadEditRequests();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleToggleStatus(member) {
    const nextStatus = member.status === 'Active' ? 'Inactive' : 'Active';
    try {
      await apiFetch(`/members/${member.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
      notify(`Member ${member.member_number} is now ${nextStatus}.`);
      loadMembers();
      if (detail?.member?.id === member.id) openDetails(member.id);
      onRefreshDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  async function handleRegisterMember(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/members', { method: 'POST', body: JSON.stringify(newMember) });
      notify(`Registered ${res.member.full_name} (${res.member.member_number})`);
      setNewMember({ fullName: '', phoneNumber: '', platform: 'WhatsApp', fathersName: '', mothersName: '', spousesName: '', pin: '1234', children: [{ childName: '', childAge: '' }] });
      setSubTab('all');
      onRefreshDashboard();
    } catch (err) {
      notifyError(err.message);
    }
  }

  return (
    <div style={{ display: 'grid', gap: '1.15rem' }}>
      {/* Member Management Summary Strip */}
      <div className="card-grid" style={{ marginBottom: 0 }}>
        <div className="card" style={{ cursor: 'pointer' }} onClick={() => { setSubTab('all'); setStatusFilter('Active'); }}>
          <div className="card-label">Active Members</div>
          <div className="card-value" style={{ color: 'var(--success)' }}>{counts.active}</div>
        </div>
        <div className="card" style={{ cursor: 'pointer' }} onClick={() => setSubTab('pending')}>
          <div className="card-label">Pending Registrations</div>
          <div className="card-value" style={{ color: counts.pending > 0 ? '#d97706' : 'inherit' }}>{counts.pending}</div>
        </div>
        <div className="card" style={{ cursor: 'pointer' }} onClick={() => setSubTab('edits')}>
          <div className="card-label">Edit Requests</div>
          <div className="card-value" style={{ color: counts.editRequests > 0 ? 'var(--info)' : 'inherit' }}>{counts.editRequests}</div>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="tabs" style={{ marginBottom: 0 }}>
        <button type="button" className={`tab-btn ${subTab === 'all' ? 'active' : ''}`} onClick={() => { setSubTab('all'); setDetail(null); }}>All Members</button>
        <button type="button" className={`tab-btn ${subTab === 'pending' ? 'active' : ''}`} onClick={() => { setSubTab('pending'); setDetail(null); }}>Pending Registrations ({counts.pending})</button>
        <button type="button" className={`tab-btn ${subTab === 'edits' ? 'active' : ''}`} onClick={() => { setSubTab('edits'); setDetail(null); }}>Edit Requests ({counts.editRequests})</button>
        <button type="button" className={`tab-btn ${subTab === 'register' ? 'active' : ''}`} onClick={() => { setSubTab('register'); setDetail(null); }}>+ Register</button>
      </div>

      {/* Complete Member Details Panel */}
      {detail && (
        <div className="card" style={{ borderColor: 'var(--primary)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <img
                src={detail.member.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(detail.member.full_name)}&backgroundColor=0f5132`}
                alt={detail.member.full_name}
                style={{ width: 52, height: 52, borderRadius: '50%', objectFit: 'cover', border: '2px solid var(--primary)' }}
              />
              <div>
                <h3 style={{ margin: 0 }}>{detail.member.full_name}</h3>
                <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
                  <code>{detail.member.member_number}</code> • {statusBadge(detail.member.status)}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
              {detail.member.status === 'Pending Approval' ? (
                <>
                  <button className="btn btn-primary" onClick={() => handleApprovePending(detail.member.id)}>Approve</button>
                  <button className="btn btn-danger" onClick={() => handleRejectPending(detail.member.id)}>Reject</button>
                </>
              ) : (
                <>
                  <button className="btn btn-outline" onClick={() => {
                    setEditTarget(detail.member);
                    setEditForm({
                      fullName: detail.member.full_name,
                      phoneNumber: detail.member.phone_number,
                      platform: detail.member.platform,
                      fathersName: detail.member.fathers_name || '',
                      mothersName: detail.member.mothers_name || '',
                      spousesName: detail.member.spouses_name || '',
                    });
                  }}>Propose Edit</button>
                  <button className="btn btn-outline" onClick={() => handleToggleStatus(detail.member)}>
                    {detail.member.status === 'Active' ? 'Deactivate' : 'Reactivate'}
                  </button>
                </>
              )}
              <button className="btn btn-outline" onClick={() => setDetail(null)}>Close</button>
            </div>
          </div>

          <div className="tabs" style={{ marginTop: '1rem' }}>
            <button type="button" className={`tab-btn ${detailTab === 'profile' ? 'active' : ''}`} onClick={() => setDetailTab('profile')}>Profile &amp; Family</button>
            <button type="button" className={`tab-btn ${detailTab === 'financial' ? 'active' : ''}`} onClick={() => setDetailTab('financial')}>Financial History</button>
            <button type="button" className={`tab-btn ${detailTab === 'activity' ? 'active' : ''}`} onClick={() => setDetailTab('activity')}>Activity History</button>
          </div>

          {detailTab === 'profile' && (
            <div style={{ display: 'grid', gap: '1rem' }}>
              <div className="form-grid" style={{ fontSize: '0.86rem', background: '#f8fafc', padding: '0.85rem', borderRadius: 8 }}>
                <div><strong>Phone:</strong> {detail.member.phone_number}</div>
                <div><strong>Platform:</strong> {detail.member.platform}</div>
                <div><strong>Registered:</strong> {detail.member.date_registered?.slice(0, 10)}</div>
                <div><strong>Approved By:</strong> {detail.member.approved_by || '—'}</div>
                <div><strong>Father&apos;s Name:</strong> {detail.member.fathers_name || '—'}</div>
                <div><strong>Mother&apos;s Name:</strong> {detail.member.mothers_name || '—'}</div>
                <div><strong>Spouse&apos;s Name:</strong> {detail.member.spouses_name || '—'}</div>
                <div><strong>Reg. Fee:</strong> {formatGhc((detail.member.registration_fee_pesewas || 2000) / 100)} ({detail.member.registration_payment_method || 'Paid'})</div>
              </div>
              <div>
                <strong>Children:</strong>{' '}
                {detail.member.children?.length ? detail.member.children.map((c) => `${c.child_name} (Age ${c.child_age ?? 'N/A'})`).join(', ') : 'None listed'}
              </div>
            </div>
          )}

          {detailTab === 'financial' && (
            <div style={{ display: 'grid', gap: '0.85rem' }}>
              <div style={{ fontSize: '0.88rem' }}>
                Assigned: <strong>{formatGhc(detail.summary.totalDue)}</strong> | Paid: <strong>{formatGhc(detail.summary.totalPaid)}</strong> | Outstanding: <strong>{formatGhc(detail.summary.outstanding)}</strong> | Advance Credit: <strong>{formatGhc(detail.summary.advanceCredit)}</strong>
              </div>
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Ref</th><th>Method</th><th>Notes</th><th>Amount</th><th>Status</th></tr></thead>
                  <tbody>
                    {detail.payments.map((p) => (
                      <tr key={p.id}><td>{p.payment_date?.slice(0, 10)}</td><td><code>{p.transaction_ref}</code></td><td>{p.payment_method}</td><td>{p.notes || '—'}</td><td>{formatGhc(p.amount)}</td><td>{p.is_reversed ? 'Reversed' : 'Completed'}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {detailTab === 'activity' && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Time (Africa/Accra)</th><th>Actor</th><th>Action</th><th>Description</th></tr></thead>
                <tbody>
                  {(detail.activity || []).map((a) => (
                    <tr key={a.id}>
                      <td>{new Date(a.created_at).toLocaleString('en-GH', { timeZone: 'Africa/Accra' })}</td>
                      <td>{a.actor_name}</td>
                      <td><code>{a.action_type}</code></td>
                      <td>{a.description}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Propose Edit Modal Card */}
      {editTarget && (
        <div className="card" style={{ borderColor: 'var(--info)', background: '#f0f9ff' }}>
          <h3 style={{ marginTop: 0 }}>Propose Edit for {editTarget.full_name} ({editTarget.member_number})</h3>
          <p style={{ fontSize: '0.82rem', color: '#475569', marginTop: 0 }}>
            Changes will be sent to the Super Admin for approval before updating the official record.
          </p>
          <form onSubmit={handleProposeEdit} className="form-grid">
            <div className="field"><label>Full Name</label><input value={editForm.fullName} onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })} required /></div>
            <div className="field"><label>Phone Number</label><input value={editForm.phoneNumber} onChange={(e) => setEditForm({ ...editForm, phoneNumber: e.target.value })} required /></div>
            <div className="field"><label>Platform</label><input value={editForm.platform} onChange={(e) => setEditForm({ ...editForm, platform: e.target.value })} /></div>
            <div className="field"><label>Father&apos;s Name</label><input value={editForm.fathersName} onChange={(e) => setEditForm({ ...editForm, fathersName: e.target.value })} /></div>
            <div className="field"><label>Mother&apos;s Name</label><input value={editForm.mothersName} onChange={(e) => setEditForm({ ...editForm, mothersName: e.target.value })} /></div>
            <div className="field"><label>Spouse&apos;s Name</label><input value={editForm.spousesName} onChange={(e) => setEditForm({ ...editForm, spousesName: e.target.value })} /></div>
            <div className="field" style={{ flexDirection: 'row', gap: '0.5rem', alignItems: 'flex-end' }}>
              <button className="btn btn-primary">Submit Edit Request</button>
              <button type="button" className="btn btn-outline" onClick={() => setEditTarget(null)}>Cancel</button>
            </div>
          </form>
        </div>
      )}

      {/* A & B: All Members / Pending Registrations */}
      {(subTab === 'all' || subTab === 'pending') && (
        <div className="card">
          <div style={{ display: 'flex', gap: '0.65rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <input
              placeholder="Search Member ID, Name, Phone..."
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              style={{ padding: '0.5rem', borderRadius: 8, border: '1px solid #cbd5e1', minWidth: 230 }}
            />
            {subTab === 'all' && (
              <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }} style={{ padding: '0.5rem', borderRadius: 8, border: '1px solid #cbd5e1' }}>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Archived">Archived</option>
                <option value="">All Statuses</option>
              </select>
            )}
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Member</th><th>Member ID</th><th>Phone</th><th>Platform</th><th>Registered</th><th>Status</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {members.map((m) => (
                  <tr key={m.id}>
                    <td style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <img src={m.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(m.full_name)}&backgroundColor=0f5132`} alt="" style={{ width: 28, height: 28, borderRadius: '50%' }} />
                      <strong>{m.full_name}</strong>
                    </td>
                    <td><code>{m.member_number}</code></td>
                    <td>{m.phone_number}</td>
                    <td>{m.platform}</td>
                    <td>{m.date_registered?.slice(0, 10)}</td>
                    <td>{statusBadge(m.status)}</td>
                    <td style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      <button className="btn btn-outline" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', minHeight: 30 }} onClick={() => openDetails(m.id)}>View Details</button>
                      {subTab === 'pending' && (
                        <>
                          <button className="btn btn-primary" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', minHeight: 30 }} onClick={() => handleApprovePending(m.id)}>Approve</button>
                          <button className="btn btn-danger" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', minHeight: 30 }} onClick={() => handleRejectPending(m.id)}>Reject</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.85rem', fontSize: '0.82rem' }}>
            <span>Page {page} of {totalPages}</span>
            <div style={{ display: 'flex', gap: '0.4rem' }}>
              <button className="btn btn-outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
              <button className="btn btn-outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          </div>
        </div>
      )}

      {/* C: Edit Requests */}
      {subTab === 'edits' && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Member Edit Requests (Super Admin Approval)</h3>
          {editRequests.length === 0 ? (
            <p style={{ color: '#64748b' }}>No edit requests submitted yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Member</th><th>Requested By</th><th>Original → Proposed</th><th>Status</th><th>Action</th></tr></thead>
                <tbody>
                  {editRequests.map((r) => (
                    <tr key={r.id}>
                      <td><code>{r.member_number}</code> — {r.current_full_name}</td>
                      <td>{r.requested_by_name}</td>
                      <td style={{ fontSize: '0.78rem' }}>
                        {Object.keys(r.proposed_values || {}).filter((k) => r.proposed_values[k] !== r.original_values?.[k]).map((k) => (
                          <div key={k}><strong>{k}:</strong> {r.original_values?.[k] || '—'} → <span style={{ color: '#0f5132', fontWeight: 600 }}>{r.proposed_values[k]}</span></div>
                        ))}
                      </td>
                      <td>{statusBadge(r.status)}</td>
                      <td>
                        {r.status === 'PENDING' && user.role === 'Super Admin' ? (
                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            <button className="btn btn-primary" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', minHeight: 30 }} onClick={() => handleApproveEdit(r.id)}>Approve</button>
                            <button className="btn btn-danger" style={{ padding: '0.25rem 0.6rem', fontSize: '0.75rem', minHeight: 30 }} onClick={() => handleRejectEdit(r.id)}>Reject</button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '0.75rem', color: '#64748b' }}>{r.reviewed_by_name || 'Awaiting Super Admin'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Register New Member */}
      {subTab === 'register' && (
        <div className="card">
          <h3 style={{ marginTop: 0 }}>Register New Member</h3>
          <form onSubmit={handleRegisterMember} className="form-grid">
            <div className="field"><label>Full Name *</label><input value={newMember.fullName} onChange={(e) => setNewMember({ ...newMember, fullName: e.target.value })} required /></div>
            <div className="field"><label>Phone Number *</label><input value={newMember.phoneNumber} onChange={(e) => setNewMember({ ...newMember, phoneNumber: e.target.value })} required /></div>
            <div className="field"><label>Platform</label><input value={newMember.platform} onChange={(e) => setNewMember({ ...newMember, platform: e.target.value })} /></div>
            <div className="field"><label>Father&apos;s Name</label><input value={newMember.fathersName} onChange={(e) => setNewMember({ ...newMember, fathersName: e.target.value })} /></div>
            <div className="field"><label>Mother&apos;s Name</label><input value={newMember.mothersName} onChange={(e) => setNewMember({ ...newMember, mothersName: e.target.value })} /></div>
            <div className="field"><label>Spouse&apos;s Name</label><input value={newMember.spousesName} onChange={(e) => setNewMember({ ...newMember, spousesName: e.target.value })} /></div>
            <div className="field" style={{ justifyContent: 'flex-end' }}><button className="btn btn-primary">Register Member</button></div>
          </form>
        </div>
      )}
    </div>
  );
}
