"use client";

import type { ReactNode } from "react";
import { EditorialNavigationSheet } from "./EditorialNavigationSheet";
import { MenuButton } from "./MenuButton";
import type { EditorialNavigationProps } from "./navigationModel";

export { DesktopContextRail } from "./DesktopContextRail";
export { DesktopProductNavigation } from "./DesktopProductNavigation";
export { MenuButton } from "./MenuButton";
export type { EditorialNavigationProps, NavigationCategory } from "./navigationModel";

export function MobileEditorialNavigation({
  categories,
  registrationAction,
  triggerId,
  publishingAction,
}: EditorialNavigationProps & { registrationAction: ReactNode; triggerId: string; publishingAction: ReactNode }) {
  return (
    <EditorialNavigationSheet
      categories={categories}
      registrationAction={registrationAction}
      publishingAction={publishingAction}
      trigger={<MenuButton id={triggerId} aria-label="Abrir menu" />}
    />
  );
}
