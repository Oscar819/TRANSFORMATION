import { useEffect, useState } from 'react';
import { apiFetch, formatGhc } from '../api';
import { LogOut, User, Clock, CreditCard, Home } from 'lucide-react';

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

export default function MemberPortal({ user, onLogout, onSwitchToWorkspace }) {
  const [tab, setTab] = useState('dashboard');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [payingOb, setPayingOb] = useState(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Mobile Money');
  const [payRef, setPayRef] = useState('');
  const [payMsg, setPayMsg] = useState('');
  const [changeText, setChangeText] = useState('');
  const [changeSent, setChangeSent] = useState('');
  const [announcements, setAnnouncements] = useState([]);
  const [showWallet, setShowWallet] = useState(false);

  function loadPortal() {
    apiFetch('/members/me/portal')
      .then(setData)
      .catch((err) => setError(err.message));
    apiFetch('/announcements')
      .then((d) => setAnnouncements(d.announcements || []))
      .catch(() => {});
  }

  useEffect(() => {
    loadPortal();
  }, []);

  async function handleMemberPay(e) {
    e.preventDefault();
    try {
      const res = await apiFetch('/payments/member-pay', {
        method: 'POST',
        body: JSON.stringify({
          obligationId: payingOb?.id || null,
          amount: payAmount,
          paymentMethod: payMethod,
          externalReference: payRef,
        }),
      });
      setPayMsg(`Payment ${res.payment.transaction_ref} recorded!`);
      setPayingOb(null);
      setPayRef('');
      loadPortal();
      setTimeout(() => setPayMsg(''), 4000);
    } catch (err) {
      setError(err.message);
    }
  }

  if (error) {
    return (
      <div style={{ padding: '2rem', textAlign: 'center' }}>
        <p style={{ color: '#dc2626' }}>{error}</p>
        <button className="btn btn-outline" onClick={onLogout}>Sign Out</button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="splash-screen">
        <div className="splash-wheel-wrap">
          <div className="splash-wheel-ring" />
          <img src="/logo.jpg" alt="Transformation 108 Foundation" className="splash-logo" />
        </div>
        <div style={{ fontSize: '0.72rem', letterSpacing: '0.14em', color: '#0f5132', fontWeight: 700 }}>
          TRANSFORMATION 108 FOUNDATION
        </div>
        <div style={{ fontSize: '1.15rem', fontWeight: 700, color: '#0f172a' }}>
          Transformation Ashanti Welfare
        </div>
        <div style={{ fontSize: '0.82rem', color: '#64748b' }}>
          Connecting Members. Strengthening Welfare.
        </div>
        <div className="splash-loader-track">
          <div className="splash-loader-bar" />
        </div>
      </div>
    );
  }

  const { member, summary, obligations, payments, advanceWallet = [] } = data;

  const timelineEvents = [
    ...obligations.map((o) => ({
      date: o.due_date?.slice(0, 10),
      title: `${o.obligation_type === 'program_levy' ? 'Program Levy' : 'Welfare Due'}: ${o.title}`,
      detail: `Due: ${formatGhc(o.amount_due)} | Paid: ${formatGhc(o.amount_paid)} | Bal: ${formatGhc(o.remaining)}`,
      status: o.status,
    })),
    ...payments.map((p) => ({
      date: p.payment_date?.slice(0, 10),
      title: `Payment (${p.payment_method}) — ${p.transaction_ref}`,
      detail: `Amount: ${formatGhc(p.amount)}${p.is_reversed ? ' (REVERSED)' : ''}`,
      status: p.is_reversed ? 'Overdue' : 'Paid',
    })),
  ].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  return (
    <div className="member-appshell">
      {/* Sticky Top App Bar */}
      <header className="member-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <img
            src="/logo.jpg"
            alt="Logo"
            style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover', border: '1.5px solid #fbbf24' }}
          />
          <div>
            <div style={{ fontSize: '0.78rem', fontWeight: 700, letterSpacing: '0.03em' }}>
              TRANSFORMATION ASHANTI 108 FOUNDATION
            </div>
            <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
              ● Member Portal • {member.member_number}
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: '0.4rem' }}>
          {onSwitchToWorkspace && (
            <button
              onClick={onSwitchToWorkspace}
              style={{ background: '#fbbf24', border: 'none', color: '#0f172a', borderRadius: 8, padding: '0.4rem 0.65rem', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
            >
              Executive View
            </button>
          )}
          <button
            onClick={onLogout}
            style={{ background: 'rgba(255,255,255,0.1)', border: 'none', color: '#fff', borderRadius: 8, padding: '0.4rem 0.65rem', fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer' }}
          >
            <LogOut size={14} /> Exit
          </button>
        </div>
      </header>

      <main className="member-body">
        {payMsg && (
          <div style={{ background: '#dcfce7', color: '#166534', padding: '0.65rem 1rem', borderRadius: 10, fontWeight: 600, fontSize: '0.88rem' }}>
            {payMsg}
          </div>
        )}

        {tab === 'dashboard' && (
          <>
            {/* Member Identity Card */}
            <div className="card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.85rem 1rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <img
                  src={member.avatar_url || `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(member.full_name)}&backgroundColor=0f5132`}
                  alt={member.full_name}
                  style={{ width: 44, height: 44, borderRadius: 12, objectFit: 'cover' }}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 'clamp(0.88rem, 3.6vw, 1rem)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {member.full_name}
                  </div>
                  <div style={{ fontSize: 'clamp(0.66rem, 2.6vw, 0.76rem)', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {member.member_number} • <span style={{ color: '#15803d', fontWeight: 600 }}>● {member.status}</span>
                    {user?.kind === 'staff' && (
                      <span style={{ color: '#0f5132', fontWeight: 600 }}> • {user.role === 'Super Admin' ? 'Super Admin' : user.position || 'Executive'}</span>
                    )}
                  </div>
                </div>
              </div>
              <button
                className="btn btn-primary"
                style={{ padding: '0.38rem 0.7rem', fontSize: '0.75rem', minHeight: 34, whiteSpace: 'nowrap', flexShrink: 0 }}
                onClick={() => {
                  setPayingOb({ id: null, title: 'Advance Credit / General Payment' });
                  setPayAmount('50');
                }}
              >
                Pay Ahead
              </button>
            </div>

            {/* ONE Unified Financial Summary Card */}
            {(() => {
              const welfareObs = obligations.filter((o) => o.obligation_type === 'welfare_due');
              const levyObs = obligations.filter((o) => o.obligation_type === 'program_levy');
              const welfareOut = welfareObs.reduce((s, o) => s + Number(o.remaining || 0), 0);
              const levyOut = levyObs.reduce((s, o) => s + Number(o.remaining || 0), 0);

              return (
                <div className="wallet-hero">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.4rem' }}>
                    <span style={{ fontSize: '0.72rem', letterSpacing: '0.08em', color: '#6ee7b7', fontWeight: 700 }}>
                      MY FINANCIAL SUMMARY
                    </span>
                    <span style={{ fontSize: '0.72rem', background: 'rgba(255,255,255,0.12)', padding: '0.15rem 0.5rem', borderRadius: 999 }}>
                      {member.member_number}
                    </span>
                  </div>
                  <div style={{ marginTop: '0.35rem' }}>
                    <div style={{ fontSize: '0.68rem', color: '#cbd5e1' }}>TOTAL OUTSTANDING</div>
                    <div style={{ fontSize: '1.6rem', fontWeight: 800, color: summary.outstanding > 0 ? '#fca5a5' : '#6ee7b7' }}>
                      {formatGhc(summary.outstanding)}
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.65rem', paddingTop: '0.6rem', borderTop: '1px solid rgba(255,255,255,0.12)', fontSize: '0.78rem' }}>
                    <div>
                      <div style={{ color: '#cbd5e1', fontSize: '0.68rem' }}>Total Payments Received</div>
                      <strong style={{ color: '#ffffff' }}>{formatGhc(summary.totalPaid)}</strong>
                    </div>
                    <div style={{ cursor: 'pointer' }} onClick={() => setShowWallet((v) => !v)}>
                      <div style={{ color: '#cbd5e1', fontSize: '0.68rem' }}>Available Advance Credit ▾</div>
                      <strong style={{ color: '#6ee7b7' }}>{formatGhc(summary.advanceCredit)}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.6rem', paddingTop: '0.6rem', borderTop: '1px solid rgba(255,255,255,0.12)', fontSize: '0.76rem' }}>
                    <div>
                      <span style={{ color: '#cbd5e1' }}>Welfare Dues: </span>
                      <strong style={{ color: welfareOut > 0 ? '#fca5a5' : '#6ee7b7' }}>{formatGhc(welfareOut)}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#cbd5e1' }}>Program Levies: </span>
                      <strong style={{ color: levyOut > 0 ? '#fca5a5' : '#6ee7b7' }}>{formatGhc(levyOut)}</strong>
                    </div>
                  </div>
                </div>
              );
            })()}

            {payingOb && (
              <div className="card" style={{ borderColor: 'var(--primary)', background: '#f0fdf4' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0, fontSize: '1rem' }}>Pay: {payingOb.title}</h3>
                  <button className="btn btn-outline" style={{ minHeight: 32, padding: '0.25rem 0.6rem' }} onClick={() => setPayingOb(null)}>Cancel</button>
                </div>
                <form onSubmit={handleMemberPay} className="form-grid" style={{ marginTop: '0.75rem' }}>
                  <div className="field"><label>Amount (GH₵)</label><input type="number" step="0.01" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required /></div>
                  <div className="field">
                    <label>Method</label>
                    <select value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                      <option>Mobile Money</option><option>Bank Transfer</option><option>Cash</option>
                    </select>
                  </div>
                  <div className="field"><label>MoMo / Reference</label><input placeholder="e.g. MOMO-12345" value={payRef} onChange={(e) => setPayRef(e.target.value)} /></div>
                  <div className="field"><button className="btn btn-primary" style={{ justifyContent: 'center' }}>Confirm Payment</button></div>
                </form>
              </div>
            )}

            {/* Compact Announcements Section */}
            {announcements.length > 0 && (
              <div className="card" style={{ padding: '0.85rem 1rem', borderLeft: '4px solid #fbbf24' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>📢 Announcements</span>
                  <span className="badge badge-ahead">{announcements.length} New</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {announcements.slice(0, 3).map((a) => (
                    <div key={a.id} style={{ fontSize: '0.8rem', borderTop: '1px solid #f1f5f9', paddingTop: '0.4rem' }}>
                      <div style={{ fontWeight: 600 }}>
                        {a.title} <span style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 400 }}>• {a.category} • {a.created_at?.slice(0, 10)}</span>
                      </div>
                      <div style={{ color: '#475569', marginTop: 2 }}>{a.message}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* My Contributions — Separated into Welfare Dues & Program Levies */}
            <div style={{ fontWeight: 700, fontSize: '1rem', marginTop: '0.25rem' }}>
              My Contributions
            </div>
            {(() => {
              const welfareObs = obligations.filter((o) => o.obligation_type === 'welfare_due');
              const levyObs = obligations.filter((o) => o.obligation_type === 'program_levy');
              const welfareOut = welfareObs.reduce((s, o) => s + Number(o.remaining || 0), 0);
              const levyOut = levyObs.reduce((s, o) => s + Number(o.remaining || 0), 0);

              const renderCard = (o, subtitle) => (
                <div key={o.id} className="card" style={{ padding: '0.9rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>{o.title}</div>
                    <div style={{ fontSize: '0.74rem', color: '#64748b', marginTop: 2 }}>{subtitle}</div>
                    <div style={{ fontSize: '0.73rem', color: '#475569', marginTop: 3 }}>
                      Starts: <strong>{o.start_date ? `${o.start_date.slice(0, 10)} ${o.start_time || '08:00'}` : 'Not set'}</strong> • Payment Deadline: <strong>{o.due_date?.slice(0, 10)} {o.deadline_time || '23:59'} GMT</strong>
                    </div>
                    <div style={{ fontSize: '0.8rem', marginTop: 4 }}>
                      Amount to Pay: <strong>{formatGhc(o.amount_due)}</strong> • Amount Paid: <strong>{formatGhc(o.amount_paid)}</strong> • Balance Remaining: <strong style={{ color: o.remaining > 0 ? '#dc2626' : '#15803d' }}>{formatGhc(o.remaining)}</strong>
                    </div>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.4rem', flexShrink: 0 }}>
                    {statusBadge(o.status)}
                    {o.remaining > 0 && (
                      <button
                        className="btn btn-primary"
                        style={{ padding: '0.3rem 0.75rem', fontSize: '0.78rem', minHeight: 32 }}
                        onClick={() => {
                          setPayingOb(o);
                          setPayAmount(String(o.remaining));
                        }}
                      >
                        Pay
                      </button>
                    )}
                  </div>
                </div>
              );

              return (
                <>
                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f5132', marginTop: '0.25rem' }}>
                    Welfare Dues ({welfareObs.length})
                  </div>
                  {welfareObs.length === 0 ? (
                    <div className="card" style={{ fontSize: '0.82rem', color: '#64748b' }}>No welfare dues assigned yet.</div>
                  ) : (
                    welfareObs.map((o) => renderCard(o, 'Regular welfare contribution'))
                  )}

                  <div style={{ fontWeight: 700, fontSize: '0.88rem', color: '#0f5132', marginTop: '0.25rem' }}>
                    Program Levies ({levyObs.length})
                  </div>
                  {levyObs.length === 0 ? (
                    <div className="card" style={{ fontSize: '0.82rem', color: '#64748b' }}>No program levies assigned yet.</div>
                  ) : (
                    levyObs.map((o) => renderCard(o, 'Your share of programme cost'))
                  )}

                  {/* My Advance Wallet History (shown only when tapped) */}
                  {showWallet && (
                    <div className="card" style={{ padding: '0.95rem 1rem', borderLeft: '4px solid #0369a1', marginTop: '0.25rem' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontWeight: 700, fontSize: '0.92rem' }}>My Advance Wallet History</span>
                        <button className="btn btn-outline" style={{ padding: '0.2rem 0.55rem', fontSize: '0.72rem', minHeight: 28 }} onClick={() => setShowWallet(false)}>Close</button>
                      </div>
                      <div style={{ display: 'flex', gap: '1rem', fontSize: '0.78rem', margin: '0.5rem 0', flexWrap: 'wrap' }}>
                        <span>Deposited: <strong>{formatGhc(summary.totalAdvanceDeposited || 0)}</strong></span>
                        <span>Used: <strong>{formatGhc(summary.totalAdvanceUsed || 0)}</strong></span>
                        <span>Remaining: <strong style={{ color: '#15803d' }}>{formatGhc(summary.advanceCredit)}</strong></span>
                      </div>
                      {advanceWallet.length === 0 ? (
                        <div style={{ fontSize: '0.78rem', color: '#64748b' }}>No advance wallet transactions yet.</div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                          {advanceWallet.map((w) => (
                            <div key={w.id} style={{ fontSize: '0.76rem', borderTop: '1px solid #f1f5f9', paddingTop: '0.35rem', display: 'flex', justifyContent: 'space-between' }}>
                              <div>
                                <strong>{formatGhc(w.amount)}</strong> • <code>{w.transactionRef || 'ADV'}</code>
                                <div style={{ color: '#64748b' }}>{w.notes || 'Advance credit'} • {w.createdAt?.slice(0, 10)}</div>
                              </div>
                              <div style={{ textAlign: 'right' }}>
                                <div>Bal: <strong>{formatGhc(w.remaining)}</strong></div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </>
        )}

        {tab === 'timeline' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Payment Timeline</h3>
            <div className="timeline">
              {timelineEvents.map((ev, idx) => (
                <div key={idx} className="timeline-item">
                  <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{ev.date}</div>
                  <div style={{ fontWeight: 600, fontSize: '0.9rem' }}>{ev.title} {statusBadge(ev.status)}</div>
                  <div style={{ fontSize: '0.82rem', color: '#475569' }}>{ev.detail}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'history' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>Payment History</h3>
            {payments.length === 0 ? (
              <p style={{ color: '#64748b' }}>No payments recorded yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                {payments.map((p) => (
                  <div key={p.id} style={{ padding: '0.7rem', border: '1px solid #e2e8f0', borderRadius: 8, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{formatGhc(p.amount)}</div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{p.payment_date?.slice(0, 10)} • {p.payment_method}</div>
                      <div style={{ fontSize: '0.72rem', color: '#64748b' }}><code>{p.transaction_ref}</code></div>
                    </div>
                    {p.is_reversed ? <span className="badge badge-overdue">Reversed</span> : <span className="badge badge-paid">Completed</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'profile' && (
          <div className="card">
            <h3 style={{ marginTop: 0 }}>My Profile</h3>
            <div style={{ display: 'grid', gap: '0.5rem', fontSize: '0.88rem' }}>
              <div><strong>Member Number:</strong> {member.member_number}</div>
              <div><strong>Full Name:</strong> {member.full_name}</div>
              <div><strong>Phone Number:</strong> {member.phone_number}</div>
              <div><strong>Platform:</strong> {member.platform}</div>
              <div><strong>Father&apos;s Name:</strong> {member.fathers_name || '—'}</div>
              <div><strong>Mother&apos;s Name:</strong> {member.mothers_name || '—'}</div>
              <div><strong>Spouse&apos;s Name:</strong> {member.spouses_name || '—'}</div>
              <div><strong>Date Registered:</strong> {member.date_registered?.slice(0, 10)}</div>
            </div>
            <h4 style={{ marginTop: '1rem', marginBottom: '0.4rem' }}>Registered Children</h4>
            {member.children.length === 0 ? (
              <p style={{ color: '#64748b', margin: 0 }}>No children listed.</p>
            ) : (
              <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
                {member.children.map((c) => (
                  <li key={c.id}>{c.child_name} (Age: {c.child_age ?? 'N/A'})</li>
                ))}
              </ul>
            )}

            <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid #e2e8f0' }}>
              <h4 style={{ margin: '0 0 0.5rem' }}>Request Profile Change</h4>
              {changeSent && (
                <div style={{ background: '#dcfce7', color: '#166534', padding: '0.5rem 0.75rem', borderRadius: 8, fontSize: '0.82rem', marginBottom: '0.6rem' }}>
                  {changeSent}
                </div>
              )}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await apiFetch('/members/me/profile-change-request', {
                    method: 'POST',
                    body: JSON.stringify({ details: changeText }),
                  });
                  setChangeSent(res.message);
                  setChangeText('');
                }}
                style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}
              >
                <div className="field">
                  <textarea
                    rows={2}
                    placeholder="Describe what needs to be updated (e.g. new phone number, spouse, child)..."
                    value={changeText}
                    onChange={(e) => setChangeText(e.target.value)}
                    required
                  />
                </div>
                <button className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
                  Submit Change Request
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      {/* Fixed Bottom Mobile App Navigation */}
      <nav className="member-bottom-nav">
        <button className={`bottom-nav-item ${tab === 'dashboard' ? 'active' : ''}`} onClick={() => setTab('dashboard')}>
          <Home size={20} /> Home
        </button>
        <button className={`bottom-nav-item ${tab === 'timeline' ? 'active' : ''}`} onClick={() => setTab('timeline')}>
          <Clock size={20} /> Timeline
        </button>
        <button className={`bottom-nav-item ${tab === 'history' ? 'active' : ''}`} onClick={() => setTab('history')}>
          <CreditCard size={20} /> History
        </button>
        <button className={`bottom-nav-item ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>
          <User size={20} /> Profile
        </button>
      </nav>
    </div>
  );
}
