import { motion } from 'framer-motion';
import { AlertCircle, ArrowUpRight, CheckCircle2 } from 'lucide-react';
import { Link } from 'react-router-dom';

export function PageHeading({ eyebrow, title, description, action }) {
  return (
    <div className="page-heading">
      <div><p className="page-eyebrow">{eyebrow}</p><h1>{title}</h1><p className="page-description">{description}</p></div>
      {action}
    </div>
  );
}

export function KpiCard({ label, value, note, icon: Icon, tone = 'indigo', delay = 0 }) {
  return (
    <motion.article className={`kpi-card tone-${tone}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay }}>
      <div className="kpi-top"><span>{label}</span><span className="kpi-icon"><Icon size={18} /></span></div>
      <strong className="kpi-value">{value}</strong>
      <span className="kpi-note">{note}</span>
    </motion.article>
  );
}

export function Panel({ title, subtitle, action, className = '', children }) {
  return (
    <motion.section className={`dashboard-panel ${className}`} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, delay: 0.08 }}>
      <div className="panel-heading"><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>{action}</div>
      {children}
    </motion.section>
  );
}

export function DashboardError({ message }) {
  return <div className="dashboard-error" role="alert"><AlertCircle size={18} /><span>{message}</span></div>;
}

export function LoadingDashboard() {
  return <div className="dashboard-loading"><span className="loading-spinner" /> Loading dashboard data…</div>;
}

export function QuickAction({ href, icon: Icon, label, detail }) {
  return <Link className="quick-action" to={href}><span className="quick-action-icon"><Icon size={18} /></span><span><strong>{label}</strong><small>{detail}</small></span><ArrowUpRight size={16} /></Link>;
}

export function StatusChip({ status }) {
  const normalized = (status || 'Not checked in').toLowerCase().replaceAll('_', ' ');
  const ready = ['present', 'late', 'half day'].includes(normalized);
  return <span className={`status-chip${ready ? ' status-success' : ''}`}><CheckCircle2 size={13} />{normalized}</span>;
}
