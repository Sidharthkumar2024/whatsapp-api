"use client";

import { useState, type ComponentPropsWithoutRef } from "react";
import { Eye, EyeOff } from "lucide-react";

export function PasswordInput({
  id,
  ...props
}: Omit<ComponentPropsWithoutRef<"input">, "id" | "type" | "className"> & { id: string }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="relative mt-1.5">
      <input
        {...props}
        id={id}
        type={visible ? "text" : "password"}
        className="block w-full py-2.5 pl-3 pr-12 text-base sm:text-sm"
      />
      <button
        type="button"
        aria-label={visible ? "Hide password" : "Show password"}
        aria-controls={id}
        onClick={() => setVisible((current) => !current)}
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-[#526053] hover:text-[#34571b] focus-visible:outline-2 focus-visible:outline-[#34571b]"
      >
        <Icon aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  );
}
