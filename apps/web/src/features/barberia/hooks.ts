import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from '@/ui';
import { bapi } from './api';
import type { Barbero, Cita, EstadoCita, HorarioSemanal, Producto, Servicio } from './types';

export interface ConfigResp {
  negocio: {
    id: string; nombre: string; slug: string; logoUrl: string | null; colorPrimario: string; colorAcento: string; telefono: string | null; direccion: string | null; mapsUrl: string | null;
    horario: HorarioSemanal; waPhoneNumberId: string | null; esDemo: boolean; config: Record<string, unknown>;
  };
  config: { limiteCancelHoras: number; pasoMin: number; anticipacionMin: number; recordatorioHora: number; textos: { saludo: string; despedida: string; humano: string }; whatsappRecepcion: string | null };
  horarioTexto: string;
  barberos: Barbero[];
  servicios: Servicio[];
  extras: Servicio[];
  productos: Producto[];
  usuarios: { id: string; nombre: string; email: string; rol: string; activo: boolean }[];
  whatsapp: {
    modo: 'simulador' | 'conectado'; phoneNumberId: string | null; webhookUrl: string; verifyTokenConfigurado: boolean;
    plantillas: { nombre: string; categoria: string; idioma: string; cuerpo: string; botones: string[]; ejemplo: string[] }[];
  };
}

export function useConfig() {
  return useQuery({ queryKey: ['barberia', 'config'], queryFn: () => bapi.get<ConfigResp>('/config'), staleTime: 60_000 });
}

/** Cambiar el estado de una cita con un toque. */
export function useEstadoCita() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, estado }: { id: string; estado: EstadoCita }) => bapi.patch<Cita>(`/citas/${id}/estado`, { estado }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['barberia', 'agenda'] });
      void qc.invalidateQueries({ queryKey: ['barberia', 'caja'] });
    },
    onError: (e) => toast.fromError(e),
  });
}
