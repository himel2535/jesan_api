import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { badRequest } from '../errors';

const AVATAR_SIZE = 256;
const AVATARS_DIR = 'avatars';
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_SIZE = 2 * 1024 * 1024;

@Injectable()
export class UploadService {
  private readonly logger = new Logger(UploadService.name);
  private readonly uploadsRoot: string;

  constructor() {
    this.uploadsRoot = join(process.cwd(), 'uploads');
  }

  async saveAvatar(file: Express.Multer.File): Promise<string> {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw badRequest('AVATAR_INVALID', 'Only JPEG, PNG and WebP images are accepted', 'avatar');
    }
    if (file.size > MAX_FILE_SIZE) {
      throw badRequest('AVATAR_TOO_LARGE', 'Avatar must be under 2 MB', 'avatar');
    }

    const dir = join(this.uploadsRoot, AVATARS_DIR);
    await mkdir(dir, { recursive: true });

    const filename = `${randomUUID()}.webp`;
    const relativePath = `${AVATARS_DIR}/${filename}`;
    const absolutePath = join(dir, filename);

    await sharp(file.buffer)
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: 'centre' })
      .webp({ quality: 80 })
      .toFile(absolutePath);

    this.logger.log(`Avatar saved: ${relativePath}`);
    return relativePath;
  }

  async deleteFile(relativePath: string): Promise<void> {
    const absolutePath = join(this.uploadsRoot, relativePath);
    try {
      const info = await stat(absolutePath);
      if (info.isFile()) {
        await rm(absolutePath);
        this.logger.log(`Deleted: ${relativePath}`);
      }
    } catch {
      // File already gone — not an error.
    }
  }
}
