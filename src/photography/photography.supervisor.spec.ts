import { Role } from '@prisma/client';
import { PhotographyService } from './photography.service';

describe('Photography supervisors', () => {
  const db = {
    $transaction: jest.fn(),
    photographyMutex: { update: jest.fn() },
    user: { findUnique: jest.fn(), count: jest.fn(), findMany: jest.fn() },
    photographer: { count: jest.fn() },
    photographyAssignment: { findFirst: jest.fn() },
    photographyBooking: { findUnique: jest.fn(), update: jest.fn() },
  };
  const notifications = { enqueueUsers: jest.fn() };
  const service = new PhotographyService(db as never, notifications as never);
  const actor = { userId: 'manager', role: Role.TEACHER };
  const saved = process.env.PHOTOGRAPHY_ENABLED;
  beforeEach(() => {
    process.env.PHOTOGRAPHY_ENABLED = 'true';
    jest.clearAllMocks();
    db.$transaction.mockImplementation((fn: (tx: typeof db) => unknown) =>
      fn(db),
    );
    db.user.findUnique.mockImplementation(
      ({ where }: { where: { id: string } }) =>
        Promise.resolve(
          where.id === 'manager'
            ? { role: Role.TEACHER, photographyManager: {} }
            : { role: Role.TEACHER },
        ),
    );
    db.user.count.mockResolvedValue(1);
    db.user.findMany.mockResolvedValue([]);
    db.photographer.count.mockResolvedValue(1);
    db.photographyAssignment.findFirst.mockResolvedValue(null);
    db.photographyBooking.findUnique.mockResolvedValue({
      status: 'PENDING',
      kind: 'PHOTOGRAPHERS',
      photographerCount: 1,
      requesterId: 'requester',
      activityName: 'งาน',
      location: 'ห้อง',
      hasLunch: true,
      slots: [
        {
          startsAt: new Date('2099-01-01T02:00:00Z'),
          endsAt: new Date('2099-01-01T03:00:00Z'),
        },
      ],
    });
    db.photographyBooking.update.mockResolvedValue({ id: 'booking' });
  });
  afterAll(() => {
    if (saved === undefined) delete process.env.PHOTOGRAPHY_ENABLED;
    else process.env.PHOTOGRAPHY_ENABLED = saved;
  });
  it('requires a teacher when a student is assigned', async () => {
    await expect(
      service.approve(actor, 'booking', { studentIds: ['student'] }),
    ).rejects.toThrow('กรุณาเลือกครูผู้ควบคุมนักเรียน');
    expect(db.photographyBooking.update).not.toHaveBeenCalled();
  });
  it('rejects a supervisor who is not a teacher', async () => {
    db.user.findUnique
      .mockResolvedValueOnce({ role: Role.TEACHER, photographyManager: {} })
      .mockResolvedValueOnce({ role: Role.STUDENT });
    await expect(
      service.approve(actor, 'booking', {
        studentIds: ['student'],
        supervisorId: 'student',
      }),
    ).rejects.toThrow('ครูผู้ควบคุมต้องเป็นบัญชีครู');
  });
  it('saves and notifies the supervisor', async () => {
    await service.approve(actor, 'booking', {
      studentIds: ['student'],
      supervisorId: 'supervisor',
    });
    expect(db.photographyBooking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ supervisorId: 'supervisor' }),
      }),
    );
    expect(notifications.enqueueUsers).toHaveBeenCalledWith(
      db,
      ['supervisor'],
      'photography',
      expect.any(String),
      expect.objectContaining({ title: 'คุณได้รับมอบหมายเป็นครูผู้ควบคุม' }),
    );
  });
  it('does not require a supervisor for a teacher-only assignment', async () => {
    db.user.count.mockResolvedValue(0);
    await expect(
      service.approve(actor, 'booking', { studentIds: ['teacher'] }),
    ).resolves.toEqual({ id: 'booking' });
  });
});
