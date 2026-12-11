# Plataforma multi-giro

Cada negocio (`business`) tiene un **`tipo_negocio`** y el sistema activa solo los módulos de su giro.
Un restaurante nunca ve la agenda; una barbería nunca ve el KDS.

## Qué es núcleo y qué es de cada giro

| Núcleo compartido (todos los giros) | Restaurante | Barbería |
|---|---|---|
| `business` (negocio, marca, horario, `wa_phone_number_id`, `config_giro`) | Requisiciones, áreas, insumos | Agenda (`brb_cita`, `brb_bloqueo`) |
| `app_user` + login/JWT (`/api/auth/*`) | Delivery, menú, zonas, promociones | Barberos, servicios y extras (`brb_barbero`, `brb_servicio`) |
| `customer` (clientes) | KDS e impresión | Panel de turnos de la recepción |
| WhatsApp: cliente Cloud API, `wa_conversation`, `wa_message`, **enrutador** | Bot de pedidos | Bot de citas + recordatorios (plantillas) |
| Caja: `cash_session`, `cash_movement`, cortes X/Z | POS (mesas, cuentas) | Cobro de citas, productos, propinas y comisiones (`brb_cobro*`) |
| Notificaciones, bitácora, archivos, colas, respaldos | | |

- Registro de giros y módulos: `packages/shared/src/giros.ts` (`GIROS`, `giroTieneModulo`).
- API: `@RequiresGiroModule('kds')` hace que un endpoint solo exista para los giros que tienen ese módulo (404 para los demás).
  `SettingsService.getSettings` apaga los módulos del restaurante a cualquier negocio que no sea restaurante.
- Web: `homePathFor()` y `Guard` mandan a cada negocio a `GIROS[tipo].inicio`.
- WhatsApp: `src/whatsapp/router/wa-router.service.ts`. Cada mensaje entrante se asigna al negocio cuyo
  `business.wa_phone_number_id` recibió el mensaje (si no hay, el negocio por defecto) y se manda al flujo de su giro.
  Las dos URLs de webhook (`/api/whatsapp/webhook` y `/api/barberia/whatsapp/webhook`) usan el mismo enrutador.

## Agregar un giro nuevo (ej. taller)

1. **Registro** — en `packages/shared/src/giros.ts` pon `disponible: true`, su pantalla de inicio (`inicio: '/taller'`) y sus módulos
   (agrega los nombres nuevos a `ModuloGiro`, p. ej. `'ordenes-servicio'`). No hay que cambiar la tabla `business`: `tipo_negocio` es texto.
2. **Tablas del giro** — `apps/api/src/db/schema/taller.ts` con prefijo `tll_` y `business_id` en **todas** las tablas.
   Reutiliza `customer`, `app_user`, `cash_session`, `wa_conversation` en lugar de crear las tuyas.
   Expórtalo en `schema/index.ts` y genera la migración: `cd apps/api && npx drizzle-kit generate --name taller`.
   Revisa que el SQL solo tenga `CREATE`/`ALTER … ADD` (nada de `DROP`).
3. **Módulo API** — `apps/api/src/modules/taller/` con su `taller.module.ts`, regístralo en `src/feature-modules.ts`.
   Protege sus endpoints con `@RequiresGiroModule('ordenes-servicio')` (o un guard como `BarberiaGuard`).
4. **WhatsApp** — en el `onModuleInit` del módulo: `waRouter.registrar('taller', async (negocio, evento) => { … })`.
   Copia el patrón del bot de la barbería: motor puro (`bot/engine.ts`) + servicio que guarda en `wa_conversation`/`wa_message`.
5. **Web** — `apps/web/src/features/taller/routes.tsx` (usa la sesión del núcleo: `api` de `@/lib/api`) y agrégalo en `app/routes.tsx`.
6. **Alta del negocio** — inserta el `business` con `tipo_negocio = 'taller'`, `settings.modules` apagados y su `wa_phone_number_id`.
7. **Pruebas** — un `test/taller.e2e-spec.ts` como `barberia.e2e-spec.ts` (incluye el caso "el restaurante no ve el taller").

## Compatibilidad hacia atrás (migración 0003/0004)

- Columnas nuevas en `business` con valores por defecto: todo lo existente quedó como `tipo_negocio = 'restaurante'`.
- `business_id` en las 18 tablas hijas que no lo tenían: se llenó desde la tabla padre y un trigger
  (`rh_llenar_business_id`) lo llena en cada alta nueva, así el código anterior funciona sin cambios.
- La barbería de la Fase 1 (schema `barberia`) se **copia** a las tablas unificadas en cada deploy si aún no está
  (`modules/barberia/db/migrar-unificado.ts`). El schema `barberia` no se borra.
