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

function previewOf(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => reader.error ? reject(reader.error) : resolve(reader.result as string);
    reader.readAsDataURL(file);
  });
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
  const [preparingPhoto, setPreparingPhoto] = useState(false);
  // Every choice or removal starts a new turn, so a photo still in preparation does not replace a later decision.
  const choice = useRef(0);
  const uploadIntent = useRef<{ file: File; id: string } | null>(null);

  const handlePhotoChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const validation = validateImageFile(file);
    setUploadError(null);
    choice.current += 1;
    setPreparingPhoto(false);
    if (!validation.isValid) {
      setUploadError(validation.error || "Arquivo inválido");
      return;
    }
    const turn = choice.current;
    setPreparingPhoto(true);
    try {
      const processedFile = await processImage(file, undefined, "image/jpeg");
      const preview = await previewOf(processedFile);
      if (turn !== choice.current) return;
      // Together, so an upload never pairs one photo with the preview of another.
      setPhotoFile(processedFile);
      setPhotoPreview(preview);
    }
    catch (error) {
      console.error("Error processing image:", error);
      if (turn !== choice.current) return;
      setUploadError(error instanceof Error ? error.message : "Erro ao processar a imagem. Tente novamente.");
    }
    finally {
      if (turn === choice.current) setPreparingPhoto(false);
    }
  };

  const removePhoto = () => {
    choice.current += 1;
    setPreparingPhoto(false);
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
    preparingPhoto,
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
