"use client";

import Link from "next/link";
import { useState } from "react";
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
import type { AdStatus } from "@tudomacae/ads/types";
import { formatPhoneNumber } from "@tudomacae/advertiser-identity/phonePresentation";
import { formatSaoPauloDate } from "@tudomacae/civil-time";

type FilterOption = "all" | AdStatus;

interface AdminAd {
  id: string;
  title: string;
  slug: string;
  status: AdStatus;
  createdAt: number;
  categoryName: string;
  subcategoryName: string;
  /** Absent when the profile that published the ad no longer exists. */
  advertiser: { id: string; title: string } | undefined;
  /** Absent when the owner's account no longer exists. */
  ownerEmail: string | undefined;
  phones: string[];
}

interface AdminAdListProps {
  ads: AdminAd[];
}

function Advertiser({ ad }: { ad: AdminAd }) {
  return (
    <div className="space-y-1">
      {ad.advertiser
        ? (
            <Link
              href={`/admin/perfis/${ad.advertiser.id}`}
              className="block underline"
            >
              {ad.advertiser.title}
            </Link>
          )
        : <span className="block text-muted-foreground">Perfil não encontrado</span>}
      {ad.ownerEmail
        ? (
            <Link
              href={`/admin/usuarios?busca=${encodeURIComponent(ad.ownerEmail)}`}
              className="block underline"
            >
              {ad.ownerEmail}
            </Link>
          )
        : <span className="block text-muted-foreground">Conta não encontrada</span>}
      {ad.phones.map(phone => (
        <a
          key={phone}
          href={`tel:+55${phone}`}
          className="block whitespace-nowrap underline"
        >
          {formatPhoneNumber(phone)}
        </a>
      ))}
    </div>
  );
}

export function AdminAdList({ ads }: AdminAdListProps) {
  const [filter, setFilter] = useState<FilterOption>("all");

  const filteredAds = ads.filter((ad) => {
    if (filter === "all") return true;
    return ad.status === filter;
  });

  const activeCount = ads.filter(ad => ad.status === "active").length;
  const pausedCount = ads.filter(ad => ad.status === "paused").length;

  return (
    <div className="space-y-6">
      {/* Filter buttons */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar anúncios">
        <Button
          variant={filter === "all" ? "default" : "outline"}
          size="sm"
          onClick={() => setFilter("all")}
          aria-pressed={filter === "all"}
        >
          Todos (
          {ads.length}
          )
        </Button>
        <Button
          variant={filter === "active" ? "default" : "outline"}
          size="sm"
          onClick={() => setFilter("active")}
          aria-pressed={filter === "active"}
        >
          Ativos (
          {activeCount}
          )
        </Button>
        <Button
          variant={filter === "paused" ? "default" : "outline"}
          size="sm"
          onClick={() => setFilter("paused")}
          aria-pressed={filter === "paused"}
        >
          Pausados (
          {pausedCount}
          )
        </Button>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {filteredAds.length}
        {filteredAds.length === 1 ? " anúncio exibido" : " anúncios exibidos"}
      </p>

      {/* Ads table */}
      {filteredAds.length === 0
        ? (
            <div
              className={`
                rounded-lg border border-dashed bg-muted/30 py-10 text-center
              `}
            >
              <p className="text-muted-foreground">
                Nenhum anúncio
                {" "}
                {filter === "active"
                  ? "ativo"
                  : filter === "paused"
                    ? "pausado"
                    : ""}
                {" "}
                encontrado.
              </p>
            </div>
          )
        : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Anúncio</TableHead>
                  <TableHead scope="col">Anunciante</TableHead>
                  <TableHead scope="col">Categoria</TableHead>
                  <TableHead scope="col">Data de Criação</TableHead>
                  <TableHead scope="col">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredAds.map(ad => (
                  <TableRow key={ad.id}>
                    <TableCell className="min-w-40 whitespace-normal">
                      <Link
                        href={`/anuncio/${ad.id}/${ad.slug}`}
                        className={`
                          line-clamp-2
                          hover:underline
                        `}
                      >
                        {ad.title}
                      </Link>
                    </TableCell>
                    <TableCell>
                      <Advertiser ad={ad} />
                    </TableCell>
                    <TableCell className="whitespace-normal">
                      {ad.categoryName}
                      <span className="block text-muted-foreground">{ad.subcategoryName}</span>
                    </TableCell>
                    <TableCell>
                      {formatSaoPauloDate(ad.createdAt)}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={ad.status === "active" ? "default" : "outline"}
                        className={
                          ad.status === "active"
                            ? `
                              bg-primary
                              hover:bg-primary/90
                            `
                            : "text-muted-foreground"
                        }
                      >
                        {ad.status === "active" ? "Ativo" : "Pausado"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
    </div>
  );
}
