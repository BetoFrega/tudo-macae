"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ForgotPasswordForm, useLoginModal } from "@tudomacae/authentication/ui";
export function PasswordRecoveryPage() {
  const [email, setEmail] = useState("");
  const router = useRouter();
  const { openLoginModal } = useLoginModal();
  return (
    <ForgotPasswordForm
      email={email}
      onEmailChange={setEmail}
      onSwitchToLogin={() => openLoginModal(() => router.push("/minha-conta"))}
    />
  );
}
