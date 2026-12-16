import { useMemo, useState } from 'react';
import { Plus, Search, Star, Trash2, Edit2, Play } from 'lucide-react';
import type { DeviceGroup, DeviceRecord } from '../types';

const GROUPS: Array<'Todos' | DeviceGroup> = [
  'Todos',
  'Administración',
  'Oficina',
  'Soporte técnico',
  'Servidores',
  'Usuarios',
  'Otros',
];

interface AddressBookViewProps {
  devices: DeviceRecord[];
  myDeviceId: string;
  onRefresh: () => void;
  onConnect: (targetId: string) => void;
  onToggleFavorite: (device: DeviceRecord) => void;
}

export function AddressBookView({
  devices,
  myDeviceId,
  onRefresh,
  onConnect,
  onToggleFavorite,
}: AddressBookViewProps) {
  const [groupFilter, setGroupFilter] = useState<'Todos' | DeviceGroup>('Todos');
  const [statusFilter, setStatusFilter] = useState<'all' | 'online' | 'favorites'>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<DeviceRecord> | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return devices.filter((d) => {
      if (d.id === myDeviceId) return false;
      if (groupFilter !== 'Todos' && d.group_name !== groupFilter) return false;
      if (statusFilter === 'online' && !d.online) return false;
      if (statusFilter === 'favorites' && !d.favorite) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hay = `${d.name} ${d.id} ${d.ip} ${d.owner_user} ${d.os} ${d.description}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [devices, myDeviceId, groupFilter, statusFilter, search]);

  const openNewModal = () => {
    setFormError(null);
    setEditing({
      id: '',
      name: '',
      ip: '',
      owner_user: '',
      os: 'Windows 11',
      group_name: 'Oficina',
      description: '',
      favorite: false,
    });
    setModalOpen(true);
  };

  const openEditModal = (device: DeviceRecord) => {
    setFormError(null);
    setEditing({ ...device });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setFormError(null);
    try {
      const res = await fetch('/api/devices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editing),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || 'No se pudo guardar el equipo.');
      } else {
        setModalOpen(false);
        onRefresh();
      }
    } catch {
      setFormError('Error de red al guardar.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await fetch(`/api/devices/${encodeURIComponent(id)}`, { method: 'DELETE' });
    onRefresh();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Libreta de equipos
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Organizá computadoras por grupo y consultá su estado online/offline en tiempo real.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewModal}
          style={{ backgroundColor: 'var(--rd-accent)' }}
          className="px-4 py-2 rounded-lg text-xs font-semibold text-white hover:opacity-95 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Agregar equipo
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          {GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGroupFilter(g)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                groupFilter === g
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2.5">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {[
              { id: 'all' as const, label: 'Todos' },
              { id: 'online' as const, label: 'En línea' },
              { id: 'favorites' as const, label: 'Favoritos' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStatusFilter(s.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                  statusFilter === s.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar nombre, ID o IP..."
              className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 w-56 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No hay equipos en esta vista. Registrá un equipo manualmente o conectá una estación con RemoteDesk.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 font-medium">Equipo</th>
                <th className="py-3 px-4 font-medium">ID RemoteDesk</th>
                <th className="py-3 px-4 font-medium">Grupo</th>
                <th className="py-3 px-4 font-medium">Usuario / SO</th>
                <th className="py-3 px-4 font-medium">IP / Última conexión</th>
                <th className="py-3 px-4 font-medium">Estado</th>
                <th className="py-3 px-4 font-medium text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {filtered.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleFavorite(d)}
                        className="text-slate-400 hover:text-amber-500 cursor-pointer"
                        aria-label="Alternar favorito"
                      >
                        <Star className={`w-3.5 h-3.5 ${d.favorite ? 'fill-amber-500 text-amber-500' : ''}`} />
                      </button>
                      <div>
                        <div className="font-medium text-slate-900 dark:text-slate-100">{d.name}</div>
                        {d.description && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                            {d.description}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300">{d.id}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{d.group_name}</td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                    <div>{d.owner_user || '—'}</div>
                    <div className="text-[11px] text-slate-400">{d.os || 'Desconocido'}</div>
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    <div>{d.ip || '—'}</div>
                    <div className="text-[11px]">
                      {d.last_seen_at ? new Date(d.last_seen_at).toLocaleString('es-AR') : 'Nunca'}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`font-medium ${
                        d.online ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      {d.online ? 'En línea' : 'Desconectado'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!d.online}
                        onClick={() => onConnect(d.id)}
                        title="Conectar"
                        className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
                        Conectar
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(d)}
                        title="Editar"
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(d.id)}
                        title="Eliminar"
                        className="p-1.5 rounded-md text-slate-500 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {modalOpen && editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-xl"
          >
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {devices.some((x) => x.id === editing.id) ? 'Editar equipo' : 'Registrar equipo en la libreta'}
            </h2>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  ID de RemoteDesk
                </label>
                <input
                  type="text"
                  required
                  value={editing.id || ''}
                  onChange={(e) => setEditing({ ...editing, id: e.target.value })}
                  placeholder="482-910-374"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Nombre</label>
                <input
                  type="text"
                  required
                  value={editing.name || ''}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="PC Recepción"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Grupo</label>
                  <select
                    value={editing.group_name || 'Otros'}
                    onChange={(e) => setEditing({ ...editing, group_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    {GROUPS.filter((g) => g !== 'Todos').map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Dirección IP</label>
                  <input
                    type="text"
                    value={editing.ip || ''}
                    onChange={(e) => setEditing({ ...editing, ip: e.target.value })}
                    placeholder="192.168.1.50"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Usuario</label>
                  <input
                    type="text"
                    value={editing.owner_user || ''}
                    onChange={(e) => setEditing({ ...editing, owner_user: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Sistema operativo</label>
                  <input
                    type="text"
                    value={editing.os || ''}
                    onChange={(e) => setEditing({ ...editing, os: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Descripción</label>
                <input
                  type="text"
                  value={editing.description || ''}
                  onChange={(e) => setEditing({ ...editing, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                />
              </div>
            </div>

            {formError && <p className="text-xs text-red-500">{formError}</p>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                style={{ backgroundColor: 'var(--rd-accent)' }}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white cursor-pointer"
              >
                {saving ? 'Guardando...' : 'Guardar equipo'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
