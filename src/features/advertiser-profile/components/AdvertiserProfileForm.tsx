"use client";

import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";
import { AdvertiserProfileForm as View } from "@tudomacae/advertiser-identity/ui";
import { IdentityIntegration } from "@/integrations/advertiser-identity/IdentityIntegration";
import { uploadProfilePhoto } from "../actions/uploadProfilePhoto";
import { createAdvertiserProfile } from "../actions/createAdvertiserProfile";
import { updateAdvertiserProfile } from "../actions/updateAdvertiserProfile";
import { classifyAdvertiserProfile } from "../actions/classifyAdvertiserProfile";
import { requestBusinessType } from "@/features/business-type-request/actions";
import { notifyAccountReminderChanged } from "@/features/authentication/accountReminderEvents";

type Props = Omit<ComponentProps<typeof View>, "requestBusinessType"> & {
  /** The `business-type-request` release is on. */
  canRequestType?: boolean | undefined;
};

export default function AdvertiserProfileForm({ canRequestType, ...props }: Props) {
  const navigation = useRouter();
  return (
    <IdentityIntegration commands={{ uploadPhoto: uploadProfilePhoto, profileCommands: { navigation, createAdvertiserProfile, updateAdvertiserProfile, classifyAdvertiserProfile, notifyAccountReminderChanged } }}>
      <View {...props} requestBusinessType={canRequestType ? requestBusinessType : undefined} />
    </IdentityIntegration>
  );
}
