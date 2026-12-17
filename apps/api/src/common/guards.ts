import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { ElysiumHttpException } from './http.js';
import { hashToken, loadSessionContext, type GuardRequest } from './session.js';

@Injectable()
export class SessionGuard implements CanActivate {
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<GuardRequest>();
    const rawToken = req.cookies?.elysium_session;
    if (!rawToken) throw new ElysiumHttpException(401, 'UNAUTHORIZED', 'Sign in with your wallet first');
    const session = await loadSessionContext(rawToken);
    if (!session) throw new ElysiumHttpException(401, 'UNAUTHORIZED', 'Session expired or revoked');
    const method = req.method.toUpperCase();
    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const headerCsrf = req.headers['x-elysium-csrf'];
      const cookieCsrf = req.cookies?.elysium_csrf;
      const csrf = Array.isArray(headerCsrf) ? headerCsrf[0] : headerCsrf;
      if (!csrf || !cookieCsrf || csrf !== cookieCsrf || hashToken(csrf) !== session.csrfTokenHash) {
        throw new ElysiumHttpException(401, 'CSRF_INVALID', 'Missing or invalid CSRF token');
      }
    }
    req.sessionContext = session;
    return true;
  }
}

@Injectable()
export class AdminGuard extends SessionGuard {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const allowed = await super.canActivate(context);
    if (!allowed) return false;
    const req = context.switchToHttp().getRequest<GuardRequest>();
    const roles = req.sessionContext?.user.roles ?? [];
    if (!roles.some((r) => r === 'ADMIN' || r === 'MODERATOR' || r === 'TREASURER')) {
      throw new ElysiumHttpException(403, 'FORBIDDEN', 'Administrative role required');
    }
    return true;
  }
}

export function requireAdminRole(req: GuardRequest): void {
  const roles = req.sessionContext?.user.roles ?? [];
  if (!roles.includes('ADMIN')) throw new ElysiumHttpException(403, 'FORBIDDEN', 'ADMIN role required');
}

export function requireTreasurerRole(req: GuardRequest): void {
  const roles = req.sessionContext?.user.roles ?? [];
  if (!roles.includes('TREASURER') && !roles.includes('ADMIN')) {
    throw new ElysiumHttpException(403, 'FORBIDDEN', 'TREASURER role required');
  }
}

