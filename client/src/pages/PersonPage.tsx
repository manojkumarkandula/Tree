import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Network } from 'lucide-react';
import { useApp } from '../store';
import { ProfileContent } from '../components/Profile';
import { Empty } from '../components/ui';
import { LoadState } from './LoadState';

export function PersonPage() {
  const { id } = useParams();
  const { data, graph } = useApp();
  const nav = useNavigate();
  if (!data) return <LoadState />;
  const p = id ? graph.get(id) : null;
  if (!p) return <Empty title="Person not found">This profile may have been removed, merged, or not yet downloaded to this device.</Empty>;
  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-5 py-4 sm:py-6">
      <div className="flex items-center justify-between mb-3">
        <button className="btn-ghost btn-sm -ml-2" onClick={() => (history.length > 1 ? nav(-1) : nav('/'))}><ArrowLeft size={16} /> Back</button>
        <Link to={`/?focus=${p.id}`} className="btn-outline btn-sm"><Network size={15} /> Show in tree</Link>
      </div>
      <div className="card p-5 sm:p-7"><ProfileContent person={p} /></div>
    </div>
  );
}
