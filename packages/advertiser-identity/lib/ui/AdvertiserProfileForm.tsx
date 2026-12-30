"use client";
import type { BusinessCreationSurface } from "../../businessCreation";
import { useIdentityIntegrations, useProfileCommands } from "./context";
import { businessClaimPath } from "../../businessPresentation";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useForm, useWatch } from "react-hook-form";
import { Card, CardContent } from "@tudomacae/react-primitives/card";
import { Form } from "@tudomacae/react-primitives/form";

import type { ActivityArea } from "../../model";
import { hasUnavailableActivityAreas, type ActivityAreaCategory } from "./ActivityAreaSelector";
import { AdvertiserProfileFormAlerts, type ProfileOperationError } from "./AdvertiserProfileFormAlerts";
import { AdvertiserProfileFormHeader } from "./AdvertiserProfileFormHeader";
import { AdvertiserProfilePhotoPicker } from "./AdvertiserProfilePhotoPicker";
import { usePendingAreaSelection } from "./usePendingAreaSelection";
import { AdvertiserProfileSharedFields } from "./AdvertiserProfileSharedFields";
import { AdvertiserProfileSubmitButton } from "./AdvertiserProfileSubmitButton";
import {
  createsBusiness,
  invalidFieldLabels,
  profileDefaultValues,
  profileFormData,
  profileFormSchema,
  profileTerminology,
  identityTypeCreationChoice, type IdentityTypes,
  submittedContacts,
  type FormValues,
} from "./advertiserProfileFormValues";
import { useProfilePhoto, type ChosenPhoto, type PhotoUploadListener } from "./useProfilePhoto";
import { IdentityTypeChoiceField, useIdentityTypeChoice } from "./IdentityTypeField";
import { ExistingBusinessNotice } from "./ExistingBusinessNotice";
import { useExistingBusinessCheck } from "./useExistingBusinessCheck";
import { IdentityTypeClassification } from "./IdentityTypeClassification";
import { saveProfile } from "./saveProfile";
import { useTypeRequest, type RequestBusinessType } from "./TypeRequestField";

interface AdvertiserProfileFormProps {
  initialData?: {
    title: string;
    description?: string;
    photoURL?: string;
    contacts?: { number: string; isWhatsapp: boolean }[];
    activityAreas?: ActivityArea[];
    revision?: number;
  };
  profileId?: string;
  returnTo?: string;
  chosenPhoto?: ChosenPhoto;
  /** Where a saved edit leads, instead of the list of profiles. */
  savedPath?: string;
  /** The data is saved; a chosen photo is still on its way. */
  onSaved?: () => void;
  onPhotoUpload?: PhotoUploadListener;
  /** Opens the form; its controls stop while the form saves. */
  children?: ReactNode;
  creationSource?: "catalog";
  entrySurface?: BusinessCreationSurface;
  categories: ActivityAreaCategory[];
  identityTypes: IdentityTypes;
  /** The `business-type-request` release: a Business also names a type the list lacks. */
  requestBusinessType?: RequestBusinessType | undefined;
}

export default function AdvertiserProfileForm({
  initialData,
  profileId,
  returnTo,
  chosenPhoto,
  savedPath = "/minha-conta/perfis?salvo=1",
  onSaved,
  onPhotoUpload,
  children,
  creationSource,
  entrySurface = "catalog",
  categories,
  identityTypes,
  requestBusinessType,
}: AdvertiserProfileFormProps) {
  const [loading, setLoading] = useState(false);
  const terminology = profileTerminology(identityTypes, creationSource);
  const pendingAreaSelection = usePendingAreaSelection();
  const [operationError, setOperationError] = useState<ProfileOperationError | null>(null);
  const [conflictRevision, setConflictRevision] = useState<number | null>(null);
  const [alreadyCreatedProfileId, setAlreadyCreatedProfileId] = useState<string | null>(null);
  const [invalidFields, setInvalidFields] = useState<string[]>([]);
  const identityType = useIdentityTypeChoice(identityTypeCreationChoice(identityTypes, profileId, creationSource));
  const typeRequest = useTypeRequest(requestBusinessType, [terminology, identityType.value], profileId);
  const { pageId } = typeRequest;
  const operationErrorRef = useRef<HTMLDivElement>(null);
  const creationOperationId = useRef(crypto.randomUUID());
  const {
    fileInputRef,
    handlePhotoChange,
    hasPendingPhotoUpload,
    photoFile,
    photoPreview,
    preparingPhoto,
    removePhoto,
    retryPhotoUpload,
    setPhotoFile,
    setPhotoPreview,
    uploadingPhoto,
    uploadError,
    uploadPhoto,
  } = useProfilePhoto(initialData?.photoURL, chosenPhoto, onPhotoUpload);
  const { capture } = useIdentityIntegrations();
  const commands = useProfileCommands();
  const router = commands.navigation;
  const startTracked = useRef(false);
  const createdProfileId = useRef<string | null>(null);

  useEffect(() => {
    if (profileId || creationSource !== "catalog" || startTracked.current) return;
    startTracked.current = true;
    capture("business_creation_form_started", {
      source_surface: entrySurface,
      cta_variant: "create_business",
    });
  }, [capture, creationSource, entrySurface, profileId]);

  useEffect(() => {
    if (operationError) operationErrorRef.current?.focus();
  }, [operationError]);

  const form = useForm<FormValues>({
    resolver: zodResolver(profileFormSchema),
    defaultValues: profileDefaultValues(initialData, profileId),
  });

  const activityAreas = useWatch({
    control: form.control,
    name: "activityAreas",
  });
  const existingBusiness = useExistingBusinessCheck({
    title: useWatch({ control: form.control, name: "title" }),
    enabled: createsBusiness(pageId, creationSource, identityType.value),
    source: creationSource === "catalog" ? entrySurface : "account",
  });

  const finishSuccessfulSubmission = () => {
    router.push(
      returnTo?.match(/^\/anuncio\/[a-zA-Z0-9_-]+\/editar$/)
        ? returnTo
        : creationSource === "catalog" && !profileId && createdProfileId.current
          ? `/minha-conta/perfis/${createdProfileId.current}/concluido`
          : savedPath,
    );
    setPhotoFile(null);
    setPhotoPreview(null);
    if (!profileId) form.reset();
  };

  function creationIdentityType() {
    return { identityType: creationSource === "catalog" ? "business" as const : identityType.value! };
  }

  function submissionTarget() {
    if (!pageId) return { operationId: creationOperationId.current, ...creationIdentityType() };
    return { expectedRevision: conflictRevision ?? initialData?.revision ?? 1 };
  }

  async function handleFormSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!hasPendingPhotoUpload) form.setValue("activityAreas", pendingAreaSelection.include(form.getValues("activityAreas")), { shouldDirty: true });
    if (await retryPhotoUpload(finishSuccessfulSubmission)) return;
    if (!identityType.confirm()) return;
    const isValid = await form.trigger(undefined, { shouldFocus: true });
    if (!isValid) {
      const labels = invalidFieldLabels(form.getValues(), terminology);
      if (labels) setInvalidFields(labels);
      return;
    }
    setInvalidFields([]);
    setOperationError(null);

    const values = form.getValues();
    const contacts = submittedContacts(values.contacts);
    const formData = profileFormData(values, contacts, submissionTarget());
    setLoading(true);
    if (!await existingBusiness.confirm()) return setLoading(false);

    try {
      await persist(formData, contacts.length);
    }
    catch (error) {
      console.error("Error submitting form:", error);
      setOperationError("technical");
    }
    finally {
      setLoading(false);
    }
  }

  function catalogCreationProperties() {
    if (profileId || creationSource !== "catalog") return {};
    return { source_surface: entrySurface, cta_variant: "create_business" };
  }

  async function persist(formData: FormData, contactCount: number) {
    const saved = await saveProfile({ formData, profileId: pageId, commands, onConflict: setConflictRevision, onError: setOperationError, onPersonalTaken: identityType.personalTaken, onAlreadyCreated: setAlreadyCreatedProfileId });
    if (!saved) return;
    if (!profileId) createdProfileId.current = saved.profileId;
    if (!await typeRequest.send(saved.profileId)) {
      // The page is saved, so saving again edits it from this revision. Nothing else runs
      // first: a photo upload would move the revision, and `onSaved` discards the draft of a claim.
      setConflictRevision(saved.revision);
      return setOperationError("type_request");
    }
    onSaved?.();
    let photoUploadFailed = false;
    if (photoFile && saved.profileId) {
      photoUploadFailed = !await uploadPhoto({ profileId: saved.profileId, revision: saved.revision });
    }

    commands.notifyAccountReminderChanged();
    capture(
      profileId ? "advertiser_profile_updated" : "advertiser_profile_created",
      {
        contact_count: contactCount,
        has_new_photo: Boolean(photoFile),
        ...catalogCreationProperties(),
      },
    );
    if (photoUploadFailed) return;
    finishSuccessfulSubmission();
  }

  const isEditing = !!profileId;
  const hasUnavailableActivityAreasSelected = hasUnavailableActivityAreas(activityAreas, categories);

  return (
    <Card className="mx-auto max-w-lg">
      <AdvertiserProfileFormHeader isEditing={isEditing} terminology={terminology} creationSource={creationSource} />
      <CardContent>
        {children && <fieldset disabled={loading} className="mb-6 min-w-0">{children}</fieldset>}
        <IdentityTypeClassification profileId={profileId} identityTypes={identityTypes} />
        <Form {...form}>
          <form
            onSubmit={handleFormSubmit}
            onChangeCapture={() => setInvalidFields([])}
            className="space-y-6"
          >
            <AdvertiserProfileFormAlerts
              invalidFields={invalidFields}
              operationError={operationError}
              operationErrorRef={operationErrorRef}
              profileId={profileId}
              alreadyCreatedProfileId={alreadyCreatedProfileId}
            />
            <AdvertiserProfilePhotoPicker
              alt={terminology === "business" ? "Foto do negócio" : "Foto do perfil"}
              loading={loading}
              fileInputRef={fileInputRef}
              handlePhotoChange={handlePhotoChange}
              photoFile={photoFile}
              photoPreview={photoPreview}
              removePhoto={removePhoto}
              uploadingPhoto={uploadingPhoto}
              uploadError={uploadError}
            />

            {hasPendingPhotoUpload && (
              <p className="text-sm text-muted-foreground">Os dados já foram salvos. Conclua o envio da foto para voltar à edição.</p>
            )}
            {/* Locked while saving: an edit made after the values were read would be lost, and a new name would go unchecked. */}
            <fieldset className="min-w-0 space-y-6" disabled={loading || hasPendingPhotoUpload}>
              {/* A page already created keeps the type it was created with. */}
              <fieldset className="min-w-0" disabled={typeRequest.createdUnsent}><IdentityTypeChoiceField choice={identityType} /></fieldset>
              <AdvertiserProfileSharedFields
                categories={categories}
                autofillOwnerPhone
                onProgrammaticChange={() => setInvalidFields([])}
                {...pendingAreaSelection.fieldProps}
                terminology={terminology}
                titleNotice={!profileId && <ExistingBusinessNotice check={existingBusiness} categories={categories} claimLabel="É o meu, quero assumir" requiredText="Antes de criar, diga se a página que já existe é a sua." openClaim={business => router.push(businessClaimPath(business))} focusNext={() => form.setFocus("description")} />}
              />
              {typeRequest.field}
            </fieldset>
            <AdvertiserProfileSubmitButton
              loading={loading}
              preparingPhoto={preparingPhoto}
              uploadingPhoto={uploadingPhoto}
              hasPendingPhotoUpload={hasPendingPhotoUpload}
              hasPhotoFile={Boolean(photoFile)}
              hasUnavailableActivityAreasSelected={hasUnavailableActivityAreasSelected}
              operationError={operationError}
              isEditing={isEditing}
              creationSource={creationSource}
            />
          </form>
        </Form>
      </CardContent>
    </Card>
  );
}
