import Link from "next/link";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import type { OwnerAccount } from "./ownerAccount";

/** Analytics must not capture the addresses and telephones these links show. */
const linkStyle = `
  ph-no-capture inline-flex min-h-6 items-center text-primary underline-offset-4
  hover:underline
`;

export function OwnerDetails({ owner }: { owner: OwnerAccount | undefined }) {
  if (!owner) return <span className="text-muted-foreground">Sem dono</span>;
  if (!owner.email) return <span className="text-muted-foreground">Conta não encontrada</span>;
  return (
    <>
      {owner.name && <span className="block">{owner.name}</span>}
      <Link href={`/admin/usuarios?busca=${encodeURIComponent(owner.email)}`} prefetch={false} className={linkStyle}>
        {owner.email}
      </Link>
    </>
  );
}

export function ContactDetails({ phones }: { phones: string[] }) {
  if (phones.length === 0) return <span className="text-muted-foreground">Sem contato</span>;
  return (
    <ul>
      {phones.map(phone => (
        <li key={phone}>
          <a
            href={`tel:${phone}`}
            className={`
              whitespace-nowrap
              @max-2xs:whitespace-normal
              ${linkStyle}
            `}
          >
            {formatPhoneNumber(phone)}
          </a>
        </li>
      ))}
    </ul>
  );
}
