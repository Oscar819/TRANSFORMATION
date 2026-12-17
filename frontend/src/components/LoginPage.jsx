import { useState } from 'react';
import { apiFetch } from '../api';

export default function LoginPage({ onLogin }) {
  const [mode, setMode] = useState('member-pin'); // 'member-pin' | 'member-otp' | 'staff' | 'register'
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);

  // Self-registration (3-step wizard)
  const [regStep, setRegStep] = useState(1);
  const [reg, setReg] = useState({
    fullName: '',
    phoneNumber: '',
    platform: 'WhatsApp',
    pin: '',
    fathersName: '',
    mothersName: '',
    spousesName: '',
    children: [{ childName: '', childAge: '' }],
    paymentMethod: 'Mobile Money',
    paymentReference: '',
  });

  // Staff
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');

  // Member PIN
  const [memberNumber, setMemberNumber] = useState('');
  const [pin, setPin] = useState('');

  // Member OTP
  const [phoneNumber, setPhoneNumber] = useState('');
  const [otp, setOtp] = useState('');
  const [otpRequested, setOtpRequested] = useState(false);
  const [simulatedOtp, setSimulatedOtp] = useState('');

  async function handleStaffLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/auth/staff/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      onLogin(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handlePinLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/auth/member/pin-login', {
        method: 'POST',
        body: JSON.stringify({ memberNumber, pin }),
      });
      onLogin(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleRequestOtp(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/auth/member/otp/request', {
        method: 'POST',
        body: JSON.stringify({ phoneNumber }),
      });
      setOtpRequested(true);
      setSimulatedOtp(data.simulatedOtp);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleVerifyOtp(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await apiFetch('/auth/member/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ phoneNumber, otp }),
      });
      onLogin(data.token, data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleSelfRegister(e) {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setLoading(true);
    try {
      const data = await apiFetch('/members/self-register', {
        method: 'POST',
        body: JSON.stringify({ ...reg, registrationFee: 20 }),
      });
      setSuccessMsg(
        `Your registration has been submitted successfully and is awaiting executive approval.\n\nYour Member ID: ${data.member.member_number}\n\nYou will be able to access your member account once your registration has been approved.`
      );
      setRegStep(1);
      setReg({ fullName: '', phoneNumber: '', platform: 'WhatsApp', pin: '', fathersName: '', mothersName: '', spousesName: '', children: [{ childName: '', childAge: '' }], paymentMethod: 'Mobile Money', paymentReference: '' });
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card" style={{ maxWidth: 380, padding: '1.6rem' }}>
        <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
          <img src="/logo.jpg" alt="Transformation 108 Foundation" style={{ width: 58, height: 58, borderRadius: '50%', objectFit: 'cover', border: '2px solid #0f5132', marginBottom: '0.4rem' }} />
          <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#0f5132', letterSpacing: '0.1em' }}>
            TRANSFORMATION 108 FOUNDATION
          </div>
          <h1 style={{ margin: '0.2rem 0 0', fontSize: '1.2rem', fontWeight: 700 }}>
            Transformation Ashanti Welfare
          </h1>
        </div>

        <div className="tabs">
          <button
            type="button"
            className={`tab-btn ${mode === 'member-pin' ? 'active' : ''}`}
            onClick={() => { setMode('member-pin'); setError(''); }}
          >
            Member ID + PIN
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'member-otp' ? 'active' : ''}`}
            onClick={() => { setMode('member-otp'); setError(''); }}
          >
            Phone + OTP
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'staff' ? 'active' : ''}`}
            onClick={() => { setMode('staff'); setError(''); setSuccessMsg(''); }}
          >
            Executive
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
            onClick={() => { setMode('register'); setError(''); setSuccessMsg(''); }}
          >
            Register
          </button>
        </div>

        {error && (
          <div style={{ background: '#fee2e2', color: '#991b1b', padding: '0.65rem', borderRadius: 8, fontSize: '0.85rem', marginBottom: '1rem' }}>
            {error}
          </div>
        )}
        {successMsg && (
          <div style={{ background: '#dcfce7', color: '#166534', padding: '0.65rem', borderRadius: 8, fontSize: '0.85rem', marginBottom: '1rem' }}>
            {successMsg}
          </div>
        )}

        {mode === 'member-pin' && (
          <form onSubmit={handlePinLogin} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div className="field">
              <label>Unique Member Number</label>
              <input
                placeholder="e.g. TAW-0001"
                value={memberNumber}
                onChange={(e) => setMemberNumber(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Personal PIN</label>
              <input
                type="password"
                placeholder="4-digit PIN (demo: 1234)"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                required
              />
            </div>
            <button className="btn btn-primary" disabled={loading} style={{ justifyContent: 'center' }}>
              {loading ? 'Signing in...' : 'Sign In to Member Portal'}
            </button>
          </form>
        )}

        {mode === 'member-otp' && (
          <form
            onSubmit={otpRequested ? handleVerifyOtp : handleRequestOtp}
            style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}
          >
            <div className="field">
              <label>Registered Phone Number</label>
              <input
                placeholder="e.g. 0244000101"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                disabled={otpRequested}
                required
              />
            </div>

            {otpRequested && (
              <>
                <div style={{ background: '#fef3c7', color: '#92400e', padding: '0.65rem', borderRadius: 8, fontSize: '0.8rem' }}>
                  <strong>Simulated OTP (Prototype):</strong> {simulatedOtp}
                  <div style={{ fontSize: '0.72rem', marginTop: 2 }}>
                    No real SMS provider is connected in this prototype.
                  </div>
                </div>
                <div className="field">
                  <label>Enter 6-Digit Verification Code</label>
                  <input
                    placeholder="6-digit OTP"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value)}
                    required
                  />
                </div>
              </>
            )}

            <button className="btn btn-primary" disabled={loading} style={{ justifyContent: 'center' }}>
              {loading ? 'Please wait...' : otpRequested ? 'Verify & Sign In' : 'Send Simulated OTP'}
            </button>
            {otpRequested && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => { setOtpRequested(false); setOtp(''); setSimulatedOtp(''); }}
                style={{ justifyContent: 'center' }}
              >
                Use Different Number
              </button>
            )}
          </form>
        )}

        {mode === 'staff' && (
          <form onSubmit={handleStaffLogin} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div className="field">
              <label>Username</label>
              <input
                placeholder="superadmin or exec1"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Password</label>
              <input
                type="password"
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <button className="btn btn-primary" disabled={loading} style={{ justifyContent: 'center' }}>
              {loading ? 'Signing in...' : 'Sign In as Executive / Admin'}
            </button>
          </form>
        )}

        {mode === 'register' && (
          <form onSubmit={handleSelfRegister} style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', fontWeight: 700, color: '#0f5132', background: '#f0fdf4', padding: '0.45rem 0.7rem', borderRadius: 8 }}>
              <span style={{ opacity: regStep === 1 ? 1 : 0.45 }}>1. Personal</span>
              <span style={{ opacity: regStep === 2 ? 1 : 0.45 }}>2. Family &amp; Children</span>
              <span style={{ opacity: regStep === 3 ? 1 : 0.45 }}>3. Pay GH₵20</span>
            </div>

            {regStep === 1 && (
              <>
                <div className="field"><label>Full Name *</label><input value={reg.fullName} onChange={(e) => setReg({ ...reg, fullName: e.target.value })} required /></div>
                <div className="field"><label>Phone Number *</label><input value={reg.phoneNumber} onChange={(e) => setReg({ ...reg, phoneNumber: e.target.value })} required /></div>
                <div className="field"><label>Platform</label><input value={reg.platform} onChange={(e) => setReg({ ...reg, platform: e.target.value })} /></div>
                <div className="field"><label>Create 4-Digit PIN *</label><input type="password" value={reg.pin} onChange={(e) => setReg({ ...reg, pin: e.target.value })} required /></div>
                <button type="button" className="btn btn-primary" style={{ justifyContent: 'center' }} onClick={() => { if (!reg.fullName || !reg.phoneNumber || !reg.pin) return setError('Please fill Name, Phone, and PIN'); setError(''); setRegStep(2); }}>
                  Next: Family Details →
                </button>
              </>
            )}

            {regStep === 2 && (
              <>
                <div className="field"><label>Father&apos;s Name</label><input value={reg.fathersName} onChange={(e) => setReg({ ...reg, fathersName: e.target.value })} /></div>
                <div className="field"><label>Mother&apos;s Name</label><input value={reg.mothersName} onChange={(e) => setReg({ ...reg, mothersName: e.target.value })} /></div>
                <div className="field"><label>Spouse&apos;s Name</label><input value={reg.spousesName} onChange={(e) => setReg({ ...reg, spousesName: e.target.value })} /></div>
                {reg.children.map((c, idx) => (
                  <div key={idx} style={{ display: 'flex', gap: '0.4rem' }}>
                    <div className="field" style={{ flex: 2 }}><label>Child {idx + 1} Name</label><input value={c.childName} onChange={(e) => { const next = [...reg.children]; next[idx] = { ...next[idx], childName: e.target.value }; setReg({ ...reg, children: next }); }} /></div>
                    <div className="field" style={{ flex: 1 }}><label>Age</label><input type="number" value={c.childAge} onChange={(e) => { const next = [...reg.children]; next[idx] = { ...next[idx], childAge: e.target.value }; setReg({ ...reg, children: next }); }} /></div>
                  </div>
                ))}
                <button type="button" className="btn btn-outline" style={{ fontSize: '0.78rem', minHeight: 34 }} onClick={() => setReg({ ...reg, children: [...reg.children, { childName: '', childAge: '' }] })}>
                  + Add Child
                </button>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="button" className="btn btn-outline" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setRegStep(1)}>← Back</button>
                  <button type="button" className="btn btn-primary" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setRegStep(3)}>Next: Payment →</button>
                </div>
              </>
            )}

            {regStep === 3 && (
              <>
                <div style={{ background: '#fef3c7', color: '#92400e', padding: '0.55rem 0.7rem', borderRadius: 8, fontSize: '0.78rem' }}>
                  <strong>Registration Fee: GH₵20.00</strong> — Pay via MoMo/Cash and enter your reference below.
                </div>
                <div className="field">
                  <label>GH₵20 Payment Method *</label>
                  <select value={reg.paymentMethod} onChange={(e) => setReg({ ...reg, paymentMethod: e.target.value })}>
                    <option>Mobile Money</option><option>Cash</option><option>Bank Transfer</option>
                  </select>
                </div>
                <div className="field"><label>Payment Reference / Receipt # *</label><input placeholder="e.g. MOMO-884920" value={reg.paymentReference} onChange={(e) => setReg({ ...reg, paymentReference: e.target.value })} required /></div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="button" className="btn btn-outline" style={{ flex: 1, justifyContent: 'center' }} onClick={() => setRegStep(2)}>← Back</button>
                  <button className="btn btn-primary" disabled={loading} style={{ flex: 2, justifyContent: 'center' }}>
                    {loading ? 'Submitting...' : 'Pay GH₵20 & Submit'}
                  </button>
                </div>
              </>
            )}
          </form>
        )}

        <details style={{ marginTop: '1rem', paddingTop: '0.75rem', borderTop: '1px solid #e2e8f0', fontSize: '0.75rem', color: '#64748b' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Demo Credentials</summary>
          <div style={{ marginTop: '0.4rem', display: 'grid', gap: '0.2rem' }}>
            <div>Super Admin: <code>superadmin</code> / <code>Admin@108</code></div>
            <div>Executive: <code>exec1</code> / <code>Exec@108</code></div>
            <div>Member (PIN): <code>TAW-WHPR</code> / <code>1234</code></div>
            <div>Member (OTP): <code>0244000101</code></div>
          </div>
        </details>
      </div>
    </div>
  );
}
