import type { IdentityLink } from "./rendering";

/** One quiet line under the public-information notice; visitors read past it, owners find it. `requested` leads the account back to its open request. */
export function BusinessClaimInvite({ href, Link, requested = false }: { href: string; Link: IdentityLink; requested?: boolean }) {
  return (
    <p className="mt-2 text-sm text-muted-foreground">
      {requested ? "Você pediu para assumir esta página." : "É o dono deste negócio?"}
      {" "}
      <Link
        href={href}
        className="font-medium text-foreground underline underline-offset-4"
      >
        {requested ? "Acompanhar pedido" : "Assumir esta página"}
      </Link>
    </p>
  );
}
