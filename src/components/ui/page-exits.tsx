import Link from "next/link";

const linkClassName = `
  inline-flex min-h-11 items-center font-medium text-primary underline
  underline-offset-4
  hover:no-underline
  focus-visible:outline-2 focus-visible:outline-offset-2
`;

/** Ways out of a page that has nothing to show. */
export function PageExits() {
  return (
    <ul className="mt-6 flex flex-wrap gap-x-6">
      <li><Link href="/negocios" className={linkClassName}>Ver o catálogo de negócios</Link></li>
      <li><Link href="/" className={linkClassName}>Ir para a página inicial</Link></li>
    </ul>
  );
}
