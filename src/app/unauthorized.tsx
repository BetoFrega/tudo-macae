import { Unauthorized } from "@tudomacae/authentication/ui";
import { PageExits } from "@/components/ui/page-exits";

export default function UnauthorizedPage() {
  return (
    <main className="container mx-auto max-w-2xl px-4 py-12">
      <Unauthorized />
      <PageExits />
    </main>
  );
}
