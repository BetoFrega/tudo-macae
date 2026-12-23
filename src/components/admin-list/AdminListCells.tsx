import Link from "next/link";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import type { OwnerAccount } from "./ownerAccount";

const linkStyle = `
  text-primary underline-offset-4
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
