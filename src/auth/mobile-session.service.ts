import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';

type Account = Pick<
  User,
  'id' | 'citizenId' | 'role' | 'password' | 'email' | 'emailVerifiedAt'
>;
const DAY = 86_400_000;
const digest = (input: string) =>
  createHash('sha256').update(input).digest('hex');
const credentialVersion = (user: Account) =>
  digest(
    JSON.stringify([
      user.citizenId,
      user.role,
      user.password,
      user.email,
      user.emailVerifiedAt,
    ]),
  );
const newToken = () => randomBytes(32).toString('base64url');
const invalid = () =>
  new UnauthorizedException('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');

@Injectable()
export class MobileSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  private tokens(
    user: Account,
    sid: string,
    otp: boolean,
    refresh: string,
    expires: Date,
  ) {
    const remaining = Math.floor((expires.getTime() - Date.now()) / 1000);
    if (remaining < 1) throw invalid();
    return {
      access_token: this.jwt.sign(
        {
          sub: user.id,
          citizenId: user.citizenId,
          role: user.role,
          mobileSid: sid,
          amr: otp ? ['pwd', 'email_otp'] : ['pwd'],
        },
        { expiresIn: Math.min(86_400, remaining) },
      ),
      refresh_token: refresh,
    };
  }

  async start(user: Account, otp: boolean) {
    const id = randomUUID();
    const refresh = newToken();
    const hash = digest(refresh);
    const expiresAt = new Date(Date.now() + 90 * DAY);
    const pair = this.tokens(user, id, otp, refresh, expiresAt);
    await this.prisma.mobileSession.create({
      data: {
        id,
        userId: user.id,
        otp,
        expiresAt,
        currentHash: hash,
        credentialVersion: credentialVersion(user),
        tokens: { create: { hash } },
      },
    });
    return pair;
  }

  async rotate(refresh: string) {
    const hash = digest(refresh);
    const next = newToken();
    const nextHash = digest(next);
    const result = await this.prisma.$transaction(async (tx) => {
      const token = await tx.mobileRefreshToken.findUnique({
        where: { hash },
        include: { session: { include: { user: true } } },
      });
      if (!token) return null;
      const session = token.session;
      const now = new Date();
      if (
        session.revokedAt ||
        session.expiresAt.getTime() - now.getTime() < 1000
      )
        return null;
      const updated =
        session.credentialVersion === credentialVersion(session.user)
          ? await tx.mobileSession.updateMany({
              where: {
                id: session.id,
                currentHash: hash,
                revokedAt: null,
                expiresAt: { gt: now },
              },
              data: { currentHash: nextHash },
            })
          : { count: 0 };
      if (updated.count !== 1) {
        // Commit revocation before returning 401 if a consumed token is reused.
        await tx.mobileSession.updateMany({
          where: { id: session.id, revokedAt: null },
          data: { revokedAt: now },
        });
        return null;
      }
      const pair = this.tokens(
        session.user,
        session.id,
        session.otp,
        next,
        session.expiresAt,
      );
      await tx.mobileRefreshToken.create({
        data: { hash: nextHash, sessionId: session.id },
      });
      return pair;
    });
    if (!result) throw invalid();
    return result;
  }

  async revoke(refresh: string) {
    await this.prisma.mobileSession.updateMany({
      where: { revokedAt: null, tokens: { some: { hash: digest(refresh) } } },
      data: { revokedAt: new Date() },
    });
  }

  async validateAccess(sid: string, userId: string) {
    const session = await this.prisma.mobileSession.findUnique({
      where: { id: sid },
      include: { user: true },
    });
    if (
      !session ||
      session.userId !== userId ||
      session.revokedAt ||
      session.expiresAt.getTime() <= Date.now() ||
      session.credentialVersion !== credentialVersion(session.user)
    )
      throw invalid();
    return {
      userId,
      citizenId: session.user.citizenId,
      role: session.user.role,
    };
  }
}
