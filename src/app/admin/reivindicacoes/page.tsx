import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { formatElapsed, formatSaoPauloDateTime } from "@tudomacae/civil-time";
import { businessCanonicalPath } from "@tudomacae/advertiser-identity/businessPresentation";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import { OpenLinkedRequest } from "@/features/business-claim/OpenLinkedRequest";
import { BusinessClaimDecisions } from "@/features/business-claim/BusinessClaimDecisions";
import { pendingClaimAnchor, readPendingBusinessClaims } from "@/features/business-claim/pendingBusinessClaims";
import { BusinessClaimReviewForm } from "@/features/business-claim/BusinessClaimReviewForm";

export const metadata: Metadata = { title: "Pedidos para assumir negócios | Tudo Macaé" };

function formatCnpj(digits: string) {
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/u, "$1.$2.$3/$4-$5");
}

const registryUrl = "https://solucoes.receita.federal.gov.br/Servicos/cnpjreva/cnpjreva_solicitacao.asp";
const linkClasses = "inline-flex min-h-6 items-center text-primary underline underline-offset-4";

/** The numbers to call before approving; a phone opens the dialer. */
function PhoneLinks({ phones }: { phones: string[] }) {
  return phones.map((phone, index) => (
    <span key={phone}>
      {index > 0 && ", "}
      <a href={`tel:+55${phone.replace(/\D/gu, "")}`} className={linkClasses}>{formatPhoneNumber(phone)}</a>
    </span>
  ));
}

/** The admin layout already refuses non-administrators; the Worker rechecks the role on every call. */
export default async function BusinessClaimReviewPage() {
  await connection();
  const { pending, readAt } = await readPendingBusinessClaims();
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-semibold">Pedidos para assumir negócios</h2>
        <p className="mt-2 max-w-prose text-muted-foreground">
          Antes de aprovar, ligue para o telefone publicado ou confira os dados do CNPJ na Receita.
        </p>
        <details className="mt-2 max-w-prose">
          <summary className="
            flex min-h-11 cursor-pointer items-center text-primary underline
            underline-offset-4
          "
          >
            Como conferir um pedido
          </summary>
          <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
            <li>O CNPJ é público, então ele sozinho não prova nada. O e-mail ou o telefone do CNPJ na Receita precisa bater com os da conta.</li>
            <li>Quem não tem CNPJ envia a foto de um documento com um bilhete. Aprove por ela só se aparecerem, legíveis, o nome informado como titular, o nome do negócio ou o telefone publicado, e o bilhete à mão com o e-mail da conta e data recente.</li>
            <li>Ligue se faltar algo, se o único documento for o alvará ou se houver mais de um pedido.</li>
          </ul>
        </details>
      </div>
      <BusinessClaimDecisions>
        {pending.length === 0 && <p role="status">Nenhum pedido em análise.</p>}
        {pending.map(entry => (
          <section
            key={entry.businessId}
            id={pendingClaimAnchor(entry.businessId)}
            aria-labelledby={`claims-${entry.businessId}`}
            className="
              scroll-mt-48 space-y-4 rounded-lg border border-border p-4
              md:scroll-mt-28
            "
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
                      <p>
                        Para aprovar, ligue para o telefone que o negócio publicava antes de ser assumido:
                        {" "}
                        <PhoneLinks phones={entry.contest.publishedPhones} />
                        . Não use os telefones que estão na página agora, porque o dono atual pode tê-los trocado.
                      </p>
                    )
                  : <p>Esta página foi assumida antes de guardarmos os telefones anteriores. Confirme o telefone do negócio no CNPJ da Receita ou em outra fonte pública antes de ligar.</p>}
              </div>
            )}
            {!entry.contest && (
              <p>
                <span className="font-medium">Telefone publicado: </span>
                {entry.phones.length > 0 ? <PhoneLinks phones={entry.phones} /> : "a página não tem telefone. Use o CNPJ ou outra fonte pública."}
              </p>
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
                            <dt className="font-medium">CNPJ</dt>
                            <dd className="flex flex-wrap gap-x-4">
                              <span>{formatCnpj(claim.evidence.cnpj)}</span>
                              <a href={registryUrl} target="_blank" rel="noopener noreferrer" className={linkClasses}>Consultar na Receita (abre em nova aba)</a>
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
                    <dd>{`${formatSaoPauloDateTime(claim.submittedAt)} (${formatElapsed(claim.submittedAt, readAt)})`}</dd>
                    {claim.note && (
                      <>
                        <dt className="font-medium">Mensagem</dt>
                        <dd className="whitespace-pre-line">{claim.note}</dd>
                      </>
                    )}
                  </dl>
                  <BusinessClaimReviewForm businessId={entry.businessId} title={entry.title} person={claim.responsibleName} claimId={claim.id} evidence={claim.evidence.kind} contest={Boolean(entry.contest)} revision={entry.revision} operationId={crypto.randomUUID()} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </BusinessClaimDecisions>
      <OpenLinkedRequest />
    </div>
  );
}
