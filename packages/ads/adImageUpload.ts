export interface UploadAdImageInput {
  adId: string;
  userId: string;
  file: Buffer;
  mimeType: string;
  title: string;
  description: string;
  uploadId?: string | undefined;
}
