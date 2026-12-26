// `invalid_photo` is terminal: retrying the same file and upload ID fails again, so the form must ask for another file.
// `conflict` means the content changed since the revision that was sent: retrying needs its current revision.
export type UploadProfilePhotoResult = { success: true; photoURL: string } | { success: false; error: string; reason?: "invalid_photo" | "conflict" };
