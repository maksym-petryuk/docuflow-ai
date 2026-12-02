import { randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import type { Database } from './db';

function scrypt(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    derive(password, salt, 64, (error, key) => (error ? reject(error) : resolve(key))),
  );
}
const cookie = 'docuflow_session';
const lifetime = 7 * 24 * 60 * 60;
export const userColumns = 'id,email,name,language,theme,export_format';

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + (await scrypt(password, salt)).toString('hex');
}
export async function samePassword(password: string, encoded?: string) {
  const [salt, hash] = (encoded ?? '0'.repeat(32) + ':' + '0'.repeat(128)).split(':');
  const candidate = await scrypt(password, salt);
  return timingSafeEqual(candidate, Buffer.from(hash, 'hex')) && Boolean(encoded);
}
export function authentication(db: Database, secret: string, secure: boolean) {
  const cookieOptions = { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' };
  return {
    async require(req: Request, res: Response, next: NextFunction) {
      let sessionId: string;
      try {
        const token = jwt.verify(req.cookies[cookie] ?? '', secret, {
          algorithms: ['HS256'],
          issuer: 'docuflow',
        });
        sessionId = z.uuid().parse(typeof token === 'object' ? token.jti : null);
      } catch {
        res.status(401).json({ error: 'Sign in to continue.' });
        return;
      }
      const {
        rows: [session],
      } = await db.query('SELECT user_id FROM sessions WHERE id=$1 AND expires_at>now()', [
        sessionId,
      ]);
      if (!session) {
        res.status(401).json({ error: 'Your session has expired.' });
        return;
      }
      res.locals.owner = session.user_id;
      res.locals.session = sessionId;
      next();
    },
    async issue(res: Response, userId: string) {
      const {
        rows: [session],
      } = await db.query(
        'INSERT INTO sessions(user_id,expires_at) VALUES($1,now()+make_interval(secs=>$2)) RETURNING id',
        [userId, lifetime],
      );
      const token = jwt.sign({}, secret, {
        algorithm: 'HS256',
        issuer: 'docuflow',
        jwtid: session.id,
        expiresIn: lifetime,
      });
      res.cookie(cookie, token, { ...cookieOptions, maxAge: lifetime * 1000 });
    },
    async revoke(res: Response) {
      await db.query('DELETE FROM sessions WHERE id=$1', [res.locals.session]);
      res.clearCookie(cookie, cookieOptions);
    },
  };
}
