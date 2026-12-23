import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { formatElapsedTime, formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import type { PendingBusinessClaims } from "@tudomacae/advertiser-identity/businessClaim";
import { readPendingClaims } from "@/features/business-claim/pendingClaims";
import { BusinessClaimDecisions } from "@/features/business-claim/BusinessClaimDecisions";
import { BusinessClaimReviewForm } from "@/features/business-claim/BusinessClaimReviewForm";

export const metadata: Metadata = { title: "Pedidos para assumir negócios | Tudo Macaé" };

function formatCnpj(digits: string) {
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/u, "$1.$2.$3/$4-$5");
}

/** The public registry page asks for a human check, so the administrator finishes the lookup there. */
function registryUrl(digits: string) {
  return `https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/Cnpjreva_Solicitacao.asp?cnpj=${digits}`;
}

/** Brings the request an e-mail or the panel points to above the others, so it opens in view. */
function openedFirst(pending: PendingBusinessClaims[], claimId: string | undefined) {
  const opened = pending.find(entry => entry.claims.some(claim => claim.id === claimId));
  if (!opened) return { queue: pending, found: false };
  const claims = [...opened.claims].sort((left, right) => Number(right.id === claimId) - Number(left.id === claimId));
  return { queue: [{ ...opened, claims }, ...pending.filter(entry => entry !== opened)], found: true };
}

function PhoneLinks({ phones }: { phones: string[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4">
      {phones.map(phone => (
        <li key={phone}>
          <a
            href={`tel:${phone.replace(/\D/gu, "")}`}
            className="
              inline-flex min-h-11 items-center text-primary underline
              underline-offset-4
            "
          >
            {formatPhoneNumber(phone)}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** The admin layout already refuses non-administrators; the Worker rechecks the role on every call. */
export default async function BusinessClaimReviewPage({ searchParams }: { searchParams: Promise<{ pedido?: string | string[] }> }) {
  await connection();
  const { pedido } = await searchParams;
  const { pending, readAt } = await readPendingClaims();
  const { queue, found } = openedFirst(pending, typeof pedido === "string" ? pedido : undefined);
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Pedidos para assumir negócios</h2>
        <details className="mt-2 max-w-prose">
          <summary className="min-h-11 cursor-pointer py-2.5 font-medium">
            Como conferir um pedido
          </summary>
          <p className="text-muted-foreground">
            O CNPJ é público, então ele sozinho não prova nada. Antes de aprovar, ligue para o telefone publicado na página do negócio ou confira se o e-mail ou o telefone do CNPJ na Receita batem com os da conta. Quem não tem CNPJ envia a foto de um documento com um bilhete. Aprove por ela só se aparecerem, legíveis, o nome informado como titular, o nome do negócio ou o telefone publicado, e o bilhete à mão com o e-mail da conta e data recente. Ligue se faltar algo, se o único documento for o alvará ou se houver mais de um pedido.
          </p>
        </details>
      </div>
      <BusinessClaimDecisions>
        {pedido && !found && <p role="status">O pedido deste link não está mais em análise.</p>}
        {queue.length === 0 && <p role="status">Nenhum pedido em análise.</p>}
        {queue.map(entry => (
          <section
            key={entry.businessId}
            aria-labelledby={`claims-${entry.businessId}`}
            className="space-y-4 rounded-lg border border-border p-4"
          >
            <h3
              id={`claims-${entry.businessId}`}
              className="text-lg font-semibold"
            >
              <Link
                href={businessCanonicalPath({ id: entry.businessId, title: entry.title })}
                className="text-primary underline underline-offset-4"
              >
                {entry.title || entry.businessId}
              </Link>
            </h3>
            {entry.contest && (
              <div className="
                space-y-1 rounded-lg border border-border bg-muted p-4
              "
              >
                <p className="font-medium">Contestação: esta página já foi assumida por outra conta.</p>
                <p>
                  Dono atual:
                  {" "}
                  {entry.contest.ownerEmail}
                  . Ele foi avisado por e-mail e continua com a página até você decidir.
                </p>
                {entry.contest.publishedPhones.length > 0
                  ? (
                      <>
                        <p>
                          Para aprovar, ligue para o telefone que o negócio publicava antes de ser assumido. Não use os telefones que estão na página agora, porque o dono atual pode tê-los trocado.
                        </p>
                        <PhoneLinks phones={entry.contest.publishedPhones} />
                      </>
                    )
                  : <p>Esta página foi assumida antes de guardarmos os telefones anteriores. Confirme o telefone do negócio no CNPJ da Receita ou em outra fonte pública antes de ligar.</p>}
              </div>
            )}
            {!entry.contest && (
              <div>
                <p className="font-medium">Telefone publicado na página</p>
                {entry.phones.length > 0 ? <PhoneLinks phones={entry.phones} /> : <p>A página não publica telefone.</p>}
              </div>
            )}
            {entry.claims.length > 1 && (
              <p className="font-medium">
                {entry.claims.length}
                {" "}
                pessoas pediram este negócio. Ao aprovar uma, as outras são recusadas.
              </p>
            )}
            <ul className="space-y-6">
              {entry.claims.map(claim => (
                <li
                  key={claim.id}
                  className="space-y-3 border-t border-border pt-4"
                >
                  <dl className="
                    grid gap-x-4 gap-y-1
                    sm:grid-cols-[auto_1fr]
                  "
                  >
                    <dt className="font-medium">Nome</dt>
                    <dd>{claim.responsibleName}</dd>
                    <dt className="font-medium">E-mail confirmado da conta</dt>
                    <dd>{claim.claimantEmail}</dd>
                    {claim.evidence.kind === "cnpj"
                      ? (
                          <>
                            <dt className="
                              font-medium
                              sm:self-center
                            "
                            >
                              CNPJ
                            </dt>
                            <dd className="flex flex-wrap items-center gap-x-4">
                              {formatCnpj(claim.evidence.cnpj)}
                              <a
                                href={registryUrl(claim.evidence.cnpj)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="
                                  inline-flex min-h-11 items-center text-primary
                                  underline underline-offset-4
                                "
                              >
                                Consultar na Receita (abre em nova aba)
                              </a>
                            </dd>
                          </>
                        )
                      : (
                          <>
                            <dt className="font-medium">Fotos</dt>
                            <dd>
                              <ul className="flex flex-wrap gap-3">
                                {claim.evidence.photos.map((photo, index) => {
                                  const path = `/admin/reivindicacoes/fotos/${entry.businessId}/${claim.id}/${photo.id}`;
                                  return (
                                    <li key={photo.id}>
                                      <a
                                        href={path}
                                        target="_blank"
                                        rel="noopener"
                                        className="
                                          block rounded-sm border border-border
                                        "
                                      >
                                        {/* eslint-disable-next-line @next/next/no-img-element -- Private, no-store bytes: the optimizing image loader must not fetch or cache them. */}
                                        <img
                                          src={path}
                                          alt={`Foto ${index + 1} enviada por ${claim.responsibleName}`}
                                          className="size-40 object-cover"
                                        />
                                      </a>
                                    </li>
                                  );
                                })}
                              </ul>
                            </dd>
                          </>
                        )}
                    <dt className="font-medium">Enviado em</dt>
                    <dd>{`${formatSaoPauloDateTime(claim.submittedAt)} (${formatElapsedTime(claim.submittedAt, readAt)})`}</dd>
                    {claim.note && (
                      <>
                        <dt className="font-medium">Mensagem</dt>
                        <dd className="whitespace-pre-line">{claim.note}</dd>
                      </>
                    )}
                  </dl>
                  <BusinessClaimReviewForm request={`O pedido de ${claim.responsibleName} para assumir ${entry.title || entry.businessId}`} businessId={entry.businessId} claimId={claim.id} evidence={claim.evidence.kind} contest={Boolean(entry.contest)} revision={entry.revision} operationId={crypto.randomUUID()} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </BusinessClaimDecisions>
    </div>
  );
}
