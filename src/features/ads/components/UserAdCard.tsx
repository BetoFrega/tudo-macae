"use client";

import { formatSaoPauloDate } from "@tudomacae/civil-time";
import { AdImage } from "./AdImage";
import { Edit, MoreVertical, Pause, Play, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type ReactNode } from "react";
import { Badge } from "@tudomacae/react-primitives/badge";
import { Button } from "@tudomacae/react-primitives/button";
import { Card, CardContent, CardHeader } from "@tudomacae/react-primitives/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { updateAdStatus } from "../actions/updateAdStatus";
import type { AdStatus, ModerationHide } from "@tudomacae/ads/types";
import type { AdActivationIssueDetails } from "../activationRecovery";
import { BusinessHiddenNotice, ModerationNotice } from "@/features/moderation/ModerationNotice";
import { AdActivationFeedback } from "./AdActivationFeedback";
import { DeleteAdDialog } from "./DeleteAdDialog";
import { UserAdStatusBadge, UserAdStatusConfirmation } from "./UserAdCardStatus";

interface UserAdCardProps {
  id: string;
  title: string;
  slug: string;
  category: string;
  subcategory: string;
  text: string;
  status: AdStatus;
  createdAt: number;
  imageUrl?: string | undefined;
  /** Rendered under the card's text, such as the new-ad notice of an active Ad. */
  action?: ReactNode;
  moderation?: ModerationHide | undefined;
  businessHidden?: boolean | undefined;
}

function Summary({ title, text }: { title: string; text: string }) {
  return (
    <>
      <h3 className="
        mb-2 line-clamp-2 text-lg font-semibold wrap-anywhere transition-colors
      "
      >
        {title}
      </h3>
      <p className="
        line-clamp-3 leading-relaxed wrap-anywhere whitespace-pre-wrap
        text-muted-foreground
      "
      >
        {text}
      </p>
    </>
  );
}

/** A hidden ad has no public page to link to; the owner reads why instead. */
function AdSummary({ id, slug, title, text, moderation, businessHidden }: Pick<UserAdCardProps, "id" | "slug" | "title" | "text" | "moderation" | "businessHidden">) {
  if (!moderation && !businessHidden) return (
    <Link
      href={`/anuncio/${id}/${slug}`}
      className="
        block
        hover:[&_h3]:text-primary
      "
    >
      <Summary title={title} text={text} />
    </Link>
  );
  return (
    <>
      <Summary title={title} text={text} />
      <div className="mt-4">
        {moderation ? <ModerationNotice kind="ad" id={id} title={title} moderation={moderation} /> : <BusinessHiddenNotice />}
      </div>
    </>
  );
}

export function UserAdCard({
  id,
  title,
  slug,
  category,
  subcategory,
  text,
  status,
  createdAt,
  imageUrl,
  action,
  moderation,
  businessHidden,
}: UserAdCardProps) {
  const router = useRouter();
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [activationIssue, setActivationIssue] = useState<AdActivationIssueDetails | null>(null);
  const [statusConfirmation, setStatusConfirmation] = useState("");
  const statusRequestPending = useRef(false);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);

  const hidden = Boolean(moderation ?? businessHidden);
  const date = createdAt
    ? formatSaoPauloDate(createdAt)
    : "Data desconhecida";

  const handleStatusChange = async () => {
    if (statusRequestPending.current) return;
    statusRequestPending.current = true;
    setIsUpdatingStatus(true);
    setActivationIssue(null);
    setStatusConfirmation("");
    try {
      const newStatus = status === "active" ? "paused" : "active";
      const result = await updateAdStatus(id, newStatus);
      if (!result.success) {
        const { success: _success, ...issue } = result;
        setActivationIssue(issue);
        return;
      }
      setStatusConfirmation(result.status === "active" ? "Anúncio ativo." : "Anúncio pausado.");
      router.refresh();
    }
    catch (error) {
      console.error("Error updating ad status:", error);
      setActivationIssue({
        reason: "technical",
        error: "Não foi possível atualizar o anúncio. Tente novamente.",
        adId: id,
      });
    }
    finally {
      setIsUpdatingStatus(false);
      statusRequestPending.current = false;
    }
  };

  return (
    <>
      <Card
        data-testid="user-ad-card"
        className={`
          flex h-full flex-col overflow-hidden transition-shadow duration-200
          hover:shadow-lg
        `}
      >
        {imageUrl && (
          <AdImage
            src={imageUrl}
            alt={title}
          />
        )}
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="
              flex min-w-0 grow basis-32 flex-wrap items-center gap-x-2 gap-y-1
              wrap-anywhere
            "
            >
              <Badge variant="secondary" className="shrink whitespace-normal">{category}</Badge>
              <span className="text-xs font-medium">{subcategory}</span>
            </div>
            <div className="
              ml-auto flex flex-wrap items-center justify-end gap-2
            "
            >
              <UserAdStatusBadge status={status} hidden={hidden} />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    ref={menuTriggerRef}
                    variant="ghost"
                    size="icon"
                    className="size-8"
                  >
                    <MoreVertical className="size-4" />
                    <span className="sr-only">Abrir menu</span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem asChild>
                    <Link
                      href={`/anuncio/${id}/editar`}
                      className="cursor-pointer"
                    >
                      <Edit className="mr-2 size-4" />
                      Editar
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={handleStatusChange}
                    disabled={isUpdatingStatus}
                    className="cursor-pointer"
                  >
                    {status === "active"
                      ? (
                          <>
                            <Pause className="mr-2 size-4" />
                            Pausar
                          </>
                        )
                      : (
                          <>
                            <Play className="mr-2 size-4" />
                            Ativar
                          </>
                        )}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setDeleteDialogOpen(true)}
                    className={`
                      cursor-pointer text-destructive
                      focus:text-destructive
                    `}
                  >
                    <Trash2 className="mr-2 size-4" />
                    Excluir
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <AdSummary {...{ id, slug, title, text, moderation, businessHidden }} />
          <p className="mt-3 text-xs text-muted-foreground">{date}</p>
          {activationIssue && (
            <div className="mt-4">
              <AdActivationFeedback
                issue={activationIssue}
                onRetry={handleStatusChange}
                busy={isUpdatingStatus}
              />
            </div>
          )}
          {statusConfirmation && <UserAdStatusConfirmation message={statusConfirmation} href={`/anuncio/${id}/${slug}`} hidden={hidden} />}
          {action}
        </CardContent>
      </Card>

      <DeleteAdDialog adId={id} open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen} onDeleted={() => router.refresh()} openerRef={menuTriggerRef} />
    </>
  );
}
