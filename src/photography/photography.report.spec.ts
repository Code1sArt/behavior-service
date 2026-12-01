import { ForbiddenException } from '@nestjs/common';
import { Role } from '@prisma/client';
import * as XLSX from 'xlsx';
import { PhotographyService } from './photography.service';

describe('Photography reports', () => {
  const prisma = {
    user: { findUnique: jest.fn() },
    photographyBooking: { groupBy: jest.fn() },
    photographyDepartment: { findMany: jest.fn() },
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
      {
        departmentId: 'a',
        status: 'APPROVED',
        kind: 'PHOTOGRAPHERS',
        _count: { _all: 3 },
      },
      {
        departmentId: 'a',
        status: 'CANCELLED',
        kind: 'EQUIPMENT',
        _count: { _all: 1 },
      },
      {
        departmentId: 'b',
        status: 'PENDING',
        kind: 'PHOTOGRAPHERS',
        _count: { _all: 2 },
      },
    ]);
    prisma.photographyDepartment.findMany.mockResolvedValue([
      { id: 'a', name: 'ภาษาไทย' },
      { id: 'b', name: 'วิทยาศาสตร์' },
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
      departments: [
        { id: 'a', name: 'ภาษาไทย', count: 4 },
        { id: 'b', name: 'วิทยาศาสตร์', count: 2 },
      ],
      groups: [
        { status: 'APPROVED', kind: 'PHOTOGRAPHERS', count: 3 },
        { status: 'CANCELLED', kind: 'EQUIPMENT', count: 1 },
        { status: 'PENDING', kind: 'PHOTOGRAPHERS', count: 2 },
      ],
    });
    expect(prisma.photographyBooking.groupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { createdAt: { gte: new Date(start), lt: new Date(end) } },
      }),
    );
  });
  it('generates a PDF for an authorized manager', async () => {
    const pdf = await service.reportPdf(actor, 'month', '2026-12-01');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
  it('exports grouped counts and protects spreadsheet cells', async () => {
    prisma.photographyDepartment.findMany.mockResolvedValue([
      { id: 'a', name: '=HYPERLINK("x")' },
      { id: 'b', name: 'วิทยาศาสตร์' },
    ]);
    const file = await service.reportExcel(actor, 'month', '2026-12-01');
    const sheet = XLSX.read(file, { type: 'buffer' }).Sheets[
      'สถิติการใช้บริการ'
    ];
    expect(sheet.A5.v).toBe('\'=HYPERLINK("x")');
    expect(sheet.B5.v).toBe(4);
    expect(sheet.B7.v).toBe(6);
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
