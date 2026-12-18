// `invalid_photo` is terminal: retrying the same file and upload ID fails again, so the form must ask for another file.
export type UploadProfilePhotoResult = { success: true; photoURL: string } | { success: false; error: string; reason?: "invalid_photo" };
