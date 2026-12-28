import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { v2 as cloudinary } from 'cloudinary';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { badRequest } from '../errors';

const AVATAR_SIZE = 256;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_FILE_SIZE = 2 * 1024 * 1024;

@Injectable()
export class UploadService implements OnModuleInit {
  private readonly logger = new Logger(UploadService.name);

  onModuleInit(): void {
    const url = process.env['CLOUDINARY_URL'];
    if (!url) {
      if (process.env['NODE_ENV'] === 'production') {
        throw new Error(
          'CLOUDINARY_URL is required in production. ' +
            'Set it in the Render Environment Variables (format: cloudinary://API_KEY:API_SECRET@CLOUD_NAME).',
        );
      }
      this.logger.warn(
        'CLOUDINARY_URL is not set. Avatar uploads will fail. ' +
          'Add it to your .env file (format: cloudinary://API_KEY:API_SECRET@CLOUD_NAME).',
      );
    }
  }

  async saveAvatar(file: Express.Multer.File): Promise<string> {
    if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
      throw badRequest('AVATAR_INVALID', 'Only JPEG, PNG and WebP images are accepted', 'avatar');
    }
    if (file.size > MAX_FILE_SIZE) {
      throw badRequest('AVATAR_TOO_LARGE', 'Avatar must be under 2 MB', 'avatar');
    }

    const buffer = await sharp(file.buffer)
      .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: 'centre' })
      .webp({ quality: 80 })
      .toBuffer();

    const publicId = `jesan/avatars/${randomUUID()}`;
    const dataUri = `data:image/webp;base64,${buffer.toString('base64')}`;

    const result = await cloudinary.uploader.upload(dataUri, {
      public_id: publicId,
      resource_type: 'image',
      overwrite: true,
    });

    this.logger.log(`Avatar uploaded to Cloudinary: ${publicId}`);
    return result.secure_url;
  }

  async deleteByUrl(url: string): Promise<void> {
    const publicId = this.extractPublicId(url);
    if (!publicId) return;
    try {
      await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
      this.logger.log(`Deleted from Cloudinary: ${publicId}`);
    } catch {
      this.logger.warn(`Failed to delete from Cloudinary: ${publicId}`);
    }
  }

  private extractPublicId(url: string): string | null {
    const match = url.match(/\/upload\/(?:v\d+\/)?(jesan\/avatars\/[^.]+)/);
    return match?.[1] ?? null;
  }
}
