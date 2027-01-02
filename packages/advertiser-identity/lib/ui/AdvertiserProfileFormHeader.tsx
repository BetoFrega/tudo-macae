import { CardHeader } from "@tudomacae/react-primitives/card";
import { profileFormTitle, type profileTerminology } from "./advertiserProfileFormValues";

export function AdvertiserProfileFormHeader({ isEditing, terminology, creationSource }: { isEditing: boolean; terminology: ReturnType<typeof profileTerminology>; creationSource: "catalog" | undefined }) {
  return (
    <CardHeader>
      <h1 className="text-2xl leading-none font-bold">
        {profileFormTitle(isEditing, terminology)}
      </h1>
      {creationSource === "catalog" && !isEditing && (
        <p className="mt-2 text-sm/6 text-muted-foreground">
          Você pode começar agora. Para aparecer no catálogo, adicione um contato e uma área de atuação.
        </p>
      )}
    </CardHeader>
  );
}
