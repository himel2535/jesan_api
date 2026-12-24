import { Injectable } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { PrismaService } from '../database/prisma.service';
import { badRequest } from '../errors';
import { AttemptTracker } from './attempt-tracker';
import { PasswordService } from './password.service';

const MAX_FAILED_PASSWORDS = 5;
const LOCK_MS = 15 * 60 * 1000;

/**
 * Asks a signed-in user for their own password again before something serious. Five wrong ones
 * within 15 minutes lock that action (`purpose`) for that user for 15 minutes.
 */
@Injectable()
export class PasswordConfirmation {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly attempts: AttemptTracker,
  ) {}

  async confirm(purpose: string, userId: string, password: string): Promise<void> {
    const user = await this.prisma.client.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    const key = `${purpose}:${userId}`;
    if (this.attempts.isLocked(key)) {
      throw new ThrottlerException();
    }
    if (!user || !(await this.passwords.verify(user.passwordHash, password))) {
      this.attempts.fail(key, {
        limit: MAX_FAILED_PASSWORDS,
        windowMs: LOCK_MS,
        lockMs: LOCK_MS,
      });
      throw badRequest('PASSWORD_INVALID', 'Password is incorrect', 'password');
    }
    this.attempts.clear(key);
  }
}
