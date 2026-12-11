// Sesión en el módulo de barbería (plataforma unificada): se usa el login del NÚCLEO (/api/auth/login)
// con los usuarios de app_user. Este guard valida el mismo JWT y además exige que el negocio sea de giro barbería
// (una barbería nunca ve el KDS y un restaurante nunca ve la agenda).
import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Inject, Injectable, SetMetadata, UnauthorizedException, applyDecorators, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { eq } from 'drizzle-orm';
import { giroTieneModulo, type Role } from '@rh/shared';
import { Public } from '../../../common/decorators';
import { TokenService } from '../../../auth/token.service';
import { BDB, BDb } from '../db/barberia-db';
import { negocios } from '../db/schema';

export type RolBarberia = 'DUENO' | 'RECEPCION' | 'BARBERO';

export interface SesionBarberia {
  sub: string;
  nid: string;
  rol: RolBarberia;
  nombre: string;
}

/** Roles del núcleo → roles de la barbería. */
export function rolDe(role: Role): RolBarberia {
  if (role === 'OWNER' || role === 'ADMIN') return 'DUENO';
  if (role === 'CASHIER' || role === 'AREA_LEAD' || role === 'STAFF') return 'RECEPCION';
  return 'BARBERO';
}
export const ROL_NUCLEO: Record<RolBarberia, Role> = { DUENO: 'OWNER', RECEPCION: 'CASHIER', BARBERO: 'WAITER' };

const ROLES = 'barberia:roles';

@Injectable()
export class BarberiaGuard implements CanActivate {
  private tipos = new Map<string, { tipo: string; at: number }>();
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    @Inject(BDB) private readonly db: BDb,
  ) {}

  private async tipo(nid: string) {
    const c = this.tipos.get(nid);
    if (c && Date.now() - c.at < 60_000) return c.tipo;
    const n = await this.db.query.negocios.findFirst({ where: eq(negocios.id, nid), columns: { tipoNegocio: true } });
    const tipo = n?.tipoNegocio ?? '';
    this.tipos.set(nid, { tipo, at: Date.now() });
    return tipo;
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const h: string = req.headers?.authorization ?? '';
    const c = h.startsWith('Bearer ') ? this.tokens.verifyUserJwt(h.slice(7)) : null;
    if (!c) throw new UnauthorizedException('Inicia sesión para continuar');
    if (!giroTieneModulo(await this.tipo(c.bid), 'agenda')) throw new ForbiddenException('Este negocio no tiene el módulo de agenda');
    const s: SesionBarberia = { sub: c.sub, nid: c.bid, rol: rolDe(c.role), nombre: c.name };
    const roles = this.reflector.getAllAndOverride<RolBarberia[] | undefined>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && s.rol !== 'DUENO' && !roles.includes(s.rol)) throw new ForbiddenException('No tienes permiso para esto');
    req.barberia = s;
    return true;
  }
}

/** Endpoint de la barbería con sesión (opcionalmente restringido a roles; DUEÑO siempre pasa). */
export function ConSesion(...roles: RolBarberia[]) {
  return applyDecorators(Public(), SetMetadata(ROLES, roles), UseGuards(BarberiaGuard));
}

export const Sesion = createParamDecorator((_: unknown, ctx: ExecutionContext): SesionBarberia => ctx.switchToHttp().getRequest().barberia);
