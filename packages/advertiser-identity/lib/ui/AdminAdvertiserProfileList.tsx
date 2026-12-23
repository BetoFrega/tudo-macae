import { formatSaoPauloDate } from "@tudomacae/civil-time";
import type { IdentityLink } from "./rendering";
import { Badge } from "@tudomacae/react-primitives/badge";
import { Button } from "@tudomacae/react-primitives/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@tudomacae/react-primitives/table";
import {
  isClaimableAdvertiserProfile,
  type AdvertiserProfileData,
} from "../../model";
import { formatPhoneNumber } from "../../phonePresentation";

interface AdminAdvertiserProfileListProps {
  Link: IdentityLink;
  profiles: AdvertiserProfileData[];
  /** The e-mail of each owner by account id; an id it lacks belongs to an account that no longer exists. */
  ownerEmails: ReadonlyMap<string, string>;
}

function Owner({ Link, userId, ownerEmails }: { userId: string | undefined } & Pick<AdminAdvertiserProfileListProps, "Link" | "ownerEmails">) {
  if (!userId) return <span className="text-muted-foreground">Sem dono</span>;
  const email = ownerEmails.get(userId);
  if (!email) return <span className="text-muted-foreground">Conta não encontrada</span>;
  return (
    <Link
      href={`/admin/usuarios?busca=${encodeURIComponent(email)}`}
      className="underline"
    >
      {email}
    </Link>
  );
}

export function AdminAdvertiserProfileList({ Link, profiles, ownerEmails }: AdminAdvertiserProfileListProps) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">Título</TableHead>
          <TableHead scope="col">Dono</TableHead>
          <TableHead scope="col">Contato</TableHead>
          <TableHead scope="col">Data de Criação</TableHead>
          <TableHead scope="col">Última Atualização</TableHead>
          <TableHead scope="col">Ações</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {profiles.map(profile => (
          <TableRow key={profile.id}>
            <TableCell>
              <div className="flex flex-wrap items-center gap-2">
                <span>{profile.title || "Sem título"}</span>
                {isClaimableAdvertiserProfile(profile) && (
                  <Badge variant="secondary">Reivindicável</Badge>
                )}
              </div>
            </TableCell>
            <TableCell>
              <Owner Link={Link} userId={profile.userId} ownerEmails={ownerEmails} />
            </TableCell>
            <TableCell className="whitespace-nowrap">
              {profile.contacts?.length
                ? profile.contacts.map(({ number }) => (
                    <a
                      key={number}
                      href={`tel:+55${number}`}
                      className="block underline"
                    >
                      {formatPhoneNumber(number)}
                    </a>
                  ))
                : <span className="text-muted-foreground">Sem telefone</span>}
            </TableCell>
            <TableCell>
              {formatSaoPauloDate(profile.createdAt)}
            </TableCell>
            <TableCell>
              {profile.updatedAt
                ? formatSaoPauloDate(profile.updatedAt)
                : "-"}
            </TableCell>
            <TableCell>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/admin/perfis/${profile.id}`}>Editar</Link>
                </Button>
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/anunciante/${profile.id}`}>Ver página</Link>
                </Button>
              </div>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
