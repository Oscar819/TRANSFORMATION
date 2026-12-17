import React from 'react';
import { ShieldCheck, Users, Coins, Clock, ArrowRight } from 'lucide-react';

export default function LandingPage({ onGetStarted }) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: '#f8fafc' }}>
      <header style={{ background: '#0f291e', color: '#fff', padding: '0.85rem 1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <img src="/public/logo.jpg" alt="Transformation 108 Foundation" style={{ width: 42, height: 42, borderRadius: '50%', objectFit: 'cover', border: '2px solid #fbbf24' }} />
          <div>
            <div style={{ fontSize: '0.72rem', letterSpacing: '0.1em', color: '#fbbf24', fontWeight: 700 }}>
              TRANSFORMATION 108 FOUNDATION
            </div>
            <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>Transformation Ashanti Welfare</div>
          </div>
        </div>
        <button className="btn btn-primary" style={{ background: '#fbbf24', color: '#0f291e' }} onClick={onGetStarted}>
          Portal Sign In <ArrowRight size={16} />
        </button>
      </header>

      <section style={{ background: 'linear-gradient(135deg, #0f291e 0%, #14532d 100%)', color: '#fff', padding: '3.5rem 1.5rem', textAlign: 'center' }}>
        <div style={{ maxWidth: 760, margin: '0 auto' }}>
          <h1 style={{ fontSize: '2.1rem', margin: '0 0 0.85rem', lineHeight: 1.2 }}>
            Transparent Welfare, Dues &amp; Community Program Management
          </h1>
          <p style={{ fontSize: '1.05rem', color: '#cbd5e1', margin: '0 0 1.75rem' }}>
            Supporting members of TRANSFORMATION 108 FOUNDATION with clear contribution tracking,
            fair program levies, advance payment credits, and instant member portal access.
          </p>
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="btn btn-primary" style={{ background: '#fbbf24', color: '#0f291e', padding: '0.75rem 1.4rem' }} onClick={onGetStarted}>
              Member &amp; Executive Login <ArrowRight size={17} />
            </button>
          </div>
        </div>
      </section>

      <section style={{ padding: '2.5rem 1.5rem', maxWidth: 1050, margin: '0 auto', width: '100%' }}>
        <div className="card-grid">
          <div className="card">
            <Users size={24} color="#0f5132" />
            <h3 style={{ margin: '0.6rem 0 0.35rem' }}>Unique Member IDs</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>
              Every member receives a private, non-guessable Member ID and PIN or Phone OTP access.
            </p>
          </div>
          <div className="card">
            <Coins size={24} color="#0f5132" />
            <h3 style={{ margin: '0.6rem 0 0.35rem' }}>Fair Program Levies</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>
              Program costs are split accurately to the pesewa across participating members.
            </p>
          </div>
          <div className="card">
            <Clock size={24} color="#0f5132" />
            <h3 style={{ margin: '0.6rem 0 0.35rem' }}>Payment Timeline</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>
              Members view dues, deadlines, partial payments, and advance credits in real time.
            </p>
          </div>
          <div className="card">
            <ShieldCheck size={24} color="#0f5132" />
            <h3 style={{ margin: '0.6rem 0 0.35rem' }}>Full Audit Trail</h3>
            <p style={{ margin: 0, fontSize: '0.88rem', color: '#64748b' }}>
              Every registration, payment, and reversal is permanently logged for accountability.
            </p>
          </div>
        </div>
      </section>

      <footer style={{ marginTop: 'auto', textAlign: 'center', padding: '1.25rem', fontSize: '0.82rem', color: '#64748b', borderTop: '1px solid #e2e8f0' }}>
        © {new Date().getFullYear()} TRANSFORMATION 108 FOUNDATION — Transformation Ashanti Welfare
      </footer>
    </div>
  );
}
