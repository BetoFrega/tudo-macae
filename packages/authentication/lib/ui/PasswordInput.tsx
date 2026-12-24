"use client";

import { Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Button } from "@tudomacae/react-primitives/button";
import { Input } from "@tudomacae/react-primitives/input";

interface PasswordInputProps {
  id: string;
  name: string;
  autoComplete: "current-password" | "new-password";
  value: string;
  onChange: (value: string) => void;
  describedBy?: string;
}

export function PasswordInput({ id, name, autoComplete, value, onChange, describedBy }: PasswordInputProps) {
  const [showPassword, setShowPassword] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        name={name}
        type={showPassword ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onChange={e => onChange(e.target.value)}
        required
        aria-describedby={describedBy}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={`
          absolute top-0 right-0 h-full px-3 py-2
          hover:bg-transparent
        `}
        onClick={() => setShowPassword(!showPassword)}
        aria-label={showPassword ? "Esconder senha" : "Mostrar senha"}
      >
        {showPassword
          ? (
              <EyeOff className="size-4 text-muted-foreground" />
            )
          : (
              <Eye className="size-4 text-muted-foreground" />
            )}
      </Button>
    </div>
  );
}
