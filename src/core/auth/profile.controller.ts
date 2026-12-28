import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Patch,
  Post,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import multer from 'multer';
import { badRequest } from '../errors';
import type { AppRequest, AuthContext } from '../common/request-context';
import { CurrentAuth } from '../permissions/current.decorators';
import { UpdateProfileDto } from './dto/profile.dto';
import { ProfileService, type ProfileUser } from './profile.service';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

function avatarUrl(user: ProfileUser, request: AppRequest): string | null {
  if (!user.avatarPath) return null;
  const host = request.get('host') ?? 'localhost';
  return `${request.protocol}://${host}/uploads/${user.avatarPath}`;
}

function toResponse(user: ProfileUser, request: AppRequest) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    avatarUrl: avatarUrl(user, request),
    isPlatformOwner: user.isPlatformOwner,
  };
}

@Controller('auth/me')
export class ProfileController {
  constructor(private readonly profile: ProfileService) {}

  @Patch()
  async updateProfile(
    @CurrentAuth() auth: AuthContext,
    @Body() dto: UpdateProfileDto,
    @Req() request: AppRequest,
  ) {
    const user = await this.profile.updateProfile(auth.userId, dto, request.ip);
    return toResponse(user, request);
  }

  @Post('avatar')
  @HttpCode(200)
  @UseInterceptors(
    FileInterceptor('avatar', {
      limits: { fileSize: MAX_AVATAR_BYTES },
      storage: multer.memoryStorage(),
    }),
  )
  async uploadAvatar(
    @CurrentAuth() auth: AuthContext,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() request: AppRequest,
  ) {
    if (!file) {
      throw badRequest('AVATAR_REQUIRED', 'No file was uploaded', 'avatar');
    }
    const user = await this.profile.uploadAvatar(auth.userId, file, request.ip);
    return toResponse(user, request);
  }

  @Delete('avatar')
  @HttpCode(200)
  async deleteAvatar(@CurrentAuth() auth: AuthContext, @Req() request: AppRequest) {
    const user = await this.profile.deleteAvatar(auth.userId, request.ip);
    return toResponse(user, request);
  }
}
