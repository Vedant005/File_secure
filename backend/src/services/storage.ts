import * as fs from "fs";
import * as path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { env } from "../config/env";

export interface StorageProvider {
  readonly driver: "local" | "s3";
  putObject(key: string, data: Buffer): Promise<string>;
  putFromPath(key: string, localPath: string): Promise<string>;
  getObject(key: string): Promise<Buffer>;
  getObjectStream(key: string): Promise<Readable>;
  headObjectSize(key: string): Promise<number | null>;
  deleteObject(key: string): Promise<void>;
  getPresignedUploadUrl?(key: string, expiresInSec?: number): Promise<string>;
  getPresignedDownloadUrl?(key: string, expiresInSec?: number): Promise<string>;
}

export class LocalStorageProvider implements StorageProvider {
  readonly driver = "local" as const;
  private baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = path.resolve(baseDir);
    fs.mkdirSync(this.baseDir, { recursive: true });
  }

  private resolveSafePath(key: string): string {
    const safeKey = path.basename(key);
    if (!safeKey || safeKey === "." || safeKey === "..") {
      throw new Error("Invalid storage key");
    }
    const fullPath = path.resolve(this.baseDir, safeKey);
    const prefix = this.baseDir.endsWith(path.sep)
      ? this.baseDir
      : this.baseDir + path.sep;
    if (!fullPath.startsWith(prefix)) {
      throw new Error("Invalid storage key");
    }
    return fullPath;
  }

  async putObject(key: string, data: Buffer): Promise<string> {
    const filePath = this.resolveSafePath(key);
    await fs.promises.writeFile(filePath, data);
    return path.basename(filePath);
  }

  async putFromPath(key: string, localPath: string): Promise<string> {
    const destPath = this.resolveSafePath(key);
    try {
      await fs.promises.rename(localPath, destPath);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "EXDEV") throw err;
      await pipeline(
        fs.createReadStream(localPath),
        fs.createWriteStream(destPath)
      );
      await fs.promises.unlink(localPath).catch(() => undefined);
    }
    return path.basename(destPath);
  }

  async getObject(key: string): Promise<Buffer> {
    const filePath = this.resolveSafePath(key);
    return fs.promises.readFile(filePath);
  }

  async getObjectStream(key: string): Promise<Readable> {
    const filePath = this.resolveSafePath(key);
    await fs.promises.access(filePath, fs.constants.R_OK);
    return fs.createReadStream(filePath);
  }

  async headObjectSize(key: string): Promise<number | null> {
    try {
      const filePath = this.resolveSafePath(key);
      const stat = await fs.promises.stat(filePath);
      return stat.size;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const filePath = this.resolveSafePath(key);
    await fs.promises.unlink(filePath).catch((err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") throw err;
    });
  }
}

export class S3StorageProvider implements StorageProvider {
  readonly driver = "s3" as const;
  private client: S3Client;
  private bucket: string;

  constructor() {
    if (!env.S3_BUCKET || !env.S3_ACCESS_KEY || !env.S3_SECRET_KEY) {
      throw new Error(
        "S3 storage driver requires S3_BUCKET, S3_ACCESS_KEY, and S3_SECRET_KEY"
      );
    }
    this.bucket = env.S3_BUCKET;
    this.client = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: Boolean(env.S3_ENDPOINT),
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY,
        secretAccessKey: env.S3_SECRET_KEY,
      },
    });
  }

  async putObject(key: string, data: Buffer): Promise<string> {
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: data,
      })
    );
    return key;
  }

  async putFromPath(key: string, localPath: string): Promise<string> {
    const upload = new Upload({
      client: this.client,
      params: {
        Bucket: this.bucket,
        Key: key,
        Body: fs.createReadStream(localPath),
        ContentType: "application/octet-stream",
      },
    });
    await upload.done();
    return key;
  }

  async getObject(key: string): Promise<Buffer> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
    const bytes = await res.Body?.transformToByteArray();
    if (!bytes) throw new Error("Empty S3 object body");
    return Buffer.from(bytes);
  }

  async getObjectStream(key: string): Promise<Readable> {
    const res = await this.client.send(
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
    if (!res.Body) throw new Error("Empty S3 object body");
    if (res.Body instanceof Readable) return res.Body;
    return Readable.from(res.Body as AsyncIterable<Uint8Array>);
  }

  async headObjectSize(key: string): Promise<number | null> {
    try {
      const res = await this.client.send(
        new HeadObjectCommand({
          Bucket: this.bucket,
          Key: key,
        })
      );
      return res.ContentLength ?? null;
    } catch {
      return null;
    }
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
  }

  async getPresignedUploadUrl(key: string, expiresInSec = 900): Promise<string> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: "application/octet-stream",
    });
    return getSignedUrl(this.client, command, { expiresIn: expiresInSec });
  }

  async getPresignedDownloadUrl(key: string, expiresInSec = 300): Promise<string> {
    const command = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
    });
    return getSignedUrl(this.client, command, { expiresIn: expiresInSec });
  }
}

let cachedStorage: StorageProvider | null = null;

export function getStorageProvider(): StorageProvider {
  if (cachedStorage) return cachedStorage;
  cachedStorage =
    env.STORAGE_DRIVER === "s3"
      ? new S3StorageProvider()
      : new LocalStorageProvider(env.STORAGE_LOCAL_DIR);
  return cachedStorage;
}
