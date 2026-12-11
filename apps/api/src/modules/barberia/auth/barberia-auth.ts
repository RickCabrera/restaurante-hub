// Sesión de la recepción/dueño de la barbería (usuarios del schema barberia).
// El guard global de la app se salta con @Public(); este guard valida el token propio de la barbería.
import { CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, SetMetadata, UnauthorizedException, applyDecorators, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { Public } from '../../../common/decorators';
import { loadEnv } from '../../../config/env';

export type RolBarberia = 'DUENO' | 'RECEPCION' | 'BARBERO';

export interface SesionBarberia {
  typ: 'barberia';
  sub: string;
  nid: string;
  rol: RolBarberia;
  nombre: string;
}

const AUD = 'barberia';

export function firmarSesion(s: Omit<SesionBarberia, 'typ'>): string {
  return jwt.sign({ ...s, typ: 'barberia' }, loadEnv().JWT_SECRET, { expiresIn: '30d', audience: AUD });
}

export function verificarSesion(token: string): SesionBarberia | null {
  try {
    const c = jwt.verify(token, loadEnv().JWT_SECRET, { audience: AUD }) as SesionBarberia;
    return c.typ === 'barberia' ? c : null;
  } catch {
    return null;
  }
}

const ROLES = 'barberia:roles';

@Injectable()
export class BarberiaGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const h: string = req.headers?.authorization ?? '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : '';
    const s = token ? verificarSesion(token) : null;
    if (!s) throw new UnauthorizedException('Inicia sesión para continuar');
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
