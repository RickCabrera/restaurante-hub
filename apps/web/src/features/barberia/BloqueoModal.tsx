import { useState } from 'react';
import clsx from 'clsx';
import { Button, Input, Modal, toast } from '@/ui';
import { bapi } from './api';

const MOTIVOS = ['Comida', 'Permiso', 'Cita médica', 'Capacitación'];

export function BloqueoModal({ dia, barberos, onClose, onDone }: { dia: string; barberos: { id: string; nombre: string; color: string }[]; onClose: () => void; onDone: () => void }) {
  const [barberoId, setBarberoId] = useState(barberos[0]?.id ?? '');
  const [fecha, setFecha] = useState(dia);
  const [de, setDe] = useState('14:00');
  const [a, setA] = useState('15:00');
  const [motivo, setMotivo] = useState('Comida');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      const r = await bapi.post<{ citasEnConflicto: string[] }>('/bloqueos', { barberoId, dia: fecha, de, a, motivo });
      if (r.citasEnConflicto.length) toast.warning('Horario bloqueado', `Ojo: ya había ${r.citasEnConflicto.length} cita(s) en ese rango (${r.citasEnConflicto.join(', ')}). Reagéndalas si hace falta.`);
      else toast.success('Horario bloqueado', 'El bot ya no ofrecerá ese rango.');
      onDone();
    } catch (e) {
      toast.fromError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Bloquear horario" size="sm" footer={<Button block size="lg" loading={busy} disabled={!barberoId || de >= a} onClick={go}>Bloquear</Button>}>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {barberos.map((b) => (
            <button key={b.id} type="button" onClick={() => setBarberoId(b.id)} className={clsx('chip h-9 px-3 text-sm', barberoId === b.id ? 'bg-brand text-white' : 'bg-surface-sunken')}>
              <span className="mr-1 inline-block h-2.5 w-2.5 rounded-full" style={{ background: b.color }} /> {b.nombre}
            </button>
          ))}
        </div>
        <Input label="Día" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        <div className="grid grid-cols-2 gap-2">
          <Input label="De" type="time" step={900} value={de} onChange={(e) => setDe(e.target.value)} />
          <Input label="A" type="time" step={900} value={a} onChange={(e) => setA(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {MOTIVOS.map((m) => (
            <button key={m} type="button" onClick={() => setMotivo(m)} className={clsx('chip h-8 px-3 text-sm', motivo === m ? 'bg-ink text-surface' : 'bg-surface-sunken')}>{m}</button>
          ))}
        </div>
        <Input label="Motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </div>
    </Modal>
  );
}
