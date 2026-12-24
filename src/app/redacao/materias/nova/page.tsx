import type { Metadata } from "next";
import { ArticleDraftForm } from "@/features/news/components/ArticleDraftForm";

export const metadata: Metadata = { title: "Novo post | Tudo Macaé" };

export default function NewPost() {
  return <ArticleDraftForm initialPost={null} />;
}
