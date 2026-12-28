import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { badRequest, conflict } from '../errors';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../database/prisma.service';
import { UploadService } from '../upload/upload.service';
import { UpdateProfileDto } from './dto/profile.dto';

const profileSelect = {
  id: true,
  name: true,
  email: true,
  phone: true,
  avatarPath: true,
  isPlatformOwner: true,
} as const;

export interface ProfileUser {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  avatarPath: string | null;
  isPlatformOwner: boolean;
}

@Injectable()
export class ProfileService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uploads: UploadService,
    private readonly audit: AuditService,
  ) {}

  async getProfile(userId: string): Promise<ProfileUser | null> {
    return this.prisma.client.user.findUnique({
      where: { id: userId },
      select: profileSelect,
    });
  }

  async updateProfile(
    userId: string,
    dto: UpdateProfileDto,
    ip: string | undefined,
  ): Promise<ProfileUser> {
    const data: Record<string, unknown> = {};
    if (dto.name !== undefined) data['name'] = dto.name;
    if (dto.email !== undefined) {
      if (dto.email === null) {
        const user = await this.prisma.client.user.findUnique({
          where: { id: userId },
          select: { phone: true },
        });
        if (!user?.phone) {
          throw badRequest('EMAIL_REQUIRED', 'Cannot remove email when no phone is set', 'email');
        }
        data['email'] = null;
      } else {
        const normalised = dto.email.toLowerCase().trim();
        const existing = await this.prisma.client.user.findUnique({
          where: { email: normalised },
          select: { id: true },
        });
        if (existing && existing.id !== userId) {
          throw conflict('EMAIL_DUPLICATE', 'This email is already in use', 'email');
        }
        data['email'] = normalised;
      }
    }

    if (Object.keys(data).length === 0) {
      return this.prisma.client.user.findUniqueOrThrow({
        where: { id: userId },
        select: profileSelect,
      });
    }

    const user = await this.prisma.client.user.update({
      where: { id: userId },
      data,
      select: profileSelect,
    });

    await this.audit.record({
      actorUserId: userId,
      action: 'user.profile_updated',
      entityType: 'user',
      entityId: userId,
      ip: ip ?? null,
      changes: data as Prisma.InputJsonValue,
    });

    return user;
  }

  async uploadAvatar(
    userId: string,
    file: Express.Multer.File,
    ip: string | undefined,
  ): Promise<ProfileUser> {
    const current = await this.prisma.client.user.findUnique({
      where: { id: userId },
      select: { avatarPath: true },
    });

    const avatarPath = await this.uploads.saveAvatar(file);

    const user = await this.prisma.client.user.update({
      where: { id: userId },
      data: { avatarPath },
      select: profileSelect,
    });

    if (current?.avatarPath) {
      await this.uploads.deleteByUrl(current.avatarPath);
    }

    await this.audit.record({
      actorUserId: userId,
      action: 'user.avatar_uploaded',
      entityType: 'user',
      entityId: userId,
      ip: ip ?? null,
    });

    return user;
  }

  async deleteAvatar(userId: string, ip: string | undefined): Promise<ProfileUser> {
    const current = await this.prisma.client.user.findUnique({
      where: { id: userId },
      select: { avatarPath: true },
    });

    const user = await this.prisma.client.user.update({
      where: { id: userId },
      data: { avatarPath: null },
      select: profileSelect,
    });

    if (current?.avatarPath) {
      await this.uploads.deleteByUrl(current.avatarPath);
    }

    await this.audit.record({
      actorUserId: userId,
      action: 'user.avatar_deleted',
      entityType: 'user',
      entityId: userId,
      ip: ip ?? null,
    });

    return user;
  }
}
