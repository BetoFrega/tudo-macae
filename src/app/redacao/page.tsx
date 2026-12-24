import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const metadata: Metadata = { title: "Blog | Tudo Macaé" };

export default function BlogPanel() {
  redirect("/redacao/materias");
}
