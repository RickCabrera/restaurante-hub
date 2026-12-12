// Fase 2: copia cada barbería del schema "barberia" (servicio de la Fase 1) a las tablas unificadas.
// - Idempotente: si el negocio ya existe en business (mismo id o slug) no hace nada.
// - Solo COPIA: el schema "barberia" queda intacto (el servicio de la Fase 1 sigue funcionando como respaldo).
// - Conserva los mismos ids, así las referencias entre tablas no cambian.
import type { Pool } from 'pg';

export async function migrarBarberiaUnificada(pool: Pool): Promise<Record<string, number> | null> {
  const ex = await pool.query<{ t: string | null }>(`select to_regclass('barberia.negocio')::text as t`);
  if (!ex.rows[0]?.t) return null;
  const negocios = await pool.query<{ id: string; slug: string; nombre: string }>('select id, slug, nombre from barberia.negocio order by created_at');
  const total: Record<string, number> = {};
  for (const n of negocios.rows) {
    const ya = await pool.query('select 1 from business where id = $1 or slug = $2', [n.id, n.slug]);
    if (ya.rowCount) continue;
    const c = await pool.connect();
    try {
      await c.query('begin');
      const q = async (nombre: string, sql: string) => {
        const r = await c.query(sql, [n.id]);
        total[nombre] = (total[nombre] ?? 0) + (r.rowCount ?? 0);
      };
      await q('negocios', `
        insert into business (id, name, slug, logo_url, primary_color, accent_color, timezone, currency, phone, address, maps_url, horario, config_giro, es_demo,
                              folio_counters, tipo_negocio, settings, created_at, updated_at)
        select id, nombre, slug, logo_url, color_primario, color_acento, zona_horaria, 'MXN', telefono, direccion, maps_url, horario, config, es_demo,
               folios, 'barberia', '{"modules":{"requisitions":false,"delivery":false,"pos":false}}'::jsonb, created_at, now()
          from barberia.negocio where id = $1`);
      await q('usuarios', `
        insert into app_user (id, business_id, name, email, password_hash, role, active, created_at, updated_at)
        select id, negocio_id, nombre, email, password_hash,
               (case rol::text when 'DUENO' then 'OWNER' when 'RECEPCION' then 'CASHIER' else 'WAITER' end)::role, activo, created_at, now()
          from barberia.usuario where negocio_id = $1`);
      await q('barberos', `
        insert into brb_barbero (id, business_id, nombre, color, horario, comision_tipo, comision_valor, orden, activo, created_at)
        select id, negocio_id, nombre, color, horario, comision_tipo::text::brb_tipo_comision, comision_valor, orden, activo, created_at
          from barberia.barbero where negocio_id = $1`);
      await q('servicios', `
        insert into brb_servicio (id, business_id, nombre, descripcion, precio_cents, duracion_min, es_extra, orden, activo, created_at)
        select id, negocio_id, nombre, descripcion, precio_cents, duracion_min, es_extra, orden, activo, created_at from barberia.servicio where negocio_id = $1`);
      await q('productos', `
        insert into brb_producto (id, business_id, nombre, precio_cents, activo, orden, created_at)
        select id, negocio_id, nombre, precio_cents, activo, orden, created_at from barberia.producto where negocio_id = $1`);
      await q('clientes', `
        insert into customer (id, business_id, phone, name, notes, created_at)
        select id, negocio_id, telefono, nombre, notas, created_at from barberia.cliente where negocio_id = $1`);
      await q('citas', `
        insert into brb_cita (id, business_id, folio, cliente_id, barbero_id, inicio, fin, duracion_min, estado, origen, total_cents, notas, recordatorio_dia_at,
                              recordatorio2h_at, confirmada_at, llegada_at, terminada_at, cancelada_at, motivo_cancelacion, cobro_id, created_at, updated_at)
        select id, negocio_id, folio, cliente_id, barbero_id, inicio, fin, duracion_min, estado::text::brb_estado_cita, origen, total_cents, notas, recordatorio_dia_at,
               recordatorio2h_at, confirmada_at, llegada_at, terminada_at, cancelada_at, motivo_cancelacion, cobro_id, created_at, updated_at
          from barberia.cita where negocio_id = $1`);
      await q('citaServicios', `
        insert into brb_cita_servicio (id, business_id, cita_id, servicio_id, nombre, precio_cents, duracion_min, es_extra)
        select id, negocio_id, cita_id, servicio_id, nombre, precio_cents, duracion_min, es_extra from barberia.cita_servicio where negocio_id = $1`);
      await q('bloqueos', `
        insert into brb_bloqueo (id, business_id, barbero_id, inicio, fin, motivo, created_at)
        select id, negocio_id, barbero_id, inicio, fin, motivo, created_at from barberia.bloqueo where negocio_id = $1`);
      await q('avisos', `
        insert into brb_aviso (id, business_id, tipo, titulo, cuerpo, conversacion_id, cita_id, leido_at, created_at)
        select id, negocio_id, tipo, titulo, cuerpo, conversacion_id, cita_id, leido_at, created_at from barberia.aviso where negocio_id = $1`);
      await q('conversaciones', `
        insert into wa_conversation (id, business_id, phone, profile_name, state, context, human_mode, unread_count, last_inbound_at, last_message_at, created_at)
        select id, negocio_id, telefono, nombre_perfil, estado, contexto, modo_humano, no_leidos, ultimo_entrante_at, updated_at, created_at
          from barberia.conversacion where negocio_id = $1`);
      await q('mensajes', `
        insert into wa_message (id, business_id, conversation_id, direction, wa_message_id, kind, body, payload, status, error, sent_by_user_id, created_at)
        select m.id, m.negocio_id, m.conversacion_id, m.direccion::wa_direction, m.wa_id, m.tipo, m.cuerpo, m.payload, m.estado, m.error,
               case when m.por_humano then (select u.id from barberia.usuario u where u.negocio_id = m.negocio_id order by (u.rol::text = 'RECEPCION') desc limit 1) end,
               m.created_at
          from barberia.mensaje m where m.negocio_id = $1`);
      // la caja guardaba el NOMBRE de quien abrió; en el núcleo es el id del usuario
      await q('cajas', `
        insert into cash_session (id, business_id, folio, cashier_id, opening_cents, counted_cents, expected_cents, difference_cents, notes, opened_at, closed_at)
        select k.id, k.negocio_id, k.folio,
               coalesce((select u.id from barberia.usuario u where u.negocio_id = k.negocio_id and u.nombre = k.abierta_por limit 1),
                        (select u.id from barberia.usuario u where u.negocio_id = k.negocio_id order by (u.rol::text = 'RECEPCION') desc limit 1)),
               k.fondo_cents, k.contado_cents, k.esperado_cents, k.diferencia_cents, k.notas, k.abierta_at, k.cerrada_at
          from barberia.caja k where k.negocio_id = $1`);
      await q('movimientosCaja', `
        insert into cash_movement (id, business_id, cash_session_id, type, amount_cents, reason, source, created_at)
        select id, negocio_id, caja_id, tipo::cash_movement_type, monto_cents, motivo, 'MANUAL', created_at from barberia.movimiento_caja where negocio_id = $1`);
      await q('cobros', `
        insert into brb_cobro (id, business_id, folio, caja_id, cita_id, cliente_id, subtotal_cents, propina_cents, propina_barbero_id, total_cents, metodo,
                               recibido_cents, cambio_cents, cobrado_por, created_at)
        select id, negocio_id, folio, caja_id, cita_id, cliente_id, subtotal_cents, propina_cents, propina_barbero_id, total_cents, metodo::text::brb_metodo_pago,
               recibido_cents, cambio_cents, cobrado_por, created_at from barberia.cobro where negocio_id = $1`);
      await q('cobroLineas', `
        insert into brb_cobro_linea (id, business_id, cobro_id, tipo, ref_id, nombre, cantidad, precio_cents, total_cents, barbero_id, comision_cents)
        select id, negocio_id, cobro_id, tipo::text::brb_tipo_linea, ref_id, nombre, cantidad, precio_cents, total_cents, barbero_id, comision_cents
          from barberia.cobro_linea where negocio_id = $1`);
      await c.query('commit');
    } catch (e) {
      await c.query('rollback');
      throw new Error(`No se pudo unificar la barbería ${n.slug}: ${(e as Error).message}`);
    } finally {
      c.release();
    }
  }
  return Object.keys(total).length ? total : null;
}
