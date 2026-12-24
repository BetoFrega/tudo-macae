"use client";

import { Pencil } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Button } from "@tudomacae/react-primitives/button";
import { useAuth } from "@/features/authentication/AuthContext";

/**
 * Reads the role from the browser session every page already loads. Deciding it on the server, or in a request of
 * its own, would slow the article for every reader. `/redacao` authorizes the edit itself.
 */
export function EditPostButton() {
  const { isAdmin, isEditor } = useAuth();
  return isAdmin || isEditor ? <EditPostLink /> : null;
}

/** Mounts only for those who edit: `useParams` suspends the static shell, which has no `Suspense` around this row. */
function EditPostLink() {
  const { id } = useParams<{ id: string }>();
  return (
    <Button asChild variant="outline" className="min-h-11">
      <Link href={`/redacao/materias/${id}`} prefetch={false}>
        <Pencil className="size-4" />
        Editar post
      </Link>
    </Button>
  );
}
