"use client";
import { usePhotoUpload } from "./context";

import { useRef, useState } from "react";
import {
  processImage,
  validateImageFile,
} from "@tudomacae/media/imageProcessing";

export interface ChosenPhoto {
  file: File;
  preview: string;
}

/** `sending` starts every attempt, `sent` ends it, and `dropped` means no photo is left to send: the server refused it for good or the person gave it up. */
export type PhotoUploadStep = { step: "sending"; preview: string } | { step: "sent" | "dropped" };

interface PhotoUploadTarget {
  profileId: string;
  revision: number;
}

/** `chosen` is a photo picked before this form opened: it waits for the save like one picked here. */
export function useProfilePhoto(initialPhotoUrl?: string, chosen?: ChosenPhoto, onUpload?: (step: PhotoUploadStep) => void) {
  const uploadProfilePhoto = usePhotoUpload();
  const [photoFile, setPhotoFile] = useState<File | null>(chosen?.file ?? null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(chosen?.preview ?? initialPhotoUrl ?? null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [pendingPhotoUpload, setPendingPhotoUpload] = useState<PhotoUploadTarget | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadIntent = useRef<{ file: File; id: string } | null>(null);

  const handlePhotoChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const validation = validateImageFile(file);
    setUploadError(null);
    if (!validation.isValid) {
      setUploadError(validation.error || "Arquivo inválido");
      return;
    }
    try {
      const processedFile = await processImage(file, undefined, "image/jpeg");
      setPhotoFile(processedFile);
      const reader = new FileReader();
      reader.onloadend = () => setPhotoPreview(reader.result as string);
      reader.readAsDataURL(processedFile);
    }
    catch (error) {
      console.error("Error processing image:", error);
      setUploadError(error instanceof Error ? error.message : "Erro ao processar a imagem. Tente novamente.");
    }
  };

  const removePhoto = () => {
    setPhotoFile(null);
    setPhotoPreview(initialPhotoUrl ?? null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  function announceAttempt() {
    if (photoPreview) onUpload?.({ step: "sending", preview: photoPreview });
  }

  function forgetRefusedPhoto() {
    uploadIntent.current = null;
    onUpload?.({ step: "dropped" });
    removePhoto();
  }

  const uploadPhoto = async (target: PhotoUploadTarget) => {
    if (!photoFile) {
      onUpload?.({ step: "dropped" });
      setPendingPhotoUpload(null);
      return true;
    }
    announceAttempt();
    setUploadingPhoto(true);
    setUploadError(null);
    try {
      const photoFormData = new FormData();
      photoFormData.append("photo", photoFile);
      if (uploadIntent.current?.file !== photoFile) uploadIntent.current = { file: photoFile, id: crypto.randomUUID() };
      photoFormData.append("uploadId", uploadIntent.current.id);
      const uploadResult = await uploadProfilePhoto(
        target.profileId,
        target.revision,
        photoFormData,
      );
      if (!uploadResult.success) {
        const refused = uploadResult.reason === "invalid_photo";
        if (refused) forgetRefusedPhoto();
        setUploadError(`O cadastro foi salvo, mas a foto não foi enviada: ${uploadResult.error}`);
        setPendingPhotoUpload(refused ? null : target);
        return false;
      }
      onUpload?.({ step: "sent" });
      setPendingPhotoUpload(null);
      return true;
    }
    catch (error) {
      console.error("Error uploading profile photo:", error);
      setUploadError("O cadastro foi salvo, mas a foto não foi enviada. Tente novamente.");
      setPendingPhotoUpload(target);
      return false;
    }
    finally {
      setUploadingPhoto(false);
    }
  };

  const retryPhotoUpload = async (onComplete: () => void) => {
    if (!pendingPhotoUpload) return false;
    if (await uploadPhoto(pendingPhotoUpload)) onComplete();
    return true;
  };

  return {
    fileInputRef,
    handlePhotoChange,
    photoFile,
    photoPreview,
    removePhoto,
    hasPendingPhotoUpload: pendingPhotoUpload !== null,
    retryPhotoUpload,
    setPhotoFile,
    setPhotoPreview,
    setUploadError,
    uploadingPhoto,
    uploadPhoto,
    uploadError,
  };
}
