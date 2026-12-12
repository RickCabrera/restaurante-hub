# Barbería

Agenda por WhatsApp sin intervención humana, panel de turnos para la recepción y caja con comisiones por barbero.

## Pantallas (`/barberia`, pensadas para celular)

| Pantalla | Qué hace |
|---|---|
| Agenda | Carriles por barbero; quién atiende y quién sigue; Llegó / Terminar / No vino / Cancelar / Reagendar con un toque; alta manual o "llegó sin cita"; bloqueos (comida, permisos). |
| Caja | Por cobrar (citas terminadas) con un toque, venta sin cita, productos, propina asignada a un barbero, entradas/salidas, cortes X y Z. |
| WhatsApp | Bandeja; aviso "te buscan" cuando alguien pide hablar con una persona; responder y **Reactivar bot**. |
| Simulador | El mismo bot que contestará en el número real, en una vista de celular a pantalla completa (para la demo). |
| Reportes | Comisiones por barbero por día/semana: servicios, generado, comisión, propinas, a pagar y verificación de cuadre. |
| Ajustes | Marca (nombre, logo, colores), horario, reglas de agenda, mensajes del bot, servicios/extras/productos, barberos (horario, descanso, comisión), plantillas de Meta y reinicio de la demo. |

## Motor de agenda

- Disponibilidad = horario del barbero − citas activas − bloqueos, para la **duración total** (servicios + extras).
- "El que esté libre": asigna al barbero con menos citas ese día que esté libre en ese horario.
- Sin dobles reservas: cada alta/reagenda bloquea las filas de los barberos del negocio (`SELECT … FOR UPDATE`) y vuelve
  a validar el hueco dentro de la transacción. Probado con reservas simultáneas (`test/barberia.e2e-spec.ts`).
- Estados: pendiente → confirmada → en curso → completada; cancelada; no se presentó.
- Cancelar/reagendar por WhatsApp hasta *N* horas antes (Ajustes → Reglas, por defecto 2 h).

## WhatsApp

Todo el código está listo; sin credenciales funciona en **modo simulador**. Para conectar un número real:

1. Meta Business → WhatsApp → agrega el número de la barbería y copia su **Phone number ID**.
2. En el servicio de Railway: `WHATSAPP_TOKEN` (token permanente de usuario del sistema), `WHATSAPP_APP_SECRET`,
   `WHATSAPP_VERIFY_TOKEN` (ya existe) y, para un solo número, `WHATSAPP_PHONE_NUMBER_ID`.
3. Webhook en Meta: `https://<dominio>/api/whatsapp/webhook` con el `WHATSAPP_VERIFY_TOKEN`; suscribe `messages`.
4. Plataforma unificada con varios números: guarda el Phone number ID de cada negocio en `business.wa_phone_number_id`
   (Ajustes → WhatsApp). El enrutador manda cada mensaje al negocio dueño del número.

### Plantillas a registrar (categoría Utilidad, idioma Español (MEX))

**`recordatorio_cita_dia`** — botones de respuesta rápida: `Confirmar`, `Cancelar cita`
```
Hola {{1}} 👋 Te recordamos tu cita en {{2}} mañana {{3}} a las {{4}} con {{5}}. ¿Nos confirmas tu asistencia?
```
Ejemplo: {{1}} Carlos · {{2}} Barbería Don Chuy · {{3}} viernes 12 de diciembre · {{4}} 4:30 pm · {{5}} Toño

**`recordatorio_cita_2h`** — botones de respuesta rápida: `Confirmar`, `Cancelar cita`
```
Hola {{1}}, tu cita en {{2}} es hoy a las {{3}} con {{4}} ✂️ ¡Te esperamos! Si no vas a poder llegar, avísanos con un toque.
```
Ejemplo: {{1}} Carlos · {{2}} Barbería Don Chuy · {{3}} 4:30 pm · {{4}} Toño

**`cita_agendada`** — sin botones (cuando la recepción agenda una cita por teléfono)
```
Hola {{1}} ✂️ Tu cita en {{2}} quedó agendada para el {{3}} a las {{4}} con {{5}}. Folio: {{6}}. Si necesitas cambiarla, escríbenos por aquí.
```
Ejemplo: {{1}} Carlos · {{2}} Barbería Don Chuy · {{3}} viernes 12 de diciembre · {{4}} 4:30 pm · {{5}} Toño · {{6}} CITA-000123

El texto exacto también está en Ajustes → WhatsApp (con botón de copiar) y en `recordatorios.service.ts`.

## Demo

- Datos en un solo lugar: `apps/api/src/modules/barberia/demo/demo-config.ts`, o desde Ajustes en el panel.
- Usuarios: `dueno@barberia.demo` / `recepcion@barberia.demo`, contraseña `demo1234` (botón "Entrar a la demo").
- La agenda demo se regenera sola cada día a las 6:00 (solo negocios demo). Ajustes → Demo para reiniciarla a mano.
