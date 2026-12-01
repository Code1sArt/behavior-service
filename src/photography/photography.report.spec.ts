import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { PhotographyService } from './photography.service';

describe('Photography reports', () => {
  const prisma = {
    user: { findUnique: jest.fn() },
    photographyBooking: { groupBy: jest.fn() },
  };
  const service = new PhotographyService(prisma as never, {} as never);
  const actor = { userId: 'teacher', role: Role.TEACHER };
  const saved = process.env.PHOTOGRAPHY_ENABLED;
  beforeEach(() => {
    process.env.PHOTOGRAPHY_ENABLED = 'true';
    jest.clearAllMocks();
    prisma.user.findUnique.mockResolvedValue({
      role: Role.TEACHER,
      photographyManager: {},
    });
    prisma.photographyBooking.groupBy.mockResolvedValue([
      { status: 'APPROVED', kind: 'PHOTOGRAPHERS', _count: { _all: 3 } },
    ]);
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.PHOTOGRAPHY_ENABLED;
    else process.env.PHOTOGRAPHY_ENABLED = saved;
  });
  it.each([
    [
      'week',
      '2026-12-01',
      '2026-11-29T17:00:00.000Z',
      '2026-12-06T17:00:00.000Z',
    ],
    [
      'month',
      '2026-12-01',
      '2026-11-30T17:00:00.000Z',
      '2026-12-31T17:00:00.000Z',
    ],
    [
      'year',
      '2026-12-01',
      '2025-12-31T17:00:00.000Z',
      '2026-12-31T17:00:00.000Z',
    ],
  ])('uses Bangkok %s boundaries', async (period, date, start, end) => {
    const result = await service.report(actor, period, date);
    expect(result).toEqual({
      start,
      end,
      groups: [{ status: 'APPROVED', kind: 'PHOTOGRAPHERS', count: 3 }],
    });
    expect(prisma.photographyBooking.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { createdAt: { gte: new Date(start), lt: new Date(end) } },
      }),
    );
  });
  it('rejects users who are not managers', async () => {
    prisma.user.findUnique.mockResolvedValue({
      role: Role.TEACHER,
      photographyManager: null,
    });
    await expect(
      service.report(actor, 'month', '2026-12-01'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(prisma.photographyBooking.groupBy).not.toHaveBeenCalled();
  });
  it('rejects invalid dates', async () => {
    await expect(
      service.report(actor, 'month', '2026-02-30'),
    ).rejects.toThrow();
  });
});
