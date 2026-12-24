"use client";

import { formatPhoneNumber, normalizePhoneInput } from "@tudomacae/advertiser-identity/phonePresentation";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";
import { phoneAnswer } from "./phoneAnswer";

/** A phone with its refusal and, when only the area code is missing, the tap that adds it. */
export function PhoneField({ id, number, refused, describedBy, change }: { id: string; number: string; refused: boolean; describedBy?: string; change: (number: string) => void }) {
  const answer = phoneAnswer(number);
  const error = refused && answer.outcome !== "valid";
  return (
    <>
      <Input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        placeholder="(22) 99999-9999"
        className="min-h-12 text-lg"
        value={formatPhoneNumber(number)}
        aria-invalid={error || undefined}
        aria-describedby={[error && `${id}-error`, describedBy].filter(Boolean).join(" ") || undefined}
        onChange={event => change(normalizePhoneInput(event.target.value))}
      />
      {error && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p
            id={`${id}-error`}
            role="alert"
            className="text-sm text-destructive"
          >
            {answer.outcome === "missing_area_code" ? "Faltou o DDD." : "Confira o número. Escreva com o DDD, como (22) 99999-9999."}
          </p>
          {answer.outcome === "missing_area_code" && (
            <Button
              type="button"
              variant="outline"
              className="h-auto min-h-11 px-3 whitespace-normal"
              onClick={() => {
                change(answer.suggestion);
                document.getElementById(id)?.focus();
              }}
            >
              Usar o 22, de Macaé
            </Button>
          )}
        </div>
      )}
    </>
  );
}
