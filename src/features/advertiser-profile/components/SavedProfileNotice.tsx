import { ForgetSavedMark } from "./ForgetSavedMark";

/** `?salvo=1` marks the arrival from a saved form. */
export async function SavedProfileNotice({ searchParams }: Pick<PageProps<"/minha-conta/perfis">, "searchParams">) {
  if ((await searchParams).salvo !== "1") return null;
  return (
    <>
      <p role="status" className="mb-6 rounded-lg border bg-muted px-4 py-3">Cadastro salvo.</p>
      <ForgetSavedMark />
    </>
  );
}
