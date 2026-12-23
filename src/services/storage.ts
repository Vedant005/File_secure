import * as fs from "fs";
import * as path from "path";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
} from "@aws-sdk/client-s3";
import { env } from "../config/env";

export interface StorageProvider {
  readonly driver: "local" | "s3";
  putObject(key: string, data: Buffer): Promise<string>;
  getObject(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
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
    const fullPath = path.resolve(this.baseDir, safeKey);
    if (!fullPath.startsWith(this.baseDir)) {
      throw new Error("Invalid storage key");
    }
    return fullPath;
  }

  async putObject(key: string, data: Buffer): Promise<string> {
    const filePath = this.resolveSafePath(key);
    await fs.promises.writeFile(filePath, data);
    return path.basename(filePath);
  }

  async getObject(key: string): Promise<Buffer> {
    const filePath = this.resolveSafePath(key);
    return fs.promises.readFile(filePath);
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
      throw new Error("S3 storage driver requires S3_BUCKET, S3_ACCESS_KEY, and S3_SECRET_KEY");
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

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({
        Bucket: this.bucket,
        Key: key,
      })
    );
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
