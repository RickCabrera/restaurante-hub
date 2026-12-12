// Ajustes: TODO lo que se adapta antes de una visita (nombre, logo, colores, servicios, precios, barberos) en un solo lugar.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Copy, LogOut, Plus, RefreshCw, Save } from 'lucide-react';
import { Button, ErrorState, Input, PageLoader, Tabs, Textarea, Toggle, confirm, toast } from '@/ui';
import { bapi, useBarberia } from './api';
import { useConfig, type ConfigResp } from './hooks';
import { Logo } from './BarberiaLayout';
import type { Barbero, HorarioSemanal, Producto, Servicio } from './types';
import { aCentavos, DIAS, money } from './util';

type Tab = 'negocio' | 'catalogo' | 'barberos' | 'whatsapp' | 'demo';

export function ConfigPage() {
  const q = useConfig();
  const usuario = useBarberia((s) => s.usuario);
  const salir = useBarberia((s) => s.salir);
  const nav = useNavigate();
  const [tab, setTab] = useState<Tab>('negocio');
  if (q.isLoading) return <PageLoader />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data!;
  const dueno = usuario?.rol === 'DUENO';
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <h1 className="text-xl font-bold">Ajustes</h1>
        <button className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-sm text-ink-mute hover:bg-surface-sunken lg:hidden" onClick={() => { salir(); nav('/barberia/login'); }}><LogOut className="h-4 w-4" /> Salir</button>
      </div>
      {!dueno && <p className="rounded-xl bg-info/10 p-3 text-sm text-info">Solo el dueño puede cambiar estos datos. Entra con la cuenta del dueño para editarlos.</p>}
      <div className="-mx-1 overflow-x-auto px-1">
        <Tabs value={tab} onChange={setTab} items={[
          { value: 'negocio', label: 'Negocio' },
          { value: 'catalogo', label: 'Servicios y precios' },
          { value: 'barberos', label: 'Barberos' },
          { value: 'whatsapp', label: 'WhatsApp' },
          ...(d.negocio.esDemo ? [{ value: 'demo' as const, label: 'Demo' }] : []),
        ]} />
      </div>
      <fieldset disabled={!dueno} className="contents">
        {tab === 'negocio' && <NegocioForm d={d} />}
        {tab === 'catalogo' && <Catalogo d={d} />}
        {tab === 'barberos' && <Barberos d={d} />}
        {tab === 'whatsapp' && <WhatsappInfo d={d} />}
        {tab === 'demo' && <Demo />}
      </fieldset>
    </div>
  );
}

function useGuardar() {
  const qc = useQueryClient();
  return async (fn: () => Promise<unknown>, ok = 'Guardado') => {
    try {
      await fn();
      toast.success(ok);
      await qc.invalidateQueries({ queryKey: ['barberia'] });
    } catch (e) {
      toast.fromError(e);
    }
  };
}

function NegocioForm({ d }: { d: ConfigResp }) {
  const guardar = useGuardar();
  const setNegocio = useBarberia((s) => s.setNegocio);
  const negocioSesion = useBarberia((s) => s.negocio);
  const [f, setF] = useState({
    nombre: d.negocio.nombre, logoUrl: d.negocio.logoUrl ?? '', colorPrimario: d.negocio.colorPrimario, colorAcento: d.negocio.colorAcento,
    telefono: d.negocio.telefono ?? '', direccion: d.negocio.direccion ?? '', mapsUrl: d.negocio.mapsUrl ?? '',
  });
  const [cfg, setCfg] = useState({ ...d.config, textos: { ...d.config.textos } });
  const [horario, setHorario] = useState<HorarioSemanal>(d.negocio.horario);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void guardar(async () => {
          await bapi.patch('/config/negocio', {
            ...f, logoUrl: f.logoUrl || null, telefono: f.telefono || null, direccion: f.direccion || null, mapsUrl: f.mapsUrl || null, horario,
            config: { limiteCancelHoras: Number(cfg.limiteCancelHoras), pasoMin: Number(cfg.pasoMin), anticipacionMin: Number(cfg.anticipacionMin), recordatorioHora: Number(cfg.recordatorioHora), textos: cfg.textos },
          });
          if (negocioSesion) setNegocio({ ...negocioSesion, nombre: f.nombre, logoUrl: f.logoUrl || null, colorPrimario: f.colorPrimario, colorAcento: f.colorAcento });
        });
      }}
    >
      <section className="card space-y-3 p-4">
        <div className="flex items-center gap-3">
          <Logo negocio={{ nombre: f.nombre, logoUrl: f.logoUrl || null, colorPrimario: f.colorPrimario, colorAcento: f.colorAcento }} size={56} />
          <div className="text-sm text-ink-mute">Así se ve tu marca en el panel, el login y el WhatsApp.</div>
        </div>
        <Input label="Nombre de la barbería" value={f.nombre} onChange={set('nombre')} />
        <Input label="Logo (URL de imagen, opcional)" value={f.logoUrl} onChange={set('logoUrl')} placeholder="https://…/logo.png" />
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="label">Color principal</span><input type="color" className="mt-1 h-11 w-full rounded-xl border border-line" value={f.colorPrimario} onChange={set('colorPrimario')} /></label>
          <label className="block"><span className="label">Color de acento</span><input type="color" className="mt-1 h-11 w-full rounded-xl border border-line" value={f.colorAcento} onChange={set('colorAcento')} /></label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input label="Teléfono" value={f.telefono} onChange={set('telefono')} />
          <Input label="Liga de Google Maps" value={f.mapsUrl} onChange={set('mapsUrl')} />
        </div>
        <Input label="Dirección" value={f.direccion} onChange={set('direccion')} />
      </section>

      <section className="card space-y-3 p-4">
        <p className="font-semibold">Horario del local <span className="text-sm font-normal text-ink-mute">(lo dice el bot)</span></p>
        <HorarioEditor value={horario} onChange={setHorario} />
      </section>

      <section className="card space-y-3 p-4">
        <p className="font-semibold">Reglas de la agenda</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Input label="Cancelar hasta (h antes)" type="number" min={0} value={cfg.limiteCancelHoras} onChange={(e) => setCfg({ ...cfg, limiteCancelHoras: Number(e.target.value) })} />
          <label className="block"><span className="label">Horarios cada</span>
            <select className="input mt-1" value={cfg.pasoMin} onChange={(e) => setCfg({ ...cfg, pasoMin: Number(e.target.value) })}>{[10, 15, 20, 30].map((v) => <option key={v} value={v}>{v} min</option>)}</select>
          </label>
          <Input label="Anticipación mínima (min)" type="number" min={0} value={cfg.anticipacionMin} onChange={(e) => setCfg({ ...cfg, anticipacionMin: Number(e.target.value) })} />
          <Input label="Recordatorio día antes (hora)" type="number" min={0} max={23} value={cfg.recordatorioHora} onChange={(e) => setCfg({ ...cfg, recordatorioHora: Number(e.target.value) })} />
        </div>
      </section>

      <section className="card space-y-3 p-4">
        <p className="font-semibold">Mensajes del bot</p>
        <Textarea label="Saludo ({negocio} se cambia por el nombre)" rows={3} value={cfg.textos.saludo} onChange={(e) => setCfg({ ...cfg, textos: { ...cfg.textos, saludo: e.target.value } })} />
        <Input label="Al pasar con una persona" value={cfg.textos.humano} onChange={(e) => setCfg({ ...cfg, textos: { ...cfg.textos, humano: e.target.value } })} />
        <Input label="Despedida" value={cfg.textos.despedida} onChange={(e) => setCfg({ ...cfg, textos: { ...cfg.textos, despedida: e.target.value } })} />
      </section>
      <Button type="submit" size="lg" icon={<Save className="h-4 w-4" />} className="w-full sm:w-auto">Guardar cambios</Button>
    </form>
  );
}

function HorarioEditor({ value, onChange }: { value: HorarioSemanal; onChange: (h: HorarioSemanal) => void }) {
  return (
    <div className="divide-y divide-line">
      {[1, 2, 3, 4, 5, 6, 0].map((d) => {
        const tramos = value[String(d)] ?? [];
        const abierto = tramos.length > 0;
        const setT = (t: { de: string; a: string }[]) => onChange({ ...value, [String(d)]: t });
        return (
          <div key={d} className="flex flex-wrap items-center gap-2 py-2 text-sm">
            <span className="w-24 font-medium">{DIAS[d]}</span>
            <Toggle checked={abierto} onChange={(v) => setT(v ? [{ de: '10:00', a: '20:00' }] : [])} />
            {abierto ? (
              tramos.map((t, i) => (
                <span key={i} className="flex items-center gap-1">
                  <input type="time" className="input h-9 w-[6.5rem]" value={t.de} onChange={(e) => setT(tramos.map((x, j) => (j === i ? { ...x, de: e.target.value } : x)))} aria-label="Desde" />
                  –
                  <input type="time" className="input h-9 w-[6.5rem]" value={t.a} onChange={(e) => setT(tramos.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} aria-label="Hasta" />
                  {tramos.length > 1 && <button type="button" className="px-1 text-danger" onClick={() => setT(tramos.filter((_, j) => j !== i))} aria-label="Quitar tramo">×</button>}
                </span>
              ))
            ) : (
              <span className="text-ink-mute">Descanso</span>
            )}
            {abierto && tramos.length < 3 && <button type="button" className="text-xs text-info underline" onClick={() => setT([...tramos, { de: '16:00', a: '20:00' }])}>+ tramo</button>}
          </div>
        );
      })}
    </div>
  );
}

function FilaItem({ item, conDuracion, onSave }: { item: { id?: string; nombre: string; precioCents: number; duracionMin?: number; activo?: boolean }; conDuracion: boolean; onSave: (v: { nombre: string; precioCents: number; duracionMin?: number; activo: boolean }) => Promise<void> }) {
  const [nombre, setNombre] = useState(item.nombre);
  const [precio, setPrecio] = useState(String(item.precioCents / 100));
  const [durMin, setDurMin] = useState(String(item.duracionMin ?? 30));
  const [activo, setActivo] = useState(item.activo ?? true);
  useEffect(() => {
    setNombre(item.nombre);
    setPrecio(String(item.precioCents / 100));
    setDurMin(String(item.duracionMin ?? 30));
    setActivo(item.activo ?? true);
  }, [item]);
  const cambiado = nombre !== item.nombre || aCentavos(precio) !== item.precioCents || (conDuracion && Number(durMin) !== item.duracionMin) || activo !== (item.activo ?? true);
  return (
    <div className={clsx('flex flex-wrap items-center gap-2 py-2', !activo && 'opacity-60')}>
      <input className="input h-10 min-w-0 flex-[2_1_10rem]" value={nombre} onChange={(e) => setNombre(e.target.value)} aria-label="Nombre" placeholder="Nombre" />
      <span className="flex items-center gap-1"><span className="text-sm text-ink-mute">$</span><input className="input h-10 w-24" inputMode="decimal" value={precio} onChange={(e) => setPrecio(e.target.value)} aria-label="Precio" /></span>
      {conDuracion && <span className="flex items-center gap-1"><input className="input h-10 w-16" inputMode="numeric" value={durMin} onChange={(e) => setDurMin(e.target.value)} aria-label="Duración en minutos" /><span className="text-sm text-ink-mute">min</span></span>}
      <Toggle checked={activo} onChange={setActivo} />
      <Button size="sm" disabled={!cambiado || nombre.trim().length < 2} onClick={() => onSave({ nombre: nombre.trim(), precioCents: aCentavos(precio), ...(conDuracion ? { duracionMin: Number(durMin) } : {}), activo })} icon={item.id ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}>
        {item.id ? 'Guardar' : 'Agregar'}
      </Button>
    </div>
  );
}

function Catalogo({ d }: { d: ConfigResp }) {
  const guardar = useGuardar();
  const nuevo = { nombre: '', precioCents: 0, duracionMin: 30 };
  const seccion = (titulo: string, items: (Servicio | Producto)[], tipo: 'servicio' | 'extra' | 'producto') => (
    <section className="card p-4">
      <p className="font-semibold">{titulo}</p>
      <p className="mb-1 text-xs text-ink-mute">{tipo === 'producto' ? 'Nombre y precio' : 'Nombre, precio y duración (los extras suman tiempo a la cita)'}</p>
      <div className="divide-y divide-line">
        {items.map((it) => (
          <FilaItem key={it.id} item={it} conDuracion={tipo !== 'producto'} onSave={(v) => guardar(() => bapi.patch(`/config/${tipo === 'producto' ? 'productos' : 'servicios'}/${it.id}`, v))} />
        ))}
        <FilaItem key={`nuevo-${items.length}`} item={nuevo} conDuracion={tipo !== 'producto'} onSave={(v) => guardar(() => bapi.post(`/config/${tipo === 'producto' ? 'productos' : 'servicios'}`, { ...v, ...(tipo !== 'producto' ? { esExtra: tipo === 'extra' } : {}) }), 'Agregado')} />
      </div>
    </section>
  );
  return (
    <div className="space-y-3">
      {seccion('Servicios', d.servicios, 'servicio')}
      {seccion('Extras', d.extras, 'extra')}
      {seccion('Productos de venta', d.productos, 'producto')}
      <p className="text-xs text-ink-mute">Para quitar algo, apágalo: deja de ofrecerse en el bot y en la caja, pero se conserva en el historial.</p>
    </div>
  );
}

function BarberoForm({ b, onSave }: { b: Partial<Barbero>; onSave: (v: Partial<Barbero>) => Promise<void> }) {
  const [f, setF] = useState({ nombre: b.nombre ?? '', color: b.color ?? '#2563EB', comisionTipo: b.comisionTipo ?? 'PORCENTAJE', comisionValor: b.comisionValor ?? 40, activo: b.activo ?? true });
  const [horario, setHorario] = useState<HorarioSemanal>(b.horario ?? Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [String(d), [{ de: '10:00', a: '20:00' }]])));
  const valorUI = f.comisionTipo === 'FIJO' ? f.comisionValor / 100 : f.comisionValor;
  return (
    <section className="card space-y-3 p-4">
      <div className="flex flex-wrap items-end gap-2">
        <input type="color" className="h-11 w-12 rounded-xl border border-line" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} aria-label="Color" />
        <Input label="Nombre" value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} className="flex-1" />
        <Toggle checked={f.activo} onChange={(v) => setF({ ...f, activo: v })} label="Activo" />
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block"><span className="label">Comisión</span>
          <select className="input mt-1 h-11" value={f.comisionTipo} onChange={(e) => setF({ ...f, comisionTipo: e.target.value as 'PORCENTAJE' | 'FIJO', comisionValor: e.target.value === 'FIJO' ? 8000 : 40 })}>
            <option value="PORCENTAJE">% por servicio</option>
            <option value="FIJO">$ fijo por servicio</option>
          </select>
        </label>
        <Input label={f.comisionTipo === 'FIJO' ? 'Monto ($)' : 'Porcentaje (%)'} inputMode="decimal" value={String(valorUI)} onChange={(e) => setF({ ...f, comisionValor: f.comisionTipo === 'FIJO' ? aCentavos(e.target.value) : Math.min(100, Number(e.target.value) || 0) })} className="w-36" />
        <span className="pb-3 text-sm text-ink-mute">{f.comisionTipo === 'FIJO' ? `${money(f.comisionValor)} por cada servicio` : `${f.comisionValor}% de servicios y extras`}</span>
      </div>
      <details>
        <summary className="cursor-pointer text-sm font-medium">Horario y días de descanso</summary>
        <div className="mt-2"><HorarioEditor value={horario} onChange={setHorario} /></div>
      </details>
      <Button icon={b.id ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />} disabled={f.nombre.trim().length < 2} onClick={() => onSave({ ...f, nombre: f.nombre.trim(), horario })}>{b.id ? 'Guardar' : 'Agregar barbero'}</Button>
    </section>
  );
}

function Barberos({ d }: { d: ConfigResp }) {
  const guardar = useGuardar();
  const [nuevo, setNuevo] = useState(false);
  return (
    <div className="space-y-3">
      {d.barberos.map((b) => <BarberoForm key={b.id} b={b} onSave={(v) => guardar(() => bapi.patch(`/config/barberos/${b.id}`, v))} />)}
      {nuevo ? (
        <BarberoForm b={{ orden: d.barberos.length }} onSave={(v) => guardar(async () => { await bapi.post('/config/barberos', { ...v, orden: d.barberos.length }); setNuevo(false); }, 'Barbero agregado')} />
      ) : (
        <Button variant="outline" icon={<Plus className="h-4 w-4" />} onClick={() => setNuevo(true)}>Nuevo barbero</Button>
      )}
    </div>
  );
}

function copiar(t: string) {
  void navigator.clipboard?.writeText(t).then(() => toast.success('Copiado'), () => toast.error('No se pudo copiar'));
}

function WhatsappInfo({ d }: { d: ConfigResp }) {
  const w = d.whatsapp;
  const guardar = useGuardar();
  const [pnid, setPnid] = useState(d.negocio.waPhoneNumberId ?? '');
  return (
    <div className="space-y-3">
      <section className="card space-y-2 p-4 text-sm">
        <p className="font-semibold">Número de este negocio</p>
        <p className="text-ink-soft">El <b>Phone number ID</b> de Meta del WhatsApp de la barbería. Los mensajes que lleguen a ese número se atienden con este bot (la plataforma puede tener varios negocios, cada uno con su número).</p>
        <div className="flex gap-2">
          <input className="input h-10 flex-1" value={pnid} onChange={(e) => setPnid(e.target.value.replace(/\D/g, ''))} placeholder="Ej. 123456789012345" aria-label="Phone number ID" inputMode="numeric" />
          <Button disabled={pnid === (d.negocio.waPhoneNumberId ?? '')} onClick={() => guardar(() => bapi.patch('/config/negocio', { waPhoneNumberId: pnid || null }))}>Guardar</Button>
        </div>
      </section>
      <section className="card space-y-2 p-4 text-sm">
        <p className="font-semibold">Conexión</p>
        <p>Estado: <b className={w.modo === 'conectado' ? 'text-ok' : 'text-warn'}>{w.modo === 'conectado' ? 'Conectado a Meta' : 'Simulador (falta el número)'}</b></p>
        <p className="text-ink-soft">Todo el bot ya funciona. Para que conteste en un número real solo falta darlo de alta en Meta (WhatsApp Business Cloud API) y poner estas variables en el servicio: <code>WHATSAPP_TOKEN</code>, <code>WHATSAPP_PHONE_NUMBER_ID</code>, <code>WHATSAPP_APP_SECRET</code> y <code>WHATSAPP_VERIFY_TOKEN</code>.</p>
        <div className="flex items-center gap-2 rounded-xl bg-surface-sunken p-2">
          <code className="min-w-0 flex-1 truncate text-xs">{w.webhookUrl}</code>
          <button type="button" onClick={() => copiar(w.webhookUrl)} className="grid h-8 w-8 place-items-center rounded-lg hover:bg-surface-raised" aria-label="Copiar URL del webhook"><Copy className="h-4 w-4" /></button>
        </div>
      </section>
      <section className="card space-y-3 p-4">
        <p className="font-semibold">Plantillas a registrar en Meta</p>
        <p className="text-sm text-ink-soft">Los recordatorios los inicia el negocio, así que Meta exige plantillas aprobadas. Categoría <b>Utilidad</b>, idioma <b>Español (MEX)</b>. Copia el texto tal cual:</p>
        {w.plantillas.map((p) => (
          <div key={p.nombre} className="rounded-xl border border-line p-3 text-sm">
            <div className="mb-1 flex items-center gap-2">
              <code className="font-semibold">{p.nombre}</code>
              <button type="button" className="ml-auto inline-flex items-center gap-1 text-xs text-info" onClick={() => copiar(p.cuerpo)}><Copy className="h-3.5 w-3.5" /> Copiar texto</button>
            </div>
            <p className="whitespace-pre-wrap">{p.cuerpo}</p>
            {p.botones.length > 0 && <p className="mt-1 text-xs text-ink-mute">Botones de respuesta rápida: {p.botones.map((b) => `“${b}”`).join(' y ')}</p>}
            <p className="mt-1 text-xs text-ink-mute">Ejemplo: {p.ejemplo.map((e, i) => `{{${i + 1}}} = ${e}`).join(' · ')}</p>
          </div>
        ))}
      </section>
    </div>
  );
}

function Demo() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const run = async (catalogo: boolean) => {
    if (!(await confirm({ title: catalogo ? '¿Restaurar TODA la demo?' : '¿Reiniciar la agenda de la demo?', description: catalogo ? 'Vuelve nombre, colores, servicios, precios y barberos a los de fábrica y regenera citas y cobros.' : 'Se borran las citas, cobros y conversaciones de prueba y se genera una agenda nueva para hoy con historial de una semana. Tu nombre, colores y precios se conservan.', confirmText: 'Reiniciar', danger: true }))) return;
    setBusy(true);
    try {
      const r = await bapi.post<{ citas: number; cobros: number }>('/config/reiniciar-demo', { catalogo });
      toast.success('Demo lista', `${r.citas} citas y ${r.cobros} cobros generados`);
      await qc.invalidateQueries({ queryKey: ['barberia'] });
    } catch (e) {
      toast.fromError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card space-y-3 p-4 text-sm">
      <p className="font-semibold">Modo demo</p>
      <p className="text-ink-soft">Este negocio es de demostración: sus datos no se mezclan con negocios reales. Antes de cada visita cambia el nombre, logo, colores y precios en “Negocio” y “Servicios”, y luego reinicia la agenda para que se vea viva con citas de hoy.</p>
      <div className="flex flex-wrap gap-2">
        <Button loading={busy} icon={<RefreshCw className="h-4 w-4" />} onClick={() => run(false)}>Reiniciar agenda de hoy</Button>
        <Button variant="outline" loading={busy} onClick={() => run(true)}>Restaurar de fábrica</Button>
      </div>
    </section>
  );
}
