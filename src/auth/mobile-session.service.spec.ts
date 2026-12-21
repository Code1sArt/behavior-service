import { JwtService } from '@nestjs/jwt';
import { Role } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { MobileSessionService } from './mobile-session.service';

const DAY = 86_400_000;
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const secret = 'unit-test-only';

function harness() {
  const user = {
    id: 'test-user',
    citizenId: 'test',
    role: Role.TEACHER,
    password: 'bcrypt-fixture',
    email: 'fixture@example.invalid',
    emailVerifiedAt: new Date(),
  };
  type Row = {
    id: string;
    userId: string;
    currentHash: string;
    otp: boolean;
    expiresAt: Date;
    credentialVersion: string;
    revokedAt: Date | null;
  };
  const rows = new Map<string, Row>();
  const tokens = new Map<string, string>();
  const db = {
    mobileSession: {
      create: jest.fn(({ data }) => {
        const { tokens: nested, ...values } = data;
        rows.set(data.id, { ...values, revokedAt: null });
        tokens.set(nested.create.hash, data.id);
      }),
      findUnique: jest.fn(({ where }) => {
        const row = rows.get(where.id);
        return row ? { ...row, user: { ...user } } : null;
      }),
      updateMany: jest.fn(({ where, data }) => {
        let count = 0;
        for (const row of rows.values()) {
          if (
            row.revokedAt ||
            (where.id && where.id !== row.id) ||
            (where.currentHash && where.currentHash !== row.currentHash) ||
            (where.expiresAt && row.expiresAt <= where.expiresAt.gt) ||
            (where.tokens && tokens.get(where.tokens.some.hash) !== row.id)
          )
            continue;
          Object.assign(row, data);
          count++;
        }
        return { count };
      }),
    },
    mobileRefreshToken: {
      findUnique: jest.fn(({ where }) => {
        const id = tokens.get(where.hash);
        return id ? { session: { ...rows.get(id), user: { ...user } } } : null;
      }),
      create: jest.fn(({ data }) => tokens.set(data.hash, data.sessionId)),
    },
    $transaction: jest.fn(async (f) => f(db)),
  };
  const jwt = new JwtService({ secret, signOptions: { expiresIn: '1d' } });
  return {
    user,
    rows,
    tokens,
    jwt,
    service: new MobileSessionService(db as unknown as PrismaService, jwt),
  };
}

describe('mobile session', () => {
  beforeEach(() =>
    jest.useFakeTimers().setSystemTime(new Date('2026-12-21T00:00:00Z')),
  );
  afterEach(() => jest.useRealTimers());

  it('stores only refresh digests and does not extend the original 90-day deadline', async () => {
    const h = harness();
    const pair = await h.service.start(h.user, true);
    const claims = h.jwt.verify(pair.access_token);
    expect(claims.exp - claims.iat).toBe(86_400);
    expect(claims.amr).toEqual(['pwd', 'email_otp']);
    expect(h.tokens.has(pair.refresh_token)).toBe(false);
    expect(h.tokens.has(hash(pair.refresh_token))).toBe(true);
    const start = Date.now();
    const expiry = h.rows.get(claims.mobileSid)?.expiresAt.getTime();
    expect(expiry).toBe(start + 90 * DAY);
    jest.setSystemTime(start + 89 * DAY + 1000);
    const next = await h.service.rotate(pair.refresh_token);
    const renewed = h.jwt.verify(next.access_token);
    expect(next.refresh_token).not.toBe(pair.refresh_token);
    expect(renewed.exp * 1000).toBe(expiry);
    jest.setSystemTime(start + 90 * DAY);
    await expect(h.service.rotate(next.refresh_token)).rejects.toMatchObject({
      status: 401,
    });
  });

  it('revokes the session and its access and refresh credentials on reuse', async () => {
    const h = harness();
    const pair = await h.service.start(h.user, true);
    const next = await h.service.rotate(pair.refresh_token);
    const sid = h.jwt.verify(next.access_token).mobileSid;
    await expect(h.service.rotate(pair.refresh_token)).rejects.toMatchObject({
      status: 401,
    });
    await expect(h.service.rotate(next.refresh_token)).rejects.toMatchObject({
      status: 401,
    });
    await expect(
      h.service.validateAccess(sid, h.user.id),
    ).rejects.toMatchObject({ status: 401 });
  });

  it('revokes on logout and rejects subsequent use after a password change', async () => {
    const h = harness();
    const pair = await h.service.start(h.user, true);
    const sid = h.jwt.verify(pair.access_token).mobileSid;
    expect(await h.service.validateAccess(sid, h.user.id)).toMatchObject({
      role: Role.TEACHER,
    });
    await h.service.revoke(pair.refresh_token);
    await expect(
      h.service.validateAccess(sid, h.user.id),
    ).rejects.toMatchObject({ status: 401 });
    const other = await h.service.start(h.user, true);
    h.user.password = 'different-fixture';
    await expect(h.service.rotate(other.refresh_token)).rejects.toMatchObject({
      status: 401,
    });
  });

  it('handles concurrent use of one refresh credential without issuing two successors', async () => {
    const h = harness();
    const pair = await h.service.start(h.user, true);
    const results = await Promise.allSettled([
      h.service.rotate(pair.refresh_token),
      h.service.rotate(pair.refresh_token),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  });
});
