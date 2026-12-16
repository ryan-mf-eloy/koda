import type { Readable } from 'node:stream';
import type { UploadRef } from '@koda/contracts/entities/uploads';
import type { ModelProfile } from '@koda/contracts/entities/model';
import type { MainCallParams, MainCallResult } from '@koda/contracts/host-bridge';
import type { Principal } from '@koda/contracts/principal';
import type { ContextService } from '@koda/contracts/rpc/context-service';
import type { WriteTx } from '../db';
import type { BlobOwner } from '../storage';

export interface UploadClaims {
  inspect(principal: Principal, uploadId: string): UploadRef;
  claim(tx: WriteTx, principal: Principal, uploadId: string, owner: BlobOwner): UploadRef;
}

export type AttachmentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; image: Uint8Array; mediaType: string }
  | { type: 'file'; data: Uint8Array; mediaType: string; filename: string };

export interface AttachmentRead {
  conversationId: string;
  messageId: string;
  ord: number;
  pages?: string;
}

export interface Attachments {
  attach(tx: WriteTx, principal: Principal, messageId: string, uploads: readonly UploadRef[]): void;
  release(tx: WriteTx, messageId: string): void;
  copy(tx: WriteTx, sourceId: string, messageId: string): void;
  parts(messageId: string, model: ModelProfile, signal?: AbortSignal): Promise<AttachmentPart[]>;
  read(input: AttachmentRead): Promise<string>;
}

export interface BlobStreams {
  putStream(
    stream: Readable,
    options: { maxBytes: number; owner: BlobOwner; mime?: string },
  ): Promise<{ blobId: string; sizeBytes: number }>;
  getStream(blobId: string): Readable;
}

export interface UploadsModule {
  uploads: ContextService<'uploads'>;
  blobs: ContextService<'blobs'>;
  voice: ContextService<'voice'>;
  profile: ContextService<'profile'>;
  claims: UploadClaims;
  attachments: Attachments;
  streams: BlobStreams;
  resolve(input: MainCallParams<'blobs.resolve'>): MainCallResult<'blobs.resolve'>;
  reconcile(): Promise<void>;
  expire(): Promise<void>;
}
