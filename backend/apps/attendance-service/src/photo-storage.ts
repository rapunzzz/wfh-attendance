import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { Injectable } from '@nestjs/common';
import sharp from 'sharp';
import { MAX_PHOTO_BYTES } from '../../../libs/contracts/src/attendance.js';
import { rpcFailure } from '../../../libs/common/src/rpc.js';

export abstract class PhotoStorage {
  abstract save(data: Buffer): Promise<string>;
  abstract remove(key: string): Promise<void>;
  abstract read(key: string): Promise<{ stream: Readable; size: number }>;
}

@Injectable()
export class LocalPhotoStorage implements PhotoStorage {
  private readonly directory = resolve(process.env.ATTENDANCE_UPLOAD_DIR ?? '../.local/attendance-photos');

  async save(data: Buffer) {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const key = `${randomUUID()}.jpg`;
    const file = await open(this.path(key), 'wx', 0o600);
    try {
      try {
        await file.writeFile(data);
        await file.sync();
      } finally {
        await file.close();
      }
    } catch (error) {
      await this.remove(key).catch(() => undefined);
      throw error;
    }
    return key;
  }

  async remove(key: string) {
    await unlink(this.path(key));
  }

  async read(key: string) {
    const file = await open(this.path(key), 'r');
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size < 1 || stat.size > MAX_PHOTO_BYTES) throw new Error('Invalid evidence file');
      return { stream: file.createReadStream({ start: 0, end: stat.size - 1 }), size: stat.size };
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  private path(key: string) {
    if (!/^[\da-f-]{36}\.jpg$/.test(key)) throw new Error('Invalid local photo key');
    return join(this.directory, key);
  }
}

export async function normalizePhoto(buffer?: Buffer) {
  if (!buffer?.length) throw rpcFailure('PHOTO_REQUIRED');
  if (buffer.length > MAX_PHOTO_BYTES) throw rpcFailure('PHOTO_TOO_LARGE');
  try {
    const image = sharp(buffer, { failOn: 'warning', limitInputPixels: 20_000_000 });
    const { format } = await image.metadata();
    if (format !== 'jpeg' && format !== 'png') throw new Error('Unsupported format');
    const data = await image.rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' }).toColourspace('srgb').jpeg({ quality: 85 }).toBuffer();
    return { data, hash: createHash('sha256').update(data).digest('hex') };
  } catch {
    throw rpcFailure('UNSUPPORTED_IMAGE');
  }
}
